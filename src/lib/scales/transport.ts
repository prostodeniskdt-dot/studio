import type { Reading } from './renpho';

export type ScaleEvents = {
  connected: () => void;
  reading: (value: Reading | null, message?: string) => void;
  closed: (message: string, retry?: 'all') => void;
};

// A future Capacitor adapter can supply the same events without DOM Bluetooth types.
export interface ScaleTransport {
  available(): boolean;
  connect(signal: AbortSignal, events: ScaleEvents, picker?: 'filtered' | 'all'): Promise<void>;
}
