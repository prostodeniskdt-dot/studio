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

async function fakeRenpho(page: Page) {
  await page.addInitScript(() => {
    const output = new EventTarget();
    const device = new EventTarget();
    Object.assign(output, { startNotifications: async () => output });
    Object.assign(device, { gatt: {
      connected: true,
      connect: async () => ({
        getPrimaryService: async (service: number) => ({
          getCharacteristic: async (char: number) => {
            if (service !== 0x1a10 || char !== 0x1a12) throw new Error();
            return output;
          },
        }),
      }),
      disconnect() { device.dispatchEvent(new Event('gattserverdisconnected')); },
    } });
    Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => device } });
    window.addEventListener('scale-frame', event => {
      const hex = (event as CustomEvent<string>).detail;
      if (!hex) return device.dispatchEvent(new Event('gattserverdisconnected'));
      const bytes = Uint8Array.from(hex.match(/../g)!, s => parseInt(s, 16));
      Object.assign(output, { value: new DataView(bytes.buffer) });
      output.dispatchEvent(new Event('characteristicvaluechanged'));
    });
  });
}

const frame = (page: Page, hex: string) => page.evaluate(detail => {
  window.dispatchEvent(new CustomEvent('scale-frame', { detail }));
}, hex);

async function connect(page: Page) {
  await page.getByRole('button', { name: 'Весы', exact: true }).first().click();
  await page.getByText('Подключить по Bluetooth').click();
  await expect(page.getByText('Поставьте груз на весы')).toBeVisible();
}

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
  await page.getByText('Передать на телефон').click();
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
