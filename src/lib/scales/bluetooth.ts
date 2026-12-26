import { createWeighing, decodeRenpho } from './renpho';

import type { ScaleEvents, ScaleTransport } from './transport';

/*
 Read only. The scale advertises its name, but may omit the service UUID. */
export const webBluetooth: ScaleTransport = {
  available: () => window.isSecureContext && !!navigator.bluetooth?.requestDevice,
  connect: connectRenpho,
};

async function connectRenpho(signal: AbortSignal, callbacks: ScaleEvents) {
  let device: BluetoothDevice | undefined;
  let output: BluetoothRemoteGATTCharacteristic | undefined;
  const weigh = createWeighing();
  const disconnected = () => callbacks.closed('Связь потеряна. Включите весы и подключите их ещё раз.');
  function receive() {
    if (signal.aborted || !output?.value) return;
    const frame = decodeRenpho(output.value);
    if (frame === 'ignore') return;
    if (frame === 'invalid') {
      callbacks.reading(null, 'Не удалось прочитать замер. Сверьте модель весов.');
    } else {
      callbacks.reading(frame === 'clear' ? null : weigh(frame));
    }
  }
  function cleanup() {
    output?.removeEventListener('characteristicvaluechanged', receive);
    device?.removeEventListener('gattserverdisconnected', disconnected);
    if (device?.gatt?.connected) device.gatt.disconnect();
  }
  signal.addEventListener('abort', cleanup, { once: true });
  try {
    device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'ES-SNG01' }, { namePrefix: 'RENPHO' }, { services: [0x1a10] }],
      optionalServices: [0x1a10],
    });
    if (signal.aborted) return;
    if (!device.gatt) throw new Error();
    device.addEventListener('gattserverdisconnected', disconnected);
    const server = await device.gatt.connect();
    if (signal.aborted) return cleanup();
    const service = await server.getPrimaryService(0x1a10);
    output = await service.getCharacteristic(0x1a12);
    if (signal.aborted) return cleanup();
    output.addEventListener('characteristicvaluechanged', receive);
    await output.startNotifications();
    if (!signal.aborted) callbacks.connected();
  } catch (error) {
    cleanup();
    if (signal.aborted) return;
    const name = error instanceof Error ? error.name : '';
    callbacks.closed(name === 'NotFoundError'
      ? device ? 'Не найден канал веса ES-SNG01. Проверьте версию весов.' : 'Весы не выбраны. Включите RENPHO и повторите поиск.'
      : 'Не удалось подключиться. Разрешите Bluetooth и закройте приложение RENPHO на других устройствах.');
  }
}
