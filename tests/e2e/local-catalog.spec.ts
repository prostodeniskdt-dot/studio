import { test, expect, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

test.skip(process.env.BARBOSS_LOCAL_TESTS !== '1', 'Requires local disposable database');

async function account(request: APIRequestContext,displayName: string) {
  const email=randomUUID()+'@example.invalid';
  const response=await request.post('/api/auth/signup',{data:{email,displayName,password:randomUUID()}});
  expect(response.ok()).toBe(true);
  return email;
}
test.beforeEach(async({page,baseURL})=>{
  expect(['localhost','127.0.0.1']).toContain(new URL(baseURL!).hostname);
  await account(page.request,'Полка');
  await page.addInitScript(()=>localStorage.setItem('cookie_consent','{}'));
});
const load = async (client:APIRequestContext) => (await (await client.get('/api/products')).json()).personalProducts;
const bottle={name:'Ангостура Оранж Биттерс',category:'Bitters',bottleVolumeMl:100,barcode:'0102030405067'};

test('archive preview keeps entered fields, records history and rejects stale updates',async({page})=>{
  const client=page.request;
  const {product}=await (await client.post('/api/products',{data:{product:{...bottle,costPerBottle:100,fullBottleWeightG:300}}})).json();
  await page.setViewportSize({width:390,height:844});
  await page.goto('/dashboard/products/archive');
  await page.getByLabel('Поиск по справочнику').fill('Angostura Orange');
  await page.getByRole('button',{name:'Дополнить карточку'}).click();
  await expect(page.getByRole('dialog')).toContainText('190 г');
  expect((await load(client))[0].emptyBottleWeightG).toBeNull();
  await page.getByRole('button',{name:'Подтвердить и сохранить'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await load(client))[0]).toMatchObject({...bottle,costPerBottle:100,fullBottleWeightG:300,emptyBottleWeightG:190});
  const path='/api/products/'+product.id;
  const edit=await client.patch(path,{data:{expectedUpdatedAt:product.updatedAt,product:{emptyBottleWeightG:140}}});
  expect(edit.status()).toBe(409);
  expect((await (await client.get(path)).json()).events[0].payload.before.emptyBottleWeightG).toBeNull();
  expect((await client.delete(path)).status()).toBe(200);
  expect((await load(client))[0]).toMatchObject({isActive:false,emptyBottleWeightG:190});
});

test('workspace switch keeps viewer read-only, scoped writes stop on removal',async({browser,page,baseURL})=>{
  const owner=page.request;
  const visitor=await browser.newPage({baseURL});
  const email=await account(visitor.request,'Коллега');
  const identity=async()=> (await (await visitor.request.get('/api/auth/me')).json()).user;
  const personal=(await identity()).workingBarId;
  expect((await owner.post('/api/bar/members',{data:{email,role:'viewer'}})).ok()).toBe(true);
  const current=await identity();
  expect(current.bars).toHaveLength(2);
  expect((await visitor.request.post('/api/products',{data:{product:bottle}})).status()).toBe(403);
  await visitor.goto('/dashboard');
  const chooser=visitor.getByRole('combobox',{name:'Выбрать заведение'});
  await expect(chooser).toHaveValue(current.workingBarId);
  await chooser.selectOption(personal);
  await visitor.waitForLoadState('networkidle');
  await expect(chooser).toHaveValue(personal);
  await visitor.reload();
  await expect(chooser).toHaveValue(personal);
  await owner.delete('/api/bar/members/'+current.id);
  const headers={'x-bar-id':current.workingBarId};
  expect((await visitor.request.get('/api/products',{headers})).status()).toBe(403);
  await visitor.close();
});

test('publishing is moderated and cannot move local cards or alter a global product',async({page})=>{
  const c=page.request;
  expect((await c.post('/api/products',{data:{product:{...bottle,isInLibrary:true}}})).status()).toBe(403);
  const {product}=await (await c.post('/api/products',{data:{product:bottle}})).json();
  const path='/api/products/'+product.id;
  expect((await c.patch(path,{data:{sendToLibrary:true}})).ok()).toBe(true);
  expect((await c.get('/api/products/review')).status()).toBe(403);
  expect((await c.patch(path,{data:{product:{barId:null,isInLibrary:true}}})).status()).toBe(403);
  expect((await load(c))[0]).toMatchObject({id:product.id,barId:product.barId,isInLibrary:false});
});

test('superblank keeps all sizes and rolls back an import if a later row is invalid',async({page})=>{
  const client=page.request;
  const file={name:'bar.xlsx',mimeType:'application/octet-stream',buffer:readFileSync('INNVENTsuperblanc894S v.4.2.xlsx')};
  const upload=await client.post('/api/inventory/import-blank',{multipart:{file}});
  const body=await upload.json();
  expect(body).toMatchObject({createdProducts:212,lineCount:212});
  const path='/api/sessions/'+body.sessionId;
  const { lines }=await (await client.get(path)).json();
  const row={name:'Контрольный товар',code:'',barcode:'',group:'',unitRaw:'г',quantityFact:20};
  const fail=await client.patch(path,{data:{
    snapshot:lines.map(({id,revision}:{id:string;revision:number})=>({id,revision})),
    inventoryImport:{isPremix:false,rows:[row,{...row,unitRaw:'ошибка'}]},
  }});
  expect(fail.ok()).toBe(false);
  expect(await load(client)).toHaveLength(212);
  const repeat=await client.post('/api/inventory/import-blank',{multipart:{file,confirmDuplicate:'true'}});
  expect(await repeat.json()).toMatchObject({createdProducts:0,lineCount:212});
});

test('staff can propose local products and cannot change an owner’s recipe', async ({ browser, page, baseURL }) => {
  const owner = page.request;
  const colleague = await browser.newContext({ baseURL });
  try {
    const staff = colleague.request;
    const email = await account(staff, 'Бармен');
    const invitation = await owner.post('/api/bar/members', { data: { email, role: 'staff' } });
    expect(invitation.ok()).toBe(true);
    const { product } = await (await staff.post('/api/products', { data: { product: bottle } })).json();
    expect((await load(owner))[0].id).toBe(product.id);
    const recipe = { name: 'Пробный премикс', category: 'Premix', bottleVolumeMl: 100,
      premixIngredients: [{ productId: product.id, volumeMl: 100, ratio: 1 }] };
    const { product: premix } = await (await owner.post('/api/products', { data: { product: recipe } })).json();
    const path = '/api/products/' + premix.id;
    expect((await staff.patch(path, { data: { product: { premixIngredients: [] } } })).status()).toBe(403);
    expect((await staff.delete(path)).status()).toBe(403);
    expect((await owner.patch(path, { data: { sendToLibrary: true } })).status()).toBe(400);
    expect((await load(owner)).find((p: {id:string}) => p.id === premix.id)).toMatchObject(recipe);
    const propose = () => staff.patch('/api/products/' + product.id, { data: { sendToLibrary: true } });
    expect((await propose()).ok()).toBe(true);
    expect((await propose()).status()).toBe(409);
  } finally {
    await colleague.close();
  }
});

test('iiko preview is read-only and requires explicit selection and the same workspace', async ({page}) => {
  const endpoint = '/api/integrations/iiko';
  const client = page.request;
  const {user} = await (await client.get('/api/auth/me')).json();
  const action = {action:'import', preview:randomUUID(), ids:['1']};
  const headers = {'x-bar-id':user.workingBarId};
  expect((await client.post(endpoint,{data:action})).status()).toBe(403);
  expect((await client.post(endpoint,{data:action,headers})).status()).toBe(409);
  expect(await load(client)).toHaveLength(0);

  const submissions: unknown[] = [];
  await page.route('**'+endpoint, async route => {
    const body = route.request().postDataJSON();
    submissions.push(body);
    const item = {id:'1',name:'Джин 0,7 л',group:'Джин',category:'Gin',num:'007',ml:700,alcohol:true,existing:false};
    await route.fulfill({ json: body.action === 'preview' ?
      {preview:action.preview,closed:true,groupsAvailable:true,rows:[item,{...item,id:'2',num:'008',existing:true}]} :
      {added:1,skipped:0} });
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/dashboard/products');
  await page.getByText('Импорт из iiko',{exact:true}).click();
  await page.getByPlaceholder('bar.iiko.it').fill('sample.iiko.it');
  await page.getByLabel('Логин iikoOffice').fill('example');
  await page.getByLabel('Пароль iikoOffice').fill('temporary-fixture');
  await page.getByRole('button',{name:'Проверить подключение'}).click();
  await expect(page.getByText('Номенклатура доступна')).toBeVisible();
  expect(submissions).toHaveLength(1);
  expect(submissions[0]).toMatchObject({action:'preview',pass:expect.stringMatching(/^[0-9a-f]{40}$/)});
  expect(JSON.stringify(submissions)).not.toContain('temporary-fixture');
  await expect(page.getByRole('button',{name:'Добавить в бар · 0'})).toBeDisabled();
  await page.getByText('Выбрать все новые из списка').click();
  await page.getByRole('button',{name:'Добавить в бар · 1'}).click();
  await expect(page.getByText('Импорт завершён')).toBeVisible();
  expect(submissions[1]).toEqual(action);
});
