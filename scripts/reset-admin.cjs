#!/usr/bin/env node
// Run from the application's root on the server. No web endpoint or password arguments.
const { createRequire } = require('node:module');
const { Writable } = require('node:stream');
const { createInterface } = require('node:readline/promises');
const app = createRequire(process.cwd() + '/package.json');
const bcrypt = app('bcryptjs');
const { PrismaClient, Prisma } = app('@prisma/client');

function fail(message) { throw new Error(message, { cause: 'input' }); }

async function password(label) {
  const sink = new Writable({ write(_chunk, _enc, done) { done(); } });
  const reader = createInterface({ input: process.stdin, output: sink, terminal: true, historySize: 0 });
  const abort = new AbortController();
  reader.once('SIGINT', () => abort.abort());
  try {
    process.stdout.write(label);
    return await reader.question('', { signal: abort.signal });
  } finally {
    reader.close();
    process.stdout.write('\n');
  }
}

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email || process.argv.length !== 3 || !process.stdin.isTTY || !process.stdout.isTTY) {
    fail('Запустите в интерактивной консоли: node scripts/reset-admin.cjs EMAIL');
  }
  if (!process.env.DATABASE_URL) {
    try { app('dotenv').config({ path: ['.env.local', '.env'], quiet: true }); } catch {}
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) fail('В окружении приложения не задан DATABASE_URL.');
  // The original deployment uses the native client. Updated releases use the pg adapter.
  const usesAdapter = app('./package.json').dependencies?.['@prisma/adapter-pg'];
  const db = new PrismaClient(usesAdapter ? { adapter: new (app('@prisma/adapter-pg').PrismaPg)({ connectionString }) } : {});
  try {
    const where = { email, profile: { role: 'admin', email, isBanned: false } };
    const user = await db.authUser.findFirst({ where, select: { id: true, updatedAt: true } });
    if (!user) fail('Активный администратор с таким адресом не найден. Ничего не изменено.');
    console.log('Смена пароля администратора ' + email + '. Все его сеансы будут завершены.');
    const next = await password('Новый пароль (ввод скрыт): ');
    if (next.trim().length < 12 || Buffer.byteLength(next) > 72) fail('Нужно минимум 12 символов и максимум 72 байта.');
    if (next !== await password('Повторите пароль: ')) fail('Пароли не совпадают.');
    const passwordHash = await bcrypt.hash(next, 12);
    await db.$transaction(async tx => {
      const updated = await tx.authUser.updateMany({
        where: { ...where, id: user.id, updatedAt: user.updatedAt }, data: { passwordHash },
      });
      if (updated.count !== 1) fail('Данные изменились. Повторите операцию.');
      await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
      await tx.authSession.deleteMany({ where: { userId: user.id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    console.log('Пароль изменён. Старые сеансы и ссылки сброса аннулированы.');
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error(error.cause === 'input' ? error.message : 'Сброс не подтверждён. Проверьте подключение к базе, Prisma и доступ к терминалу.');
  process.exitCode = 1;
});
