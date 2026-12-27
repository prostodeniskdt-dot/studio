import { workspaceFetch } from '@/lib/workspace-fetch';
import type { Reading } from './renpho';

export type Station = { id: string; code?: string };
export type Snapshot = { id: string; cycle: number; claimed: number; grams: number | null; remaining: number };

export async function relay<T>(body: object): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await workspaceFetch('/api/scales', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      cache: 'no-store', body: JSON.stringify(body), signal: controller.signal,
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Передача остановлена.');
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export function stopSharing(id: string) {
  void workspaceFetch('/api/scales', {
    method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'stop', id }),
  }).catch(() => {}); // The lease also expires if the tab or network disappears.
}

// Only publish changes in settled readings and a heartbeat. Live BLE frames stay local.
export function publisher(id: string, alreadyUsed: number, onClaim: (cycle: number) => void, onError: () => void) {
  let sequence = 0;
  let lastCycle = 0;
  let reading: Reading | null = null;
  let closed = false;
  let pending = Promise.resolve();
  function send() {
    if (closed) return;
    const remaining = reading ? Math.max(0, reading.until - Date.now()) : 0;
    const current = ++sequence;
    pending = relay<{ claimed: number }>({ action: 'publish', id, sequence: current, cycle: reading?.cycle ?? lastCycle,
      grams: remaining && reading?.stable && reading.grams > 0 && reading.cycle > alreadyUsed ? reading.grams : null,
      remaining,
    }).then(({ claimed }) => {
      if (!closed) onClaim(claimed);
    }).catch(() => {
      if (!closed && current === sequence) onError();
    });
  }
  const timer = setInterval(send, 4000);
  return {
    update(next: Reading | null) {
      const previous = reading;
      reading = next;
      if (next) lastCycle = next.cycle;
      if (previous?.stable || next?.stable) {
        if (previous?.grams !== next?.grams || previous?.stable !== next?.stable ||
            previous?.cycle !== next?.cycle) send();
      }
    },
    async flush() {
      const sent = pending;
      await sent;
      return !closed;
    },
    get cycle() { return lastCycle; },
    close() {
      closed = true;
      clearInterval(timer);
      stopSharing(id);
    },
  };
}
