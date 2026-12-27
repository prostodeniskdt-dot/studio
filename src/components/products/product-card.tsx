'use client';

import { useAuthSession } from '@/contexts/auth-context';
import { archiveCard } from '@/lib/catalog/archive';
import { mayBeEstimate } from '@/lib/catalog/suggestions';
import * as React from 'react';
import { Edit2, MoreHorizontal } from 'lucide-react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { Product } from '@/lib/types';
import { buildProductDisplayName, translateCategory, translateSubCategory, cn } from '@/lib/utils';
import { isProductCardComplete } from '@/lib/inventory-import/completeness';

interface ProductCardProps {
  product: Product;
  onEdit: (product: Product) => void;
  onArchive: (product: Product) => void;
  onSendToLibrary?: (product: Product) => void;
  isArchiving?: boolean;
  compact?: boolean;
}

export const ProductCard = React.memo<ProductCardProps>(({ 
  product, 
  onEdit, 
  onArchive, 
  onSendToLibrary,
  isArchiving = false,
  compact = true
}) => {
  const {user}=useAuthSession();
  const editable=product.barId ? user?.barAccess==='owner' : user?.profile?.role==='admin' && user?.barAccess!=='viewer';
  const archive = archiveCard(product.name);
  const estimated = mayBeEstimate(product);
  const isActive = product.isActive ?? true;
  const canSendToLibrary = user?.barAccess!=='viewer' && onSendToLibrary && product.barId && product.isInLibrary !== true;
  const isPremixCard = product.isPremix === true || product.category === 'Premix';
  const calculatorOk = !isPremixCard && isProductCardComplete(product);

  return (
    <Card 
      className={cn(
        "flex flex-col transition-all duration-200 hover:shadow-md",
        compact && "hover:scale-[1.01]",
        isActive 
          ? isPremixCard
            ? "border-border hover:border-primary/40"
            : calculatorOk
              ? "border-emerald-600/55 ring-1 ring-emerald-600/25 hover:border-emerald-600/70"
              : "border-red-600/65 ring-1 ring-red-600/25 hover:border-red-600/85"
          : "opacity-60"
      )}
    >
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <CardTitle className="text-base font-semibold truncate flex items-center gap-2">
              {isActive && (
                <div className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse shrink-0" />
              )}
              <span className="truncate">{buildProductDisplayName(product.name, product.bottleVolumeMl)}</span>
            </CardTitle>
            <CardDescription className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
              <Badge variant="secondary" className="text-xs">
                {translateCategory(product.category)}
              </Badge>
              {product.subCategory && (
                <Badge variant="outline" className="text-xs">
                  {translateSubCategory(product.subCategory)}
                </Badge>
              )}
              <Badge 
                variant={isActive ? 'default' : 'outline'} 
                className="text-xs"
              >
                {isActive ? 'Активен' : 'Архивирован'}
              </Badge>
              {!isPremixCard && isActive && (
                <Badge
                  variant={calculatorOk ? 'outline' : 'destructive'}
                  className="text-xs border-dashed"
                >
                  {archive?.warning ? 'Сверьте версию' : !product.usesVolumeCalculator && product.usesVolumeCalculator!=null ? 'Ручной учёт' : estimated ? 'Возможна оценка' : calculatorOk ? 'Веса заполнены' : 'Уточните веса и объём'}
                </Badge>
              )}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      
      <CardContent className="flex-1 pb-2">
        {archive?.english && <p className="mb-2 text-xs text-muted-foreground">{archive.english}</p>}
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-3 text-xs">
          <div>Объём<b className="block text-sm">{product.bottleVolumeMl ? product.bottleVolumeMl+' мл':'—'}</b></div>
          <div>Тара<b className="block text-sm">{product.emptyBottleWeightG!=null ? product.emptyBottleWeightG+' г':'—'}</b></div>
          <div>Полная<b className="block text-sm">{product.fullBottleWeightG ? product.fullBottleWeightG+' г':'—'}</b></div>
        </div>
        {archive?.warning && <p className="mt-2 text-xs">{archive.warning}</p>}
        {product.barcode && <p className="mt-2 text-xs text-muted-foreground">Штрихкод {product.barcode}</p>}
      </CardContent>
      {(editable || canSendToLibrary) && <CardFooter className="flex gap-2 border-t pt-2">
        {editable && <Button variant="outline" size="sm" onClick={()=>onEdit(product)} className="flex-1 text-xs">
          <Edit2 className="mr-1 size-4"/>Редактировать
        </Button>}
        {(!(product.isInLibrary && isPremixCard) || canSendToLibrary) && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={isArchiving} aria-label="Действия с карточкой">
              <MoreHorizontal className="size-4"/>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {editable && !(product.isInLibrary && isPremixCard) &&
              <DropdownMenuItem onClick={()=>onArchive(product)}>{isActive?'Архивировать':'Восстановить'}</DropdownMenuItem>}
            {canSendToLibrary && <DropdownMenuItem onClick={()=>onSendToLibrary?.(product)}>Предложить в библиотеку</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
      </CardFooter>}
    </Card>
  );
});

ProductCard.displayName = 'ProductCard';

