import { calculateVolumeMl } from '@/lib/calculator';
import { parseVolumeMlFromText } from '@/lib/inventory-import/normalize';
import { resolveImportRowEconomics as resolve } from '@/lib/inventory-import/row-handling';
import { parseSessionUploadBuffer } from '@/lib/inventory-import/parse-session-upload';
import { parseBlankRowsFromPdfExtractedText } from '@/lib/inventory-import/parse-pdf';
import { changedLines, mergeDraft } from '@/lib/sessions/draft';
import { buildSessionExportAoa, DEFAULT_EXPORT_PREF } from '@/lib/session-export/mirror-format';
import type { InventoryLine, Product } from '@/lib/types';
import * as XLSX from 'xlsx';

const weight = (currentWeightG: number) => calculateVolumeMl({
  currentWeightG, fullBottleWeightG: 1100, emptyBottleWeightG: 400, bottleVolumeMl: 700,
});
test.each([[400,0], [750,350], [1100,700]])('weight %i g', (g, volumeMl) => {
  expect(weight(g)).toMatchObject({ ok: true, volumeMl });
});
test('weight below tare has a useful error', () => {
  expect(weight(390)).toMatchObject({ ok: false, errors: [expect.stringContaining('тары')] });
});
test.each(['750 мл','0,75л','0.75 l'])('recognizes %s', text => expect(parseVolumeMlFromText(text)).toBe(750));

test('XLSX preserves Cyrillic units, blanks and zeroes', async () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Код','Наименование','Ед. изм.','Кол-во'],
    ['1','Ром','мл',200], ['2','Сок','шт.',2], ['3','Лайм','кг',3],
    ['4','Сироп','л','0,5'], ['5','Джин','мл',0], ['6','Мята','г',''],
  ]));
  const result = await parseSessionUploadBuffer(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}),'test.xlsx');
  if (result.kind !== 'accountant_blank') throw Error(result.kind);
  expect(result.rows.map(resolve).map(x => [x.stockMode, x.endStock])).toEqual([
    ['volume_ml',200],['pieces',2],['kilograms',3],['volume_ml',500],['volume_ml',0],['grams',0],
  ]);
  expect(result.rows[5].quantityFact).toBeNull();
  expect(() => resolve({...result.rows[0], unitRaw: 'короб'})).toThrow('единицу');
});

test('tare sheet does not become an inventory measurement', () => {
  const rows = parseBlankRowsFromPdfExtractedText('Объём бутылки Масса тары\nДжин 700 мл 432 г');
  expect(rows[0]).toMatchObject({bottleMl:700,tareG:432,quantityFact:null});
});

const line: InventoryLine = {
  id:'one', productId:'p', inventorySessionId:'s', counted:false, revision:1,
  startStock:0,purchases:0,sales:0,endStock:0,theoreticalEndStock:0,
  differenceVolume:0,differencePercent:0,differenceMoney:0,
};
test('draft distinguishes an empty field from an explicit zero and detects concurrent edits', () => {
  const zero = {...line,counted:true};
  expect(changedLines([line],[zero])).toEqual([zero]);
  expect(mergeDraft([line],[zero]).merged).toEqual([zero]);
  const concurrent = {...line,revision:2,counted:true,endStock:12};
  expect(mergeDraft([concurrent],[zero])).toEqual({merged:[concurrent],conflicts:[zero]});
  expect(mergeDraft([{...zero,revision:2}],[zero]).conflicts).toEqual([]);
});

test('export of mixed units retains unit, explicit zero and blank', () => {
  const product = { id:'p', name:'Лайм', category:'Other', bottleVolumeMl:1 } as Product;
  const rows = buildSessionExportAoa(DEFAULT_EXPORT_PREF, [line,{...line,stockMode:'kilograms',counted:true}],new Map([['p',product]]),{});
  expect(rows.map(r => r.slice(-2))).toEqual(expect.arrayContaining([['мл',''],['кг',0]]));
});
