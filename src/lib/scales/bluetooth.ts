import { createWeighing, decodeRenpho } from './renpho';

import type { ScaleEvents, ScalePicker, ScaleTransport } from './transport';

// Use canonical UUIDs throughout. Some Web Bluetooth bridges do not expand 16-bit aliases.
const SERVICE = '00001a10-0000-1000-8000-00805f9b34fb';
const WEIGHT = '00001a12-0000-1000-8000-00805f9b34fb';

// A scale can expose its GATT service only after connection. On iOS keep
// discovery by name independent of advertised services and prefix support.
function pickerOptions(picker: ScalePicker): RequestDeviceOptions {
  const optionalServices = [SERVICE];
  switch (picker) {
    case 'all':
      return { acceptAllDevices: true, optionalServices };
    case 'manufacturer':
      // Observed in the ES-SNG01 N3 advertisement (ha-renpho-food-scale/PROTOCOL.md).
      return { filters: [{ manufacturerData: [{ companyIdentifier: 0x1a10 }] }], optionalServices };
    case 'service':
      return { filters: [{ services: [SERVICE] }], optionalServices };
    case 'filtered': {
      const ios = /iPad|iPhone|iPod|Bluefy/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const filters = ios ? [{ name: 'ES-SNG01' }] :
        [{ namePrefix: 'ES-SNG01' }, { namePrefix: 'RENPHO' }, { services: [SERVICE] }];
      return { filters, optionalServices };
    }
  }
}

const failures = {
  search: 'Браузер не открыл список устройств.',
  connect: 'Не удалось установить связь с выбранными весами. Закройте RENPHO Health на других устройствах.',
  service: 'У выбранного устройства не найден сервис весов ES-SNG01.',
  channel: 'Не удалось открыть канал измерения веса ES-SNG01.',
  notify: 'Весы подключились, но браузер не смог включить передачу веса.',
};
type Step = keyof typeof failures;

function failureMessage(step: Step, error: unknown, picker: ScalePicker) {
  // iOS bridges can reject with plain objects or strings. Never display raw device data.
  const name = error && typeof error === 'object' && 'name' in error ? error.name : error;
  const code = typeof name === 'string' && /^(NotAllowed|Security|NotFound|Abort|Type|Network|NotSupported|InvalidState|Operation|Unknown)Error$/.test(name)
    ? name : 'Error';
  if (step === 'search' && (code === 'NotFoundError' || code === 'AbortError')) {
    return 'Весы не выбраны. Если список пуст, попробуйте другой способ поиска.';
  }
  if (step === 'search' && (code === 'TypeError' || code === 'NotSupportedError')) {
    return 'Браузер отклонил этот способ поиска. Попробуйте другой. (search · ' + code + ')';
  }
  if (step === 'search' && picker !== 'filtered' && code === 'Error') {
    return 'Не удалось выбрать весы. Попробуйте другой способ поиска.';
  }
  const hint = step === 'search'
    ? ' Проверьте доступ браузера к Bluetooth. На iPhone откройте «Настройки → Конфиденциальность и безопасность → Bluetooth → Bluefy».'
    : '';
  return failures[step] + hint + ' (' + step + ' · ' + code + ')';
}

export const webBluetooth: ScaleTransport = {
  available: () => window.isSecureContext && !!navigator.bluetooth?.requestDevice,
  connect: connectRenpho,
};

async function connectRenpho(signal: AbortSignal, callbacks: ScaleEvents, picker: ScalePicker = 'filtered') {
  let step: Step = 'search';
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
    // Keep the picker in the click handler. A second request needs a new user gesture.
    device = await navigator.bluetooth.requestDevice(pickerOptions(picker));
    if (signal.aborted) return;
    step = 'connect';
    if (!device.gatt) throw new Error();
    device.addEventListener('gattserverdisconnected', disconnected);
    const server = await device.gatt.connect();
    if (signal.aborted) return cleanup();
    step = 'service';
    const service = await server.getPrimaryService(SERVICE);
    if (signal.aborted) return;
    step = 'channel';
    output = await service.getCharacteristic(WEIGHT);
    if (signal.aborted) return cleanup();
    step = 'notify';
    output.addEventListener('characteristicvaluechanged', receive);
    await output.startNotifications();
    if (!signal.aborted) callbacks.connected();
  } catch (error) {
    cleanup();
    if (signal.aborted) return;
    callbacks.closed(failureMessage(step, error, picker), step === 'search' ? 'alternatives' : undefined);
  }
}
