'use client';
import { workspaceFetch } from '@/lib/workspace-fetch';
import * as React from 'react';
import { ProductsCardView } from "@/components/products/products-card-view";
import { useProducts } from "@/contexts/products-context";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { HelpIcon } from '@/components/ui/help-icon';
import { useAuthSession, getWorkingBarId } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import type { Product, ProductCategory } from '@/lib/types';
import { buildProductDisplayName } from '@/lib/utils';
import { ProductForm } from '@/components/products/product-form';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Library, Upload, ArrowDownToLine } from 'lucide-react';
import Link from 'next/link';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export default function ProductsPage() {
    const { personalProducts, isLoading, upsertProduct } = useProducts();
    const [isSheetOpen, setIsSheetOpen] = React.useState(false);
    const [editingProduct, setEditingProduct] = React.useState<Product | undefined>(undefined);
    const [isArchiving, setIsArchiving] = React.useState<string | null>(null);
    const [showArchived, setShowArchived] = React.useState(false);
    const [searchQuery, setSearchQuery] = React.useState('');
    const [selectedCategory, setSelectedCategory] = React.useState<ProductCategory | undefined>();
    const [selectedSubCategory, setSelectedSubCategory] = React.useState<string | undefined>();
    const [productToSendToLibrary, setProductToSendToLibrary] = React.useState<Product | null>(null);
    const [isSendingToLibrary, setIsSendingToLibrary] = React.useState(false);

    const { user } = useAuthSession();
    const barId = getWorkingBarId(user);
    const { toast } = useToast();

    const handleOpenSheet = (product?: Product) => {
        setEditingProduct(product);
        setIsSheetOpen(true);
    };

    const handleCloseSheet = () => {
        setIsSheetOpen(false);
        setEditingProduct(undefined);
    };

    const handleArchiveAction = (product: Product) => {
        if (!barId) return;
        setIsArchiving(product.id);
        const currentIsActive = product.isActive ?? true;

        (async () => {
            try {
                const res = await workspaceFetch(`/api/products/${product.id}`, {
                    method: 'PATCH',
                    headers: {
                        'content-type': 'application/json',
                    },
                    body: JSON.stringify({ product: { isActive: !currentIsActive }, expectedUpdatedAt: product.updatedAt }),
                });
                const json = await res.json();
                if (!res.ok) throw new Error(json?.error || 'Failed to update product');

                if (typeof window !== 'undefined' && barId) {
                    try { localStorage.removeItem(`barboss_products_cache_${barId}`); } catch {}
                }
                toast({ title: "Статус продукта изменен." });
                if (json?.product) upsertProduct(json.product as Product);
            } catch {
                toast({ variant: 'destructive', title: 'Ошибка', description: 'Не удалось обновить продукт.' });
            } finally {
                setIsArchiving(null);
            }
        })();
    };

    const handleSendToLibrary = (product: Product) => {
        setProductToSendToLibrary(product);
    };

    const confirmSendToLibrary = async () => {
        if (!productToSendToLibrary || !barId) return;

        setIsSendingToLibrary(true);

        try {
            const res = await workspaceFetch(`/api/products/${productToSendToLibrary.id}`, {
                method: 'PATCH',
                headers: {
                    'content-type': 'application/json',
                },
                body: JSON.stringify({ sendToLibrary: true, expectedUpdatedAt: productToSendToLibrary.updatedAt }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json?.error || 'Failed to send to library');
            
            if (typeof window !== 'undefined' && barId) {
                try {
                    localStorage.removeItem(`barboss_products_cache_${barId}`);
                } catch (e) {
                    // Игнорировать ошибки очистки кэша
                }
            }
            
            if (json?.product) {
                upsertProduct({
                    ...(json.product as Product),
                    ...(productToSendToLibrary.premixIngredients?.length
                        ? { premixIngredients: productToSendToLibrary.premixIngredients }
                        : {}),
                });
            }
            toast({ 
                title: "Продукт отправлен на проверку",
                description: `Продукт "${buildProductDisplayName(productToSendToLibrary.name, productToSendToLibrary.bottleVolumeMl)}" останется в вашем баре. После проверки в библиотеке появится копия.`
            });
            setProductToSendToLibrary(null);
        } catch (serverError) {
            toast({
                variant: 'destructive',
                title: 'Ошибка отправки в библиотеку',
                description: 'Не удалось отправить продукт в библиотеку. Попробуйте еще раз.',
            });
        } finally {
            setIsSendingToLibrary(false);
        }
    };

    if (isLoading || !personalProducts) {
        return (
            <div className="w-full space-y-4">
                <div className="space-y-2">
                    <Skeleton className="h-10 w-64" />
                    <Skeleton className="h-4 w-96" />
                </div>
                <Card>
                    <CardHeader>
                        <Skeleton className="h-6 w-48" />
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-3">
                            {[...Array(5)].map((_, i) => (
                                <Skeleton key={i} className="h-12 w-full" />
                            ))}
                        </div>
                    </CardContent>
                </Card>
            </div>
        )
    }

    return (
        <div className="w-full space-y-4">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <HelpIcon 
                        description="Добавьте продукты с указанием веса полной и пустой бутылки. Это необходимо для корректной работы калькулятора."
                    />
                    <span className="text-sm text-muted-foreground">Подсказка работы раздела</span>
                </div>
                <Link href="/dashboard/products/library">
                    <Button variant="outline" className="gap-2">
                        <Library className="h-4 w-4" />
                        Библиотека продуктов
                    </Button>
                </Link>
            </div>

            <Link href="/dashboard/products/archive" className="flex items-center justify-between gap-3 rounded-xl bg-zinc-950 p-4 text-white">
              <div><h2 className="font-bold text-primary">Справочник бутылок</h2>
                <p className="mt-1 text-xs text-zinc-300">Проверить фасовки и дополнить пустые поля</p></div>
              <span className="text-xl text-primary">→</span>
            </Link>
            {user?.barAccess === 'owner' && (
              <Link href="/dashboard/products/iiko" className="flex items-center gap-3 rounded-xl border bg-card p-4 hover:border-primary">
                <ArrowDownToLine className="size-5 shrink-0" />
                <div className="flex-1">
                  <h2 className="font-bold">Импорт из iiko</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Проверить подключение и выбрать товары</p>
                </div>
                <span aria-hidden="true">→</span>
              </Link>
            )}
            <ProductsCardView
                products={personalProducts || []}
                onEdit={handleOpenSheet}
                onArchive={handleArchiveAction}
                onSendToLibrary={handleSendToLibrary}
                onAdd={() => handleOpenSheet()}
                isArchiving={isArchiving}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                selectedCategory={selectedCategory}
                onCategoryChange={setSelectedCategory}
                selectedSubCategory={selectedSubCategory}
                onSubCategoryChange={setSelectedSubCategory}
                showArchived={showArchived}
                onShowArchivedChange={setShowArchived}
            />

            {/* Форма редактирования продукта */}
            <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
                <SheetContent className="overflow-y-auto max-w-3xl">
                    <SheetHeader>
                        <SheetTitle>
                            {editingProduct 
                                ? `Редактировать: ${buildProductDisplayName(editingProduct.name, editingProduct.bottleVolumeMl)}` 
                                : 'Добавить новый продукт'}
                        </SheetTitle>
                    </SheetHeader>
                    <ProductForm 
                        product={editingProduct} 
                        onFormSubmit={handleCloseSheet} 
                    />
                </SheetContent>
            </Sheet>

            {/* Диалог подтверждения отправки в библиотеку */}
            <AlertDialog open={!!productToSendToLibrary} onOpenChange={(open) => !open && setProductToSendToLibrary(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Отправить продукт в библиотеку?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Вы уверены, что хотите отправить продукт "{productToSendToLibrary ? buildProductDisplayName(productToSendToLibrary.name, productToSendToLibrary.bottleVolumeMl) : ''}" в общую библиотеку? 
                            Администратор проверит предложение. Исходная карточка останется в баре. Цены и поставщик не публикуются.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel onClick={() => setProductToSendToLibrary(null)}>Отмена</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmSendToLibrary}
                            disabled={isSendingToLibrary}
                        >
                            {isSendingToLibrary ? 'Отправка...' : 'Отправить в библиотеку'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
