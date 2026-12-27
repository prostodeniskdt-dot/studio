'use client';

import { ReviewQueue } from '@/components/products/catalog-tools';
import { workspaceFetch } from '@/lib/workspace-fetch';
import * as React from 'react';
import { ProductsLibraryView } from '@/components/products/products-library-view';
import { useProducts } from '@/contexts/products-context';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { HelpIcon } from '@/components/ui/help-icon';
import { useAuthSession, getWorkingBarId } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import type { Product, ProductCategory } from '@/lib/types';
import { buildProductDisplayName } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ProductForm } from '@/components/products/product-form';

export default function ProductsLibraryPage() {
    const { libraryProducts, isLoading, upsertProduct } = useProducts();
    const [searchQuery, setSearchQuery] = React.useState('');
    const [selectedCategory, setSelectedCategory] = React.useState<ProductCategory | undefined>();
    const [selectedSubCategory, setSelectedSubCategory] = React.useState<string | undefined>();
    const [isAdding, setIsAdding] = React.useState<string | null>(null);
    const [isSheetOpen, setIsSheetOpen] = React.useState(false);
    const [editingProduct, setEditingProduct] = React.useState<Product | undefined>(undefined);
    const [isArchiving, setIsArchiving] = React.useState<string | null>(null);

    const { user } = useAuthSession();
    const barId = getWorkingBarId(user);
    const { toast } = useToast();

    const cloneFromLibraryLock = React.useRef(false);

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
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ product: { isActive: !currentIsActive }, expectedUpdatedAt: product.updatedAt }),
                });
                const json = await res.json();
                if (!res.ok) throw new Error(json?.error || 'Failed to update product');
                if (typeof window !== 'undefined' && barId) {
                    try { localStorage.removeItem(`barboss_products_cache_${barId}`); } catch {}
                }
                toast({ title: 'Статус продукта изменен.' });
                if (json?.product) upsertProduct(json.product as Product);
            } catch {
                toast({ variant: 'destructive', title: 'Ошибка', description: 'Не удалось обновить продукт.' });
            } finally {
                setIsArchiving(null);
            }
        })();
    };

    const handleAddToMyProducts = (product: Product) => {
        handleConfirmAddToMyProducts(product);
    };

    const handleConfirmAddToMyProducts = async (product: Product) => {
        if (!product || !barId || !user) return;
        if (cloneFromLibraryLock.current || isAdding) return;
        cloneFromLibraryLock.current = true;

        setIsAdding(product.id);

        try {
            const {
                id: _oldId,
                createdAt: _ca,
                updatedAt: _ua,
                defaultSupplierId: _supplier,
                ...rest
            } = product as any;
            const res = await workspaceFetch('/api/products', {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                },
                body: JSON.stringify({
                    product: {
                        ...rest,
                        defaultSupplierId: null,
                        isInLibrary: false,
                        isActive: product.isActive ?? true,
                    },
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json?.error || 'Failed to add product');
            
            if (typeof window !== 'undefined' && barId) {
                try {
                    localStorage.removeItem(`barboss_products_cache_${barId}`);
                } catch (e) {
                    // Игнорировать ошибки очистки кэша
                }
            }
            
            if (json?.product) upsertProduct(json.product as Product);

            toast({
                title: "Продукт добавлен",
                description: `Продукт "${buildProductDisplayName(product.name, product.bottleVolumeMl)}" добавлен в ваши продукты.`,
            });
        } catch (serverError) {
            toast({
                variant: 'destructive',
                title: 'Ошибка добавления',
                description: 'Не удалось добавить продукт. Попробуйте еще раз.',
            });
        } finally {
            setIsAdding(null);
            cloneFromLibraryLock.current = false;
        }
    };

    if (isLoading || !libraryProducts) {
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
                <div className="flex flex-wrap items-center gap-4">
                    <Link href="/dashboard/products">
                        <Button variant="ghost" size="sm" className="gap-2">
                            <ArrowLeft className="h-4 w-4" />
                            Назад к моим продуктам
                        </Button>
                    </Link>
                    <div className="flex items-center gap-2">
                        <HelpIcon 
                            description="Библиотека продуктов содержит продукты, которые пользователи добавили в общую библиотеку. Вы можете добавить любой продукт из библиотеки в свои продукты."
                        />
                        <span className="text-sm text-muted-foreground">Библиотека продуктов</span>
                    </div>
                </div>
            </div>

            <Link className="inline-block text-sm font-bold underline" href="/dashboard/products/archive">Справочник бутылок и сверка весов</Link>
            {user?.profile?.role === 'admin' && user?.barAccess !== 'viewer' && <ReviewQueue/>}
            <ProductsLibraryView
                products={libraryProducts.filter(p=>p.isActive || user?.profile?.role==='admin')}
                onAddToMyProducts={handleAddToMyProducts}
                onEdit={(p) => {
                    handleOpenSheet(p);
                }}
                onArchive={handleArchiveAction}
                isAdding={isAdding}
                isArchiving={isArchiving}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                selectedCategory={selectedCategory}
                onCategoryChange={setSelectedCategory}
                selectedSubCategory={selectedSubCategory}
                onSubCategoryChange={setSelectedSubCategory}
            />

            <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
                <SheetContent className="overflow-y-auto max-w-3xl">
                    <SheetHeader>
                        <SheetTitle>
                            {editingProduct
                                ? `Редактировать: ${buildProductDisplayName(editingProduct.name, editingProduct.bottleVolumeMl)}`
                                : 'Продукт'}
                        </SheetTitle>
                    </SheetHeader>
                    <ProductForm product={editingProduct} onFormSubmit={handleCloseSheet} />
                </SheetContent>
            </Sheet>
        </div>
    );
}

