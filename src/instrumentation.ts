// Some Timeweb deployments start Next directly and have no separate release command.
// Only bridge the existing inventory schema for this release. New databases still
// need the full Prisma migration history before the first production start.
export async function register() {
  if (
    process.env.NEXT_RUNTIME !== 'nodejs' ||
    process.env.NODE_ENV !== 'production' ||
    process.env.NEXT_PHASE === 'phase-production-build' ||
    !process.env.DATABASE_URL
  ) return;

  const { readFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { prisma } = await import('./lib/db');
  const sql = await readFile(
    join(process.cwd(), 'prisma/migrations/20261218121500_inventory_count/migration.sql'),
    'utf8'
  );
  // Static, version-controlled DO block. No request or environment data in the SQL.
  await prisma.$executeRawUnsafe(sql);
}
