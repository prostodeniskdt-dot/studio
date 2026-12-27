import { jsonResponse } from '@/lib/http';
import { getUserFromSession } from '@/lib/auth-server';
import { listBars } from '@/lib/bar-access';

export async function GET(req: Request) {
  const user = await getUserFromSession(req);
  if (!user) return jsonResponse({ ok: false, error: 'Not authenticated' }, { status: 401 });

  const bars = await listBars(user.id);
  const selected = bars.find(b => b.barId === req.headers.get('x-bar-id')) ?? bars[0];
  if (!selected) return jsonResponse({ ok: false, error: 'Нет доступных заведений' }, {status: 403});
  return jsonResponse({
    ok: true,
    user: {
      id: user.id,
      email: user.email,
      profile: user.profile,
      workingBarId: selected.barId,
      barAccess: selected.access, bars,
    },
  });
}

