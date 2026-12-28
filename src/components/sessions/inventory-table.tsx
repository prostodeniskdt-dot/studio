'use client';

import * as React from 'react';
import type { InventoryLine, Product, CalculatedInventoryLine } from '@/lib/types';
import { unitLabels } from '@/lib/inventory-import/row-handling';
import { calculateLineFields } from '@/lib/calculations';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { cn, translateCategory, translateSubCategory, buildProductDisplayName } from '@/lib/utils';
import { InventoryWeighing } from '@/components/scales/inventory-weighing';
import { Loader2, Package, ShoppingCart, Camera } from 'lucide-react';
import { EmptyState } from '@/components/ui/empty-state';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

type LocalCalculatedLine = CalculatedInventoryLine & { product: Product };

type InventoryTableProps = {
  lines: InventoryLine[];
  setLines: React.Dispatch<React.SetStateAction<InventoryLine[] | null>>;
  products: Product[];
  isEditable: boolean;
  onAddToOrder?: (line: LocalCalculatedLine) => void;
};

type GroupedLines = Record<string, Record<string, LocalCalculatedLine[]>>;


const InventoryTableInner: React.FC<InventoryTableProps> = ({ lines, setLines, products, isEditable, onAddToOrder }) => {
  const [weighId, setWeighId] = React.useState<string>();
  const [unfilledOnly, setUnfilledOnly] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const productsById = React.useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [products]);

  const calculatedLines = React.useMemo(() => {
    return lines
      .map(line => {
        const product = productsById.get(line.productId);
        if (!product) return null;
        const calculatedFields = calculateLineFields(line, product);
        return { ...line, product, ...calculatedFields };
      })
      .filter((l): l is LocalCalculatedLine => l !== null);
  }, [lines, productsById]);


  const weighing = weighId ? calculatedLines.find(line => line.id === weighId) : null;
  const groupedAndSortedLines = React.useMemo(() => {
    const search = query.trim().toLowerCase();
    return calculatedLines.filter(line =>
      (!isEditable || !unfilledOnly || !line.counted) &&
      (!search || [line.product.name, line.product.barcode, line.product.externalCode]
        .some(value => value?.toLowerCase().includes(search)))
    ).reduce<GroupedLines>((acc, line) => {
        const category = line.product?.category || 'Other';
        const subCategory = line.product?.subCategory || 'uncategorized';

        if (!acc[category]) acc[category] = {};
        if (!acc[category][subCategory]) acc[category][subCategory] = [];
        
        acc[category][subCategory].push(line);
        return acc;
    }, {});
  }, [calculatedLines, query, unfilledOnly, isEditable]);


  const handleInputChange = (lineId: string, field: keyof InventoryLine, value: string) => {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue) || numericValue < 0) return;
    const finalValue = value === '' ? 0 : numericValue;

    setLines(currentLines => {
        if (!currentLines) return null;
        return currentLines.map(line => 
            line.id === lineId ? { ...line, counted: value !== '', [field]: finalValue } : line
        );
    });
  };

  // Убрали totals, так как больше не показываем отклонения

  // Calculate completion percentage for progress indicator
  const completionPercentage = React.useMemo(() => {
    if (!lines || lines.length === 0) return 0;
    const filledLines = lines.filter(line => line.counted).length;
    return Math.round((filledLines / lines.length) * 100);
  }, [lines]);

  // Handle edge cases: missing or empty data
  if (!lines || lines.length === 0) {
    return (
      <EmptyState
        icon={Package}
        title="Нет данных для отображения"
        description="Добавьте продукты в инвентаризацию, чтобы увидеть таблицу."
      />
    );
  }

  if (!products || products.length === 0) {
    return (
      <div className="flex flex-col justify-center items-center h-48 text-center p-4">
        <Loader2 className="h-6 w-6 animate-spin mb-4 text-muted-foreground" />
        <p className="text-muted-foreground mb-2">Продукты не загружены</p>
        <p className="text-sm text-muted-foreground">
          Загрузка списка продуктов...
        </p>
      </div>
    );
  }


  return (
    <>
      {/* Progress indicator */}
      {isEditable && (
        <div className="mt-6 space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Проверено {lines.filter(l => l.counted).length} из {lines.length}</span>
            <span className="font-semibold">{completionPercentage}%</span>
          </div>
          <Progress value={completionPercentage} className="h-2" />
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Input aria-label="Поиск по инвентаризации" className="min-w-[12rem] flex-1 bg-card"
          type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Название, код или штрихкод" />
        {isEditable && <Button variant={unfilledOnly ? 'default' : 'outline'} aria-pressed={unfilledOnly}
          onClick={() => setUnfilledOnly(prev => !prev)}>Только пропуски</Button>}
      </div>
      {isEditable && weighing && <InventoryWeighing key={weighing.id} line={weighing} onClose={() => setWeighId(undefined)}
        apply={amount => handleInputChange(weighing.id, 'endStock', String(amount))} />}
      <div className="mt-3 overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-full">Продукт</TableHead>
              <TableHead className="text-right">Факт.</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!Object.keys(groupedAndSortedLines).length && <TableRow>
              <TableCell className="py-8 text-center" colSpan={2}>{unfilledOnly && !query ? 'Все позиции проверены' : 'Нет совпадений'}</TableCell>
            </TableRow>}
            {Object.entries(groupedAndSortedLines).sort((a,b) => a[0].localeCompare(b[0])).map(([category, subCategories]) => (
              <React.Fragment key={category}>
                <TableRow className="bg-primary/10 hover:bg-primary/15 border-b-2 border-primary/20">
                  <TableCell colSpan={2} className="font-bold text-base py-3">
                    <div className="flex items-center gap-2">
                      <div className="h-1 w-1 rounded-full bg-primary" />
                      {translateCategory(category as any)}
                    </div>
                  </TableCell>
                </TableRow>
                {Object.entries(subCategories).sort((a,b) => a[0].localeCompare(b[0])).map(([subCategory, subCategoryLines]) => (
                  <React.Fragment key={subCategory}>
                    {subCategory !== 'uncategorized' && (
                      <TableRow className="bg-muted/30 hover:bg-muted/40">
                        <TableCell colSpan={2} className="py-2 pl-8 font-semibold text-sm">
                          <div className="flex items-center gap-2">
                            <div className="h-0.5 w-4 bg-muted-foreground/30" />
                            {translateSubCategory(subCategory as any)}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                    {subCategoryLines.sort((a,b) => buildProductDisplayName(a.product.name, a.product.bottleVolumeMl).localeCompare(buildProductDisplayName(b.product.name, b.product.bottleVolumeMl))).map(line => {
                      return (
                        <TableRow 
                          key={line.id} 
                          className="transition-colors"
                        >
                          <TableCell className="min-w-0 max-w-[55vw] font-medium pl-4 sm:max-w-none md:pl-10">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="min-w-0 break-words">
                                {(line.stockMode ?? 'volume_ml') === 'volume_ml'
                                  ? buildProductDisplayName(line.product.name, line.product.bottleVolumeMl) : line.product.name}
                              </span>
                              {isEditable && line.stockMode !== 'pieces' && (
                                <Button type="button" variant="outline" size="sm"
                                  aria-label={'Считать камерой · ' + line.product.name}
                                  onClick={() => setWeighId(line.id)}>
                                  <Camera/><span className="hidden sm:inline">Камера</span>
                                </Button>
                              )}
                              {line.counted && line.stockMode === 'volume_ml' && !!line.product.reorderPointMl && line.endStock < line.product.reorderPointMl && (
                                <Badge variant="destructive" className="shrink-0 text-xs">
                                  Минимальный остаток
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="align-top text-right sm:align-middle">
                            <div className="flex min-w-0 flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-end">
                              <div className="flex items-center justify-end gap-2 sm:justify-end">
                                <span className="min-w-[2rem] shrink-0 text-xs text-muted-foreground">
                                  {unitLabels[line.stockMode ?? 'volume_ml']}
                                </span>
                                {isEditable ? (
                                  <Input
                                    type="number"
                                    inputMode="decimal"
                                    min="0" step="any" placeholder="—" aria-label={'Остаток · ' + line.product.name}
                                    value={line.counted ? line.endStock : ''}
                                    onChange={(e) => handleInputChange(line.id!, 'endStock', e.target.value)}
                                    className={cn(
                                      'h-11 min-w-[5.5rem] max-w-[9rem] bg-background text-right text-base font-medium text-foreground tabular-nums',
                                      'border-2 border-primary/35 shadow-sm',
                                      /* iOS Safari: spinners steal width and can hide digits in narrow cells */
                                      '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
                                      'transition-colors duration-200 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/30 sm:h-10 sm:min-w-[6rem] sm:max-w-none sm:w-24 sm:text-sm'
                                    )}
                                  />
                                ) : (
                                  <span>{line.counted ? line.endStock : '—'}</span>
                                )}
                              </div>
                              {line.counted && line.stockMode === 'volume_ml' &&
                                line.product.reorderPointMl &&
                                line.endStock < line.product.reorderPointMl && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-11 w-full shrink-0 sm:h-8 sm:w-auto"
                                    onClick={() => onAddToOrder?.(line)}
                                    title="Добавить продукт в заказ"
                                  >
                                    <ShoppingCart className="mr-1 h-3 w-3" />
                                    Добавить в заказ
                                  </Button>
                                )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </React.Fragment>
                ))}
              </React.Fragment>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

export const InventoryTable = React.memo(InventoryTableInner);
