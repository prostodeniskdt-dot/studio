import { test, expect } from '@playwright/test';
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
