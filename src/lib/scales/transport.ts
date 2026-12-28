import type { Reading } from './renpho';

export type ScalePicker = 'filtered' | 'manufacturer' | 'service' | 'all';

export type ScaleEvents = {
  connected: () => void;
  reading: (value: Reading | null, message?: string) => void;
  closed: (message: string, retry?: 'alternatives') => void;
};

// A future Capacitor adapter can supply the same events without DOM Bluetooth types.
export interface ScaleTransport {
  available(): boolean;
  connect(signal: AbortSignal, events: ScaleEvents, picker?: ScalePicker): Promise<void>;
}
