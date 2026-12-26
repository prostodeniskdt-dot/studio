// Some Timeweb deployments start Next directly and have no separate release command.
// Bridge existing installations with idempotent migrations. New databases still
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
  try {
    const station = await readFile(
      join(process.cwd(), 'prisma/migrations/20261226203000_scale_station/migration.sql'), 'utf8'
    );
    await prisma.$executeRawUnsafe(station);
  } catch {
    // Lack of CREATE privilege must not prevent login or direct Bluetooth use.
    console.error('Scale relay unavailable. Apply migration 20261226203000_scale_station.');
  }
}
