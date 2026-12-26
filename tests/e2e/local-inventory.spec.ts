import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

// Creates disposable records only in an explicitly selected local test instance.
test.skip(process.env.BARBOSS_LOCAL_TESTS !== '1', 'Requires local test database');

test.beforeEach(async ({ baseURL, page }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname);
  const account = await page.request.post('/api/auth/signup', { data: {
    displayName: 'Тест инвентаризации', email: randomUUID() + '@example.invalid', password: randomUUID(),
  } });
  expect(account.ok()).toBe(true);
  await page.addInitScript(() => localStorage.setItem('cookie_consent', '{}'));
});

test('zero, offline draft, refresh, confirmed close', async ({page}) => {
  const csv = 'Код;Наименование;Ед. изм.;Кол-во\n1;Ром;мл;\n2;Мята;г;5';
  const imported = await page.request.post('/api/inventory/import-blank', { multipart: {
    file: { name: 'bar.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) },
  } });
  expect(imported.status()).toBe(200);
  const id = (await imported.json()).sessionId;
  await page.goto('/dashboard/sessions/' + id);
  const rum = page.getByLabel('Остаток · Ром');
  await expect(rum).toHaveValue('');
  await rum.fill('0');
  await expect(page.getByText('Проверено 2 из 2')).toBeVisible();
  await page.context().setOffline(true);
  await page.getByRole('button',{name:'Завершить',exact:true}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Завершить'}).click();
  await expect(page.getByText('Запись не подтверждена').first()).toBeVisible();
  await page.context().setOffline(false);
  await page.reload();
  await expect(rum).toHaveValue('0');
  await page.getByRole('button',{name:'Завершить',exact:true}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Завершить'}).click();
  await expect(rum).toHaveCount(0);
  const detail = await (await page.request.get('/api/sessions/' + id)).json();
  expect(detail.session.status).toBe('completed');
  expect(detail.lines.every((l: {counted: boolean})=>l.counted)).toBe(true);
});

test('a late conflict rolls back the full 76-line update', async ({page}) => {
  const csv = ['Код;Наименование;Ед. изм.;Кол-во', ...Array.from({ length: 76 }, (_,i) =>
    [i+10,randomUUID(),'мл',200].join(';'))].join('\n');
  const imported = await page.request.post('/api/inventory/import-blank', { multipart: {
    file: { name:'inventory.csv', mimeType:'text/csv', buffer:Buffer.from(csv) },
  } });
  const path = '/api/sessions/' + (await imported.json()).sessionId;
  const read = async () => (await page.request.get(path)).json();
  const {lines} = await read();
  expect(lines).toHaveLength(76);
  const edit = {...lines[75],endStock:36};
  expect((await page.request.patch(path,{data:{upsertLines:[edit]}})).ok()).toBe(true);
  const upsertLines = lines.map((l: object)=>({...l,endStock:398}));
  const stale = await page.request.patch(path,{data:{upsertLines}});
  expect(stale.status()).toBe(409);
  const closed = await page.request.patch(path,{data:{snapshot:lines,session:{status:'completed'}}});
  expect(closed.status()).toBe(409);
  const fresh = await read();
  expect(fresh.session.status).toBe('in_progress');
  expect(fresh.lines.map((l: {endStock:number})=>l.endStock).sort((a:number,b:number)=>a-b)).toEqual([36,...Array(75).fill(200)]);
});

test('concurrent reorder creates one draft line with the recommended quantity', async ({page}) => {
  const request = page.request;
  const supplierResponse = await request.post('/api/suppliers/new',{data:{supplier:{name:'Тестовый поставщик'}}});
  expect(supplierResponse.status()).toBe(200);
  const { supplier } = await supplierResponse.json();
  const productResponse = await request.post('/api/products',{data:{product:{
    name:'Сироп',category:'Syrup',bottleVolumeMl:750,defaultSupplierId:supplier.id,reorderQuantity:4,
  }}});
  expect(productResponse.status()).toBe(200);
  const {product} = await productResponse.json();
  const reorder = () => request.patch('/api/purchase-orders',{data:{productId:product.id}});
  const responses = await Promise.all([reorder(),reorder()]);
  expect(responses.map(r=>r.status())).toEqual([200,200]);
  const results = await Promise.all(responses.map(r=>r.json()));
  expect(results[0].orderId).toBe(results[1].orderId);
  expect(results.filter(result=>result.alreadyAdded)).toHaveLength(1);
  const {order} = await (await request.get('/api/purchase-orders/'+results[0].orderId)).json();
  expect(order.lines).toHaveLength(1);
  expect(order.lines[0].quantity).toBe(4);
});
