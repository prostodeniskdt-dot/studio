'use client';

import { Button } from '@/components/ui/button';
import { CameraDialog } from './camera-weight';
import { unitLabels } from '@/lib/inventory-import/row-handling';
import { weighedStock } from '@/lib/scales/stock';
import type { InventoryLine, Product } from '@/lib/types';
import { buildProductDisplayName } from '@/lib/utils';

export function InventoryWeighing({
  line,
  onClose,
  apply,
}: {
  line: InventoryLine & { product: Product };
  onClose: () => void;
  apply: (amount: number) => void;
}) {
  const mode = line.stockMode ?? 'volume_ml';
  const unit = unitLabels[mode];
  const format = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 3 }) + ' ' + unit;

  const subject =
    mode === 'volume_ml'
      ? buildProductDisplayName(line.product.name, line.product.bottleVolumeMl) +
        ' · Поставьте бутылку целиком.'
      : line.product.name + ' · Если используете ёмкость, обнулите весы с пустой тарой.';

  function confirm(amount: number) {
    apply(amount);
    onClose();
  }

  return (
    <CameraDialog
      subject={subject}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {(grams) => {
        const result = weighedStock(grams, mode, line.product);
        if ('error' in result)
          return (
            <p role="alert" className="text-sm text-destructive">
              {result.error}
            </p>
          );
        return (
          <div className="space-y-2 border-t pt-3">
            {line.counted && <p className="text-sm">Сейчас в черновике {format(line.endStock)}</p>}
            <Button type="button" className="h-11 w-full" onClick={() => confirm(result.value)}>
              {line.counted ? 'Заменить на ' : 'Внести '}
              {format(result.value)}
            </Button>
            {line.counted && (
              <Button
                type="button"
                className="h-11 w-full"
                variant="outline"
                onClick={() => confirm(line.endStock + result.value)}
              >
                Прибавить до {format(line.endStock + result.value)}
              </Button>
            )}
            <p className="text-xs text-muted-foreground">
              Изменения попадут в черновик. Затем нажмите «Сохранить».
            </p>
          </div>
        );
      }}
    </CameraDialog>
  );
}
