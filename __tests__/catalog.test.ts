import { readFileSync } from 'node:fs';
import { parseInventoryBlankXlsx } from '@/lib/inventory-import/parse-xlsx';
import { guessCategoryFromText } from '@/lib/inventory-import/category-guess';
import { findBestProductMatch, type ProductMatchCandidate } from '@/lib/inventory-import/match';
import { resolveImportRowEconomics } from '@/lib/inventory-import/row-handling';
import { archive, archiveWeight } from '@/lib/catalog/archive';
import { suggest } from '@/lib/catalog/suggestions';
import { patchFields } from '@/lib/api/product-patch-data';

const rows = parseInventoryBlankXlsx(readFileSync('INNVENTsuperblanc894S v.4.2.xlsx'));
test('superblank retains all package sizes, suppresses group headings and ignores formula zeros', () => {
  expect(rows).toHaveLength(212);
  expect(rows.map(x=>x.name)).toEqual(archive.map(c=>c.name));
  const pool: ProductMatchCandidate[]=[];
  for(const row of rows) {
    const econ=resolveImportRowEconomics(row);
    expect(row.quantityFact).toBeNull();
    expect(econ.defaultBottleMl).toBeLessThanOrEqual(1000);
    expect(findBestProductMatch(row,pool,false,{exactOnly:true})).toBeNull();
    pool.push({id:row.name,name:row.name,isPremix:false,barcode:null,externalCode:null,bottleVolumeMl:econ.defaultBottleMl});
  }
  expect(rows.filter(r=>r.group==='Джин' && guessCategoryFromText(r.group,r.name)==='Gin')).toHaveLength(34);
  expect(rows.filter(r=>r.name.includes('Блэк Лейбл')).map(r=>r.bottleMl)).toEqual([700,1000]);
  expect(rows.find(r=>r.name.includes('Сакура'))?.bottleMl).toBe(100);
  expect(rows.find(r=>r.name.includes('Ромашка'))?.bottleMl).toBe(200);
  expect(rows.find(r=>r.name.includes('Шмидт Оригинал'))?.volumeConflict).toBe(true);
});
test.each([['Люксардо Ромашка Биттер','Bitters'],['Ром','Rum'],['Сироп Ромашка','Syrup'],
  ['Gin','Gin'],['Виски','Whiskey']])('classifies %s by words',(name,category)=>{
  expect(guessCategoryFromText('',name)).toBe(category);
});
test('matching does not conflate package sizes, conflicting identifiers or equal contenders',()=>{
  const row={...rows[0],name:'Ром',bottleMl:700,barcode:'1234567890123',code:'41'};
  const card={id:'a',name:row.name,bottleVolumeMl:700,barcode:row.barcode,externalCode:'41',isPremix:false};
  for (const change of [{bottleVolumeMl:500},{barcode:'1234567890124'},{externalCode:'72'}]) {
    expect(findBestProductMatch(row,[{...card,...change}],false)).toBeNull();
  }
  expect(findBestProductMatch(row,[card,{...card,id:'b'}],false)).toBeNull();
});
test('archive respects contradictory evidence and already measured fields',()=>{
  expect(archive.filter(c=>c.warning)).toHaveLength(9);
  expect(archive.filter(archiveWeight)).toHaveLength(137);
  expect(archive.filter(c=>c.englishRow)).toHaveLength(159);
  for(const card of archive.filter(c=>c.warning)) expect(suggest(card)).toBeNull();
  const c=archive.find(r=>r.row===58)!;
  const bottle={name:c.name,bottleVolumeMl:100,emptyBottleWeightG:190};
  expect(suggest(c,bottle)).toEqual({fullBottleWeightG:284});
  expect(suggest(c,{...bottle,emptyBottleWeightG:177})).toBeNull();
  expect(suggest(c,{...bottle,fullBottleWeightG:300})).toBeNull();
  expect(suggest(c,{...bottle,bottleVolumeMl:200})).toBeNull();
});
test('ownership, publication and author are not writable fields',()=>{
  expect(patchFields.parse({id:'other',barId:'b',createdByUserId:'c',isInLibrary:true, name:'Bottle'})).toEqual({name:'Bottle'});
});

import { parseBlankDelimitedLines } from '@/lib/inventory-import/parse-delimited-text';
import { buildProductDisplayName, legacyProductDisplayName } from '@/lib/utils';
import { mayBeEstimate } from '@/lib/catalog/suggestions';

test('rejects repeated counted rows rather than discarding quantities', () => {
  const csv = 'Код;Наименование;Ед. изм.;Остаток\n1;Ром;мл;0\n1;Ром;мл;150';
  expect(() => parseBlankDelimitedLines(csv, ';')).toThrow('повторяется');
});
test('distinguishes an age from a trailing volume and flags legacy estimates', () => {
  expect(legacyProductDisplayName('Виски 12л 0,7', 700)).toBe('Виски 0,7 700 мл');
  expect(buildProductDisplayName('Виски 12л 0,7', 700)).toBe('Виски 12 лет 700 мл');
  expect(mayBeEstimate({name:'Джин',bottleVolumeMl:700,emptyBottleWeightG:500,fullBottleWeightG:1151})).toBe(true);
});
test('exact import requires a choice between indistinguishable cards', () => {
  const row = rows[0];
  const p = {id:'a',name:row.name,barcode:null,externalCode:null,isPremix:false};
  expect(() => findBestProductMatch(row,[p,{...p,id:'b'}],false,{exactOnly:true})).toThrow('Несколько карточек');
});
