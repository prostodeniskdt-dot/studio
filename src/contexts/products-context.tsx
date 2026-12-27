'use client';

import { workspaceFetch } from '@/lib/workspace-fetch';
import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useAuthSession, getWorkingBarId } from '@/contexts/auth-context';
import type { Product } from '@/lib/types';

/** Опции `refresh()` — по умолчанию «мягкая» перезагрузка: списки не очищаются, UI не блокируется. */
export type ProductsRefreshOptions = {
  /**
   * Сбросить списки в памяти (как раньше) и показать полную загрузку до ответа API.
   * Нужно редко; для добавления/редактирования одного элемента не используйте.
   */
  resetLists?: boolean;
};

interface ProductsContextValue {
  products: Product[]; // Объединенный список (персональные + библиотека) для обратной совместимости
  globalProducts: Product[]; // Только продукты без примиксов (персональные + библиотека)
  premixes: Product[]; // Только примиксы (персональные + библиотека)
  personalProducts: Product[]; // Только персональные продукты пользователя (без примиксов)
  personalPremixes: Product[]; // Только персональные примиксы пользователя
  libraryProducts: Product[]; // Только продукты из библиотеки (без примиксов)
  libraryPremixes: Product[]; // Только примиксы из библиотеки
  isLoading: boolean;
  error: Error | null;
  /** Фоновая синхронизация с сервером; см. ProductsRefreshOptions. */
  refresh: (options?: ProductsRefreshOptions) => void;
  /** Сразу обновить кэш в памяти после POST/PATCH (без повторной загрузки всего каталога). */
  upsertProduct: (product: Product) => void;
  /** Убрать продукт из локальных списков (после DELETE). */
  removeProductById: (productId: string) => void;
}

const ProductsContext = createContext<ProductsContextValue | undefined>(undefined);

const isRecipe = (p: Product) => p.isPremix || p.category === 'Premix';

export function ProductsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuthSession();
  const barId = getWorkingBarId(user);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [version, reload] = React.useReducer(n => n + 1, 0);
  const refresh = useCallback((options?: ProductsRefreshOptions) => {
    if (options?.resetLists) setProducts(null);
    reload();
  }, []);
  const upsertProduct = useCallback((product: Product) => {
    setProducts(old => [product, ...(old ?? []).filter(p => p.id !== product.id)]);
  }, []);
  const removeProductById = useCallback((id: string) => {
    setProducts(old => old?.filter(p => p.id !== id) ?? null);
  }, []);

  useEffect(() => {
    if (!barId) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await workspaceFetch('/api/products', { cache:'no-store', signal:controller.signal });
        if (!response.ok) throw new Error('Нет доступа к каталогу');
        const result = await response.json();
        if (controller.signal.aborted) return;
        setError(null);
        setProducts([...result.personalProducts, ...result.libraryProducts]);
      } catch (e) {
        if (controller.signal.aborted) return;
        setError(e instanceof Error ? e : new Error('Не удалось загрузить каталог'));
        setProducts(prev => e instanceof TypeError && prev ? prev : []);
      }
    }
    void load();
    return () => controller.abort();
  }, [barId, version]);

  const value = React.useMemo<ProductsContextValue>(() => {
    const all = (products ?? []).filter(p => barId && (p.barId === barId || (!p.barId && p.isInLibrary)));
    const personal = all.filter(p => p.barId === barId);
    const library = all.filter(p => !p.barId && p.isInLibrary);
    return {
      products: all, globalProducts: all.filter(p => !isRecipe(p)), premixes: all.filter(isRecipe),
      personalProducts: personal.filter(p => !isRecipe(p)), personalPremixes: personal.filter(isRecipe),
      libraryProducts: library.filter(p => !isRecipe(p)), libraryPremixes: library.filter(isRecipe),
      isLoading: products === null, error, refresh, upsertProduct, removeProductById,
    };
  }, [products,barId,error,refresh,upsertProduct,removeProductById]);
  return <ProductsContext.Provider value={value}>{children}</ProductsContext.Provider>;
}

export function useProducts() {
  const context = useContext(ProductsContext);
  if (context === undefined) {
    throw new Error('useProducts must be used within ProductsProvider');
  }
  return context;
}

