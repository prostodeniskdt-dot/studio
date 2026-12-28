import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test.skip(process.env.BARBOSS_LOCAL_TESTS !== '1', 'Requires local test database');

test.beforeEach(async ({ baseURL, page }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname);
  const account = await page.request.post('/api/auth/signup', { data: {
    displayName: 'Бар на Тверской', email: randomUUID() + '@example.invalid', password: randomUUID(),
  } });
  expect(account.ok()).toBe(true);
  await page.context().addInitScript(() => localStorage.setItem('cookie_consent', '{}'));
});

async function fakeRenpho(page: Page, rejectFilters = false) {
  await page.addInitScript(rejectFilters => {
    const output = new EventTarget();
    const device = new EventTarget();
    Object.assign(output, { startNotifications: async () => output });
    Object.assign(device, { gatt: {
      connected: true,
      connect: async () => ({
        getPrimaryService: async (service: string) => ({
          getCharacteristic: async (char: string) => {
            if (service !== '00001a10-0000-1000-8000-00805f9b34fb' ||
                char !== '00001a12-0000-1000-8000-00805f9b34fb') throw new Error();
            return output;
          },
        }),
      }),
      disconnect() { device.dispatchEvent(new Event('gattserverdisconnected')); },
    } });
    Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async (options: RequestDeviceOptions) => {
      if (options.optionalServices?.[0] !== '00001a10-0000-1000-8000-00805f9b34fb') throw new Error();
      if ('filters' in options && rejectFilters) throw { name: 'TypeError', message: 'private device info' };
      if (rejectFilters && !('acceptAllDevices' in options && options.acceptAllDevices)) throw new Error();
      return device;
    } } });
    window.addEventListener('scale-frame', event => {
      const hex = (event as CustomEvent<string>).detail;
      if (!hex) return device.dispatchEvent(new Event('gattserverdisconnected'));
      const bytes = Uint8Array.from(hex.match(/../g)!, s => parseInt(s, 16));
      Object.assign(output, { value: new DataView(bytes.buffer) });
      output.dispatchEvent(new Event('characteristicvaluechanged'));
    });
  }, rejectFilters);
}

const frame = (page: Page, hex: string) => page.evaluate(detail => {
  window.dispatchEvent(new CustomEvent('scale-frame', { detail }));
}, hex);

async function connect(page: Page) {
  await page.getByRole('button', { name: 'Весы', exact: true }).first().click();
  await page.getByText('Подключить по Bluetooth').click();
  await expect(page.getByText('Поставьте груз на весы')).toBeVisible();
}

test('a mobile picker can retry without filters after an immediate browser rejection', async ({page}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fakeRenpho(page, true);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Весы', exact: true }).first().click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByText('Показать все устройства')).toHaveCount(0);
  await panel.getByText('Подключить по Bluetooth').click();
  await expect(panel.getByRole('alert')).toContainText('search · TypeError');
  await expect(panel).not.toContainText('private device info');
  await panel.getByText('Показать все устройства').click();
  await expect(panel.getByText('Поставьте груз на весы')).toBeVisible();
  await frame(page, '55aa100004000004ed04');
  await expect(panel.getByText('1261 г')).toBeVisible();
  await panel.getByText('Отключить весы').click();
  await expect(panel.getByText('Показать все устройства')).toHaveCount(0);
});

test('iPhone can discover scales independently by name, manufacturer or service and remember a working filter', async ({page}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fakeRenpho(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPhone Bluefy' });
    window.addEventListener('DOMContentLoaded', () => {
      const pick = navigator.bluetooth.requestDevice;
      navigator.bluetooth.requestDevice = async (options = {filters: []}) => {
        if (!('filters' in options) || options.filters.length !== 1) throw new Error();
        const [filter] = options.filters;
        if (filter.name === 'ES-SNG01') throw new DOMException('Empty picker', 'NotFoundError');
        if (filter.manufacturerData?.[0]?.companyIdentifier === 0x1a10) throw new DOMException('', 'NotSupportedError');
        if (filter.services?.[0] !== '00001a10-0000-1000-8000-00805f9b34fb') throw new Error();
        return pick(options);
      };
    });
  });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Весы', exact: true }).first().click();
  const panel = page.getByRole('dialog');
  await panel.getByText('Подключить по Bluetooth').click();
  await expect(panel.getByRole('alert')).toContainText('Весы не выбраны');
  await panel.getByText('Найти по метке RENPHO').click();
  await expect(panel.getByRole('alert')).toContainText('NotSupportedError');
  await panel.getByText('Найти по сервису весов').click();
  await expect(panel.getByText('Поставьте груз на весы')).toBeVisible();
  await frame(page, '55aa140004000004ed08');
  await frame(page, '55aa1000040000000013');
  expect(await page.evaluate(() => localStorage.getItem('barboss.scale.search'))).toBeNull();
  await frame(page, '55aa100004000004ed04');
  await expect(panel.getByText('1261 г')).toBeVisible();
  await panel.getByText('Отключить весы').click();
  await page.reload();
  await connect(page);
});

test('direct BLE accepts stable readings only, recalculates volume and releases after zero', async ({page}) => {
  await fakeRenpho(page);
  const product = await page.request.post('/api/products', { data: { product: {
    name: 'Ром', category: 'Rum', bottleVolumeMl: 700, fullBottleWeightG: 1611, emptyBottleWeightG: 911,
  } } });
  expect(product.ok()).toBe(true);
  await page.goto('/dashboard/calculator');
  await page.getByText('Выберите продукт', {exact:true}).click();
  await page.getByRole('option', {name:/Ром/}).click();
  await connect(page);
  await page.keyboard.press('Escape');
  await frame(page, '55aa140004000004ed08');
  await expect(page.getByText('Взять вес')).toBeDisabled();
  await frame(page, '55aa100004000004ed04');
  await page.getByText('Взять вес').click();
  await expect(page.locator('#currentWeight')).toHaveValue('1261');
  await expect(page.getByText('350', { exact:true })).toBeVisible();
  await frame(page, '55aa100004000004ed04');
  await expect(page.getByText('Вес принят')).toBeDisabled();
  await frame(page, '55aa1000040000000013');
  await frame(page, '55aa100004000004ed04');
  await expect(page.getByText('Взять вес')).toBeEnabled();
  await frame(page, '');
  await expect(page.getByText('Подключить весы')).toBeVisible();
  await expect(page.locator('#currentWeight')).toHaveValue('1261');
});

test('phone without Web Bluetooth receives a measurement from a second device into the draft', async ({page,browser,baseURL}) => {
  const csv = 'Код;Наименование;Ед. изм.;Кол-во\n1;Мята;кг;\n2;Соль;г;\n3;Лайм;шт;';
  const imported = await page.request.post('/api/inventory/import-blank', { multipart: {
    file: { name: 'bar.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) },
  } });
  const path = '/dashboard/sessions/' + (await imported.json()).sessionId;
  await fakeRenpho(page);
  await page.goto('/dashboard');
  await connect(page);
  await page.getByText('Код для команды').click();
  const code = await page.getByLabel('Код передачи').innerText();
  const phone = await browser.newPage({ baseURL });
  const email = randomUUID() + '@example.invalid';
  expect((await phone.request.post('/api/auth/signup', { data: {
    displayName: 'Бармен', email, password: randomUUID(),
  } })).ok()).toBe(true);
  expect((await page.request.post('/api/bar/members', { data: { email, role: 'staff' } })).ok()).toBe(true);
  await phone.addInitScript(() => localStorage.setItem('cookie_consent', '{}'));
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.addInitScript(() => Object.defineProperty(navigator, 'bluetooth', { value: undefined }));
  await phone.goto(path);
  await expect(phone.getByLabel('Взвесить · Лайм')).toHaveCount(0);
  await phone.getByLabel('Взвесить · Мята').click();
  await expect(phone.getByText('Подключить по Bluetooth')).toHaveCount(0);
  await phone.getByText('Ввести код сотрудника').click();
  await phone.getByLabel('Код весов').fill(code);
  await phone.getByText('Принять код').click();
  await expect(phone.getByText('Ждём стабильный вес')).toBeVisible();
  await frame(page, '55aa100004000004ed04');
  await phone.getByRole('button', {name:'Внести 1,261 кг'}).click();
  await expect(phone.getByLabel('Остаток · Мята')).toHaveValue('1.261');
  await phone.getByLabel('Взвесить · Соль').click();
  await expect(phone.getByText('Принято · снимите груз')).toBeVisible();
  await expect(phone.getByText(/Внести/)).toHaveCount(0);
  await phone.keyboard.press('Escape');
  await phone.getByRole('button',{name:'Сохранить',exact:true}).first().click();
  await expect(phone.getByText('Нет несохранённых изменений')).toBeVisible();
  await phone.reload();
  await expect(phone.getByLabel('Остаток · Мята')).toHaveValue('1.261');
  await phone.close();
});

test('relay isolates bars, expires stale values and grants exactly one claim', async ({page, browser, baseURL}) => {
  const post = (data: object) => page.request.post('/api/scales',{ data });
  const { code, id } = await (await post({ action:'share' })).json();
  expect(code).toMatch(/^\d{6}$/);
  const other = await browser.newContext({ baseURL });
  const join = () => other.request.post('/api/scales', { data: { action:'join', code } });
  expect((await join()).status()).toBe(401);
  const email = randomUUID() + '@example.invalid';
  await other.request.post('/api/auth/signup', { data: {
    displayName: 'Другой бар', email, password: randomUUID(),
  } });
  expect((await join()).status()).toBe(404);
  const publish = { action:'publish', id, sequence:1, cycle:1, grams:1261, remaining:20000 };
  expect((await other.request.post('/api/scales', {data:publish})).status()).toBe(404);
  expect((await page.request.post('/api/bar/members', { data: { email, role:'viewer' } })).ok()).toBe(true);
  expect((await join()).status()).toBe(403);
  await other.close();
  expect((await post({ ...publish, grams: -100 })).status()).toBe(400);
  expect((await post(publish)).ok()).toBe(true);
  const take = () => post({ action:'take', id, cycle:1, grams:1261 });
  const claims = await Promise.all([take(),take()]);
  expect(claims.map(res => res.status()).sort()).toEqual([200,409]);
  expect((await post({ ...publish, sequence:2, cycle:2, remaining:0 })).ok()).toBe(true);
  expect((await (await post({action:'read', id})).json()).grams).toBeNull();
  expect((await post(publish)).ok()).toBe(false);
  await post({ action:'stop', id });
  expect((await post({action:'read',id})).status()).toBe(404);
});

test('same account finds a private scale across sessions without a code, including on mobile', async ({page, browser, baseURL}) => {
  const account = { email: randomUUID() + '@example.invalid', password: randomUUID() };
  expect((await page.request.post('/api/auth/signup', { data: { ...account, displayName: 'Владелец' } })).ok()).toBe(true);
  await fakeRenpho(page);
  await page.goto('/dashboard');
  await connect(page);
  await expect(page.getByText('Код для команды')).toBeVisible();
  await expect(page.getByLabel('Код передачи')).toHaveCount(0);
  const phone = await browser.newPage({ baseURL, viewport: {width: 390, height: 844} });
  await phone.addInitScript(() => {
    localStorage.setItem('cookie_consent', '{}');
    Object.defineProperty(navigator, 'bluetooth', { value: undefined });
    Object.defineProperty(navigator, 'standalone', { value: true });
  });
  expect((await phone.request.post('/api/auth/login', { data: account })).ok()).toBe(true);
  await phone.goto('/dashboard');
  await expect(phone.getByLabel('Установить BarBoss')).toHaveCount(0);
  const nav = phone.getByRole('navigation', { name: 'Основная навигация' });
  await expect(nav.getByText('RENPHO')).toBeVisible();
  await frame(page, '55aa100004000004ed04');
  await expect(nav.getByText('1261 г')).toBeVisible();
  await nav.getByText('Расчёт').click();
  await expect(phone.locator('#currentWeight')).toBeVisible();
  await expect(nav.getByText('1261 г')).toBeVisible();
  await nav.getByRole('button', { name: 'Весы' }).click();
  await expect(phone.getByText(/Весы подключились через ваш аккаунт/)).toBeVisible();
  await phone.getByText('Отключить весы').click();
  await expect(phone.getByRole('button',{name:/Мои весы/})).toBeVisible();
  await phone.getByRole('button',{name:/Мои весы/}).click();
  await expect(phone.getByRole('dialog').getByText('Вес стабилен')).toBeVisible();
  await page.getByText('Оставить только здесь').click();
  await expect(page.getByText('Передать на телефон')).toBeVisible();
  await expect(phone.getByRole('dialog').getByText(/Нет связи с весами/)).toBeVisible({timeout:9000});
  await phone.close();
});

test('personal relay cannot be listed, read or claimed by colleagues, even with its ID', async ({page, browser, baseURL}) => {
  const post = (data: object) => page.request.post('/api/scales',{ data });
  const result = await (await post({ action:'share', personal:true })).json();
  const id = result.id;
  expect(id).toBeTruthy();
  expect(result.code).toBeUndefined();
  expect((await (await post({action:'discover'})).json()).stations).toEqual([{id}]);
  expect((await post({ action:'publish', id, sequence:1, cycle:1, grams:1261, remaining:20000 })).ok()).toBe(true);
  const colleague = await browser.newContext({ baseURL });
  const email = randomUUID() + '@example.invalid';
  expect((await colleague.request.post('/api/auth/signup', {data:{
    email, password:randomUUID(), displayName:'Сотрудник',
  }})).ok()).toBe(true);
  expect((await page.request.post('/api/bar/members',{data:{email,role:'staff'}})).ok()).toBe(true);
  const request = (data:object) => colleague.request.post('/api/scales',{data});
  expect((await (await request({action:'discover'})).json()).stations).toEqual([]);
  expect((await request({action:'invite',id})).status()).toBe(404);
  expect((await request({action:'read',id})).status()).toBe(404);
  expect((await request({action:'take',id,cycle:1,grams:1261})).status()).toBe(409);
  expect((await post({action:'take',id,cycle:1,grams:1261})).ok()).toBe(true);
  await colleague.close();
});

test('installed app has a safe offline screen and no cached account data', async ({page, context}) => {
  await page.goto('/dashboard');
  const manifest = await (await page.request.get('/manifest.json')).json();
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).ok()).toBe(true);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Нет подключения')).toBeVisible();
  await expect(page.getByText('Инвентаризации')).toHaveCount(0);
  await context.setOffline(false);
  await page.getByRole('button', {name:'Попробовать снова'}).click();
  await expect(page.getByRole('heading', {name:'Инвентаризации',exact:true})).toBeVisible();
});

test('two scales require a choice and losing one never switches bottles', async ({page, browser, baseURL}) => {
  const account = { email: randomUUID() + '@example.invalid', password: randomUUID() };
  expect((await page.request.post('/api/auth/signup', { data: { ...account, displayName: 'Бар' } })).ok()).toBe(true);
  const second = await browser.newContext({ baseURL });
  expect((await second.request.post('/api/auth/login', { data: account })).ok()).toBe(true);
  const start = async (client: typeof page.request, grams: number) => {
    const { id } = await (await client.post('/api/scales', { data: { action: 'share', personal: true } })).json();
    expect((await client.post('/api/scales', { data: {
      action: 'publish', id, sequence: 1, cycle: 1, grams, remaining: 30000,
    } })).ok()).toBe(true);
    return id as string;
  };
  const id = await start(page.request, 1400);
  await start(second.request, 900);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Весы', exact: true }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('button', { name: /Мои весы/ })).toHaveCount(2);
  await panel.getByText('Мои весы · ' + id.slice(0, 4).toUpperCase()).click();
  await expect(panel.getByText('1400 г')).toBeVisible();
  expect((await page.request.post('/api/scales', { data: { action: 'stop', id } })).ok()).toBe(true);
  await expect(panel.getByText(/Нет связи с весами/)).toBeVisible({ timeout: 8500 });
  await expect(panel.getByRole('button', { name: /Мои весы/ })).toHaveCount(1);
  await expect(panel.getByText('900 г')).toHaveCount(0);
  await second.close();
});

test('install offers Safari instructions or a browser prompt and hides after install', async ({page}) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', {value: 'iPhone Safari'}));
  await page.goto('/dashboard');
  const install = page.getByRole('button', {name:'Установить BarBoss'});
  await install.click();
  await expect(page.getByText(/На экран Домой/)).toBeVisible();
  await page.getByText('Понятно').click();
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt'), {
      prompt: async () => { window.dispatchEvent(new Event('appinstalled')); },
    });
    window.dispatchEvent(event);
  });
  await install.click();
  await expect(install).toHaveCount(0);
});
