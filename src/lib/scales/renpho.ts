// Calibra 1 ES-SNG01, documented captures: github.com/Eim-make/renpho-ble
export const MAX_GRAMS = 5000;
export const FRESH_MS = 30_000;

export type Reading = { grams: number; stable: boolean; cycle: number; until: number };
export type Frame = { grams: number; stable: boolean } | 'clear' | 'ignore' | 'invalid';

export function decodeRenpho(data: DataView): Frame {
  const size = data.byteLength;
  if (size < 6 || data.getUint16(0) !== 0x55aa || data.getUint16(3) !== size - 6) return 'invalid';
  let sum = 0;
  for (let i = 0; i < size - 1; i++) sum += data.getUint8(i);
  if ((sum & 255) !== data.getUint8(size - 1)) return 'invalid';
  const type = data.getUint8(2);
  if (type === 0x17 || type === 0x1b) return 'clear'; // Tare or sleep
  if (type !== 0x10 && type !== 0x14) return 'ignore';
  if (size !== 10) return 'invalid';
  const grams = data.getInt32(5);
  if (Math.abs(grams) > MAX_GRAMS) return 'invalid';
  return { grams, stable: type === 0x10 };
}

// The scale repeats stable notifications. Re-arm only after returning to zero.
export function createWeighing() {
  let cycle = 0;
  let loaded = false;
  return (frame: Exclude<Frame, string>): Reading => {
    if (frame.stable && frame.grams === 0) loaded = false;
    if (frame.stable && frame.grams > 0 && !loaded) {
      cycle++;
      loaded = true;
    }
    return { ...frame, cycle, until: Date.now() + FRESH_MS };
  };
}
