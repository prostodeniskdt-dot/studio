import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { drawScale } from './display-fixture';

test.skip(process.env.BARBOSS_LOCAL_TESTS !== '1', 'Requires a disposable local database');
test.use({ viewport: { width: 390, height: 844 } });
test.beforeEach(async ({ page, baseURL }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname);
  const signup = await page.request.post('/api/auth/signup', {
    data: {
      displayName: 'Бар',
      email: randomUUID() + '@example.invalid',
      password: randomUUID(),
    },
  });
  expect(signup.ok()).toBe(true);
  await page.addInitScript(() => localStorage.setItem('cookie_consent', '{}'));
});

async function bottle(page: Page) {
  const res = await page.request.post('/api/products', {
    data: {
      product: {
        name: 'Тестовый ром',
        category: 'Rum',
        bottleVolumeMl: 700,
        fullBottleWeightG: 1150,
        emptyBottleWeightG: 450,
      },
    },
  });
  expect(res.ok()).toBe(true);
}

async function photo(page: Page, text: string) {
  const data = (await page.evaluate(
    '(' +
      drawScale.toString() +
      ')(' +
      JSON.stringify({ text, portrait: true }) +
      ').toDataURL("image/jpeg",.9)'
  )) as string;
  await page.getByLabel('Фото дисплея').setInputFiles({
    name: 'scale.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(data.split(',')[1], 'base64'),
  });
  await page
    .getByRole('button', { name: 'Проверить показание ' + text, exact: true })
    .click({ timeout: 6000 });
}

async function denyCamera(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          throw new DOMException('Denied', 'NotAllowedError');
        },
      },
    });
  });
}

test('live display freezes, releases the camera and waits for confirmation', async ({ page }) => {
  await bottle(page);
  await page.goto('/dashboard/calculator');
  await page.getByText('Выберите продукт', { exact: true }).click();
  await page.getByRole('option', { name: /Тестовый ром/ }).click();
  // Feed actual video from a canvas into the standard video element.
  await page.evaluate('window.lcd=(' + drawScale.toString() + ')({text:"800"})');
  await page.evaluate(() => {
    const c = (window as Window & { lcd?: HTMLCanvasElement }).lcd!;
    const stream = c.captureStream(20);
    const track = stream.getVideoTracks()[0];
    const timer = setInterval(() => {
      c.getContext('2d')!.fillRect(0, 0, 1, 1);
      if (track.readyState === 'ended') clearInterval(timer);
    }, 50);
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => stream } });
    Object.defineProperty(window, 'testTrack', { value: track });
  });
  await page.getByRole('button', { name: 'Считать камерой' }).click();
  await expect(page.getByLabel('Показание дисплея')).toHaveValue('800', { timeout: 8000 });
  expect(await page.evaluate('window.testTrack.readyState')).toBe('ended');
  await expect(page.getByText('Остаток · 350 мл')).toBeVisible();
  await expect(page.locator('#currentWeight')).toHaveValue('');
  await page.getByLabel('Показание дисплея').fill('201');
  await expect(page.getByRole('button', { name: 'Взять 201 г' })).toBeDisabled();
  await page.getByLabel('Показание дисплея').fill('800');
  await page.getByRole('button', { name: 'Взять 800 г' }).click();
  await expect(page.locator('#currentWeight')).toHaveValue('800');
  await expect(page.getByText('350', { exact: true })).toBeVisible();
});

test('photo fallback, unit selection, correction and cancel preserve the draft', async ({ page }) => {
  const csv = 'Код;Наименование;Ед. изм.;Кол-во\n1;Соль;г;\n2;Мята;кг;\n3;Лайм;шт;';
  const imported = await page.request.post('/api/inventory/import-blank', {
    multipart: {
      file: { name: 'bar.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) },
    },
  });
  await denyCamera(page);
  await page.goto('/dashboard/sessions/' + (await imported.json()).sessionId);
  await expect(page.getByLabel('Считать камерой · Лайм')).toHaveCount(0);
  await page.getByLabel('Считать камерой · Соль').click();
  await expect(page.getByText(/Разрешите камеру/)).toBeVisible();
  await photo(page, '7.85');
  await expect(page.getByRole('button', { name: /Внести/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'oz', exact: true }).click();
  await page.getByText('Внести 223 г').click();
  await expect(page.getByLabel('Остаток · Соль')).toHaveValue('223');
  await page.getByLabel('Считать камерой · Соль').click();
  await photo(page, '201');
  await expect(page.getByText('Прибавить до 424 г')).toBeVisible();
  await page.getByLabel('Показание дисплея').fill('202');
  await expect(page.getByText('Заменить на 202 г')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Показание дисплея')).toHaveCount(0);
  await expect(page.getByLabel('Остаток · Соль')).toHaveValue('223');
});

test('card scanner sets only the chosen field and does not save it', async ({ page }) => {
  await bottle(page);
  await denyCamera(page);
  await page.goto('/dashboard/products');
  await page.getByRole('button', { name: 'Редактировать', exact: true }).first().click();
  await page.getByText('Считать камерой', { exact: true }).click();
  await page.getByRole('button', { name: 'Ввести вручную' }).click();
  await page.getByLabel('Показание дисплея').fill('480');
  await page.getByText('Пустая бутылка · 480 г').click();
  await expect(page.getByLabel('Вес пустой (г)')).toHaveValue('480');
  await expect(page.getByLabel('Вес полной (г)')).toHaveValue('1150');
  expect(
    (await (await page.request.get('/api/products')).json()).personalProducts[0].emptyBottleWeightG
  ).toBe(450);
});

test('camera shortcut scans first, applies to one bottle and reopens without losing the selection', async ({
  page,
}) => {
  await bottle(page);
  await denyCamera(page);
  await page.goto('/dashboard');
  const shortcut = page.getByRole('link', { name: 'Камера', exact: true });
  await shortcut.click();
  await expect(page.getByText(/Разрешите камеру/)).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/calculator$/);
  await expect(page.getByRole('button', { name: 'Включить фонарик' })).toHaveCount(0);
  await photo(page, '800');
  await page.getByText('Взять 800 г').click();
  await expect(page.getByText('Выберите бутылку для расчёта')).toBeInViewport();
  await page.getByText('Выберите продукт', { exact: true }).click();
  await page.getByRole('option', { name: /Тестовый ром/ }).click();
  await expect(page.locator('#currentWeight')).toHaveValue('800');
  await expect(page.getByText('350', { exact: true })).toBeVisible();
  await shortcut.click();
  await expect(page.getByRole('dialog')).toContainText('Тестовый ром');
  await page.keyboard.press('Escape');
  await expect(page.locator('#currentWeight')).toHaveValue('800');
  await page.reload();
  await expect(page.getByText('Выберите продукт', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#currentWeight')).toHaveValue('');
});

test('desktop camera reacts to darkness, toggles light with support, releases on close', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/dashboard');
  await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const stream = canvas.captureStream(10);
    const track = stream.getVideoTracks()[0];
    const timer = setInterval(() => {
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (track.readyState === 'ended') clearInterval(timer);
    }, 100);
    Object.defineProperty(track, 'getCapabilities', { value: () => ({ torch: true }) });
    Object.defineProperty(track, 'applyConstraints', {
      value: async (options: { advanced: { torch: boolean }[] }) => {
        document.body.dataset.torch = String(options.advanced[0].torch);
      },
    });
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => stream } });
    Object.defineProperty(window, 'testTrack', { value: track });
  });
  await page.getByRole('link', { name: 'Камера', exact: true }).click();
  await expect(page.getByText(/Мало света/)).toBeVisible({ timeout: 8000 });
  await page.getByText('Включить фонарик').click();
  await expect(page.locator('body')).toHaveAttribute('data-torch', 'true');
  await page.getByText('Выключить фонарик').click();
  await expect(page.locator('body')).toHaveAttribute('data-torch', 'false');
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate('window.testTrack.readyState')).toBe('ended');
});
