'use client';

import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogHeader } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CameraWeight } from './camera-weight';
import { ScaleControls } from './scale-controls';
import { useScale } from '@/contexts/scale-context';
import { unitLabels } from '@/lib/inventory-import/row-handling';
import { weighedStock } from '@/lib/scales/stock';
import type { InventoryLine, Product } from '@/lib/types';
import { buildProductDisplayName } from '@/lib/utils';

export function InventoryWeighing({ line, onClose, apply }: {
  line: InventoryLine & { product: Product };
  onClose: () => void;
  apply: (amount: number) => void;
}) {
  const { ready, take, busy } = useScale();
  const mode = line.stockMode ?? 'volume_ml';
  const unit = unitLabels[mode];
  const format = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 3 }) + ' ' + unit;

  function actions(grams:number, confirm:(amount:number)=>void) {
    const result = weighedStock(grams, mode, line.product);
    if ('error' in result) return <p role="alert" className="text-sm text-destructive">{result.error}</p>;
    return (
        <div className="space-y-2 border-t pt-3">
          {line.counted && <p className="text-sm">Сейчас в черновике {format(line.endStock)}</p>}
          <Button type="button" className="h-11 w-full" onClick={() => confirm(result.value)}>
            {line.counted ? 'Заменить на ' : 'Внести '}{format(result.value)}
          </Button>
          {line.counted && <Button type="button" className="h-11 w-full" variant="outline" onClick={() => confirm(line.endStock + result.value)}>
            Прибавить до {format(line.endStock + result.value)}
          </Button>}
          <p className="text-xs text-muted-foreground">Изменения попадут в черновик. Затем нажмите «Сохранить».</p>
        </div>
    );
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent onOpenAutoFocus={event => event.preventDefault()} className="max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl p-5">
      <DialogHeader className="text-left">
        <DialogTitle className="pr-5 leading-tight">{mode === 'volume_ml' ? buildProductDisplayName(line.product.name, line.product.bottleVolumeMl) : line.product.name}</DialogTitle>
        <DialogDescription>
          {mode === 'volume_ml' ? 'Поставьте бутылку целиком. Вес тары вычитается по карточке продукта.' :
            'Если используете ёмкость, обнулите весы с пустой тарой.'}
        </DialogDescription>
      </DialogHeader>
      <CameraWeight wide disabled={busy} subject={line.product.name}>
        {(grams,close)=>actions(grams,amount=>{
          apply(amount);
          close();
          onClose();
        })}
      </CameraWeight>
      <ScaleControls/>
      {ready && actions(ready.grams, async amount=>{
        if (await take(ready)) {
          apply(amount);
          onClose();
        }
      })}
    </DialogContent>
  </Dialog>;
}
