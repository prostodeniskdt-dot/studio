import { duplicates, iikoHost, readItems } from '@/lib/iiko/catalog';
import { previewCatalog } from '@/lib/iiko/client';

const host = 'demo.iiko.it';
const key = 'b14a291e-12fb-4317-a3da-4c44a6ccc690';
const product = {type:'GOODS', name:'Jameson 0,7 л', num:'00041', id:'1', parent:'group'};
const group = {id:'group', name:'Виски', parent:'bar'};
const groups = [group,{id:'bar',name:'Бар'}];

test('only accepts iikoOffice hosts, HTTPS port 443 and the fixed resto path', () => {
  expect(iikoHost(' https://Demo.iiko.it:443/resto/ ')).toBe(host);
  expect(iikoHost(host)).toBe(host);
  for (const address of ['http://'+host,host+':8080',host+'.invalid','127.0.0.1','a@'+host,host+'/auth',
    'bar.test.iiko.it',host+'?foo',host+'#foo','localhost','https://'+host+'/../']) {
    expect(iikoHost(address)).toBeUndefined();
  }
});

test('maps goods, preserves article zeros, excludes dishes, deleted items and non-alcoholic drinks from alcohol suggestions', () => {
  const items = readItems([product, {...product,id:'2',deleted:true},{...product,id:'3',type:'DISH'},
    {...product,id:'4',name:'Виски безалкогольный'}, {...product,id:'5',name:'Виски 12 лет',unitCapacity:1},
    {...product,id:'6', name:'Пиво 0,0% 500 мл'}], groups);
  expect(items).toHaveLength(4);
  expect(items[0]).toMatchObject({name:product.name, ml:700, num:'00041', category:'Whiskey', group:'Бар / Виски', alcohol:true});
  expect(items[1].alcohol).toBe(false);
  expect(items[2].ml).toBe(0);
  expect(items[3].alcohol).toBe(false);
});

test('does not replace by article, previous source ID, name or archived cards', () => {
  const old = {id:'old', externalCode:'002', name:'Джин', bottleVolumeMl:700};
  const known = duplicates([old]);
  expect(known.has({...old, id:'other', name:'Новое имя'})).toBe(true);
  expect(known.has({...old, name:'Новое имя', externalCode:null})).toBe(true);
  const next = {...old, id:'other', name:'Джин 0,7 л', externalCode:null};
  expect(known.has(next)).toBe(true);
  expect(known.has({...next, bottleVolumeMl:0})).toBe(true);
  expect(known.has({...next,name:'Джин 1 л', bottleVolumeMl:1000})).toBe(false);
});

test('checks read permissions independently of login and releases the session on failure', async () => {
  const send = jest.fn().mockResolvedValueOnce(key).mockResolvedValueOnce('unexpected response containing secret').mockResolvedValueOnce('');
  await expect(previewCatalog(host,'test','fake',send)).rejects.toThrow('не вернула список товаров');
  expect(send.mock.calls.map(c=>c[1])).toEqual(['auth','v2/entities/products/list','logout']);
  expect(send.mock.calls[2][2]).toEqual({key});
});

test('a failed login never tries other endpoints or exposes the response', async () => {
  const send = jest.fn().mockResolvedValue('secret');
  await expect(previewCatalog(host,'test','fake',send)).rejects.toThrow('не выдала ключ');
  expect(send).toHaveBeenCalledTimes(1);
});

test('optional group failure preserves goods, excludes secrets and reports failed logout', async () => {
  const send = jest.fn().mockResolvedValueOnce(key).mockResolvedValueOnce(JSON.stringify([{...product,price:998877}]))
    .mockRejectedValue(new Error('secret'));
  const result = await previewCatalog(host,'test','fake',send);
  expect(result).toMatchObject({groupsAvailable:false,closed:false,items:[{name:product.name}]});
  expect(JSON.stringify(result)).not.toMatch(/secret|fake|998877|b14a291e/);
});
