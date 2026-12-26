import type { Reading } from './renpho';

export type ScaleEvents = {
  connected: () => void;
  reading: (value: Reading | null, message?: string) => void;
  closed: (message: string) => void;
};

// A future Capacitor adapter can supply the same events without DOM Bluetooth types.
export interface ScaleTransport {
  available(): boolean;
  connect(signal: AbortSignal, events: ScaleEvents): Promise<void>;
}
