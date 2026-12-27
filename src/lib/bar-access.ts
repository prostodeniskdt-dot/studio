import { prisma } from '@/lib/db';

/** Id бара-«кабинета» владельца (как при регистрации / логине). */
export function ownedBarId(userId: string): string {
  return `bar_${userId}`;
}

export type BarAccessLevel = 'owner' | 'staff' | 'viewer';

export async function getBarAccessForUser(userId: string, barId: string): Promise<BarAccessLevel | null> {
  const bar = await prisma.bar.findUnique({
    where: { id: barId },
    select: { ownerUserId: true },
  });
  if (!bar) return null;
  if (bar.ownerUserId === userId) return 'owner';

  const member = await prisma.barMember.findUnique({
    where: { barId_userId: { barId, userId } },
  });
  if (!member) return null;
  return member.role === 'viewer' ? 'viewer' : 'staff';
}

export async function listBars(userId: string) {
  const bars = await prisma.bar.findMany({
    where: { OR: [{ ownerUserId: userId }, { members: { some: { userId } } }] },
    select: { id: true, name: true, ownerUserId: true, owner: { select: { displayName: true } },
      members: { where: { userId }, select: { role: true, createdAt: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return bars.map(b => ({
    barId: b.id, name: b.name, owner: b.owner.displayName,
    access: (b.ownerUserId === userId ? 'owner' : b.members[0].role) as BarAccessLevel,
    joined: b.members[0]?.createdAt.getTime() ?? Number.MAX_SAFE_INTEGER,
  })).sort((a,b) => a.joined - b.joined);
}

// Older clients start in their first invited bar. A request specifying a bar
// must never fall back to another tenant, even when membership was revoked.
export async function resolveWorkingBarContext(userId: string, req: Request) {
  const barId = req.headers.get('x-bar-id');
  if (barId) {
    const access = await getBarAccessForUser(userId, barId);
    if (!access) throw new Error('Forbidden');
    return { barId, access };
  }
  const first = (await listBars(userId))[0];
  if (!first) throw new Error('Forbidden');
  return first;
}

export async function assertSelectedBar(userId: string, barId: string, req: Request, write = false) {
  const ctx = await resolveWorkingBarContext(userId, req);
  if (ctx.barId !== barId || (write && ctx.access === 'viewer')) throw new Error('Forbidden');
}

export async function assertCanWriteBar(userId: string, barId: string): Promise<void> {
  const access = await getBarAccessForUser(userId, barId);
  if (!access || access === 'viewer') {
    throw new Error('Forbidden');
  }
}

export async function assertCanReadBar(userId: string, barId: string): Promise<void> {
  const access = await getBarAccessForUser(userId, barId);
  if (!access) {
    throw new Error('Forbidden');
  }
}

export async function getOwnedBarIdOrThrow(userId: string, req: Request) {
  const ctx = await resolveWorkingBarContext(userId, req);
  if (ctx.access !== 'owner') throw new Error('Forbidden');
  return ctx.barId;
}
