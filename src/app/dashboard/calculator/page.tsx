'use client';

import { archiveCard } from '@/lib/catalog/archive';
import { mayBeEstimate } from '@/lib/catalog/suggestions';
import { workspaceFetch } from '@/lib/workspace-fetch';
import * as React from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Combobox, type GroupedComboboxOption } from '@/components/ui/combobox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Weight, Send, Loader2, Search, Package, Ruler, Calculator, CheckCircle2, Sparkles } from 'lucide-react';
import { Separator } from '@/components/ui/separator';
import { SectionHeader } from '@/components/ui/section-header';
import { HelpIcon } from '@/components/ui/help-icon';
import type { InventorySession, Product, ProductCategory, InventoryLine } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { useAuthSession, getWorkingBarId, canMutateWorkspace } from '@/contexts/auth-context';
import { useProducts } from '@/contexts/products-context';
import { translateCategory, productCategories, productSubCategories, translateSubCategory, dedupeProductsByName, buildProductDisplayName } from '@/lib/utils';
import { ProductSearch } from '@/components/products/product-search';
import { expandPremixToIngredients } from '@/lib/premix-utils';
import { Checkbox } from '@/components/ui/checkbox';
import { CameraDialog } from '@/components/scales/camera-weight';
import { useSearchParams } from 'next/navigation';
import { calculateVolumeMl, formatVolumeMlForDisplay } from '@/lib/calculator';
import { saveInventory } from '@/lib/sessions/save';
import { pickLatestInProgressSession } from '@/lib/sessions/pick-latest-active';

export default function UnifiedCalculatorPage() {
  const { toast } = useToast();
  const { user } = useAuthSession();
  const barId = getWorkingBarId(user);
  const allowMutate = canMutateWorkspace(user);

  // Использовать контекст продуктов вместо прямой загрузки
  const { products, isLoading: isLoadingProducts } = useProducts();

  const [selectedCategory, setSelectedCategory] = React.useState<ProductCategory | undefined>();
  const [selectedSubCategory, setSelectedSubCategory] = React.useState<string | undefined>();
  const [selectedProductId, setSelectedProductId] = React.useState<string | undefined>(undefined);
  const [searchTerm, setSearchTerm] = React.useState('');

  const [bottleVolume, setBottleVolume] = React.useState('');
  const [fullWeight, setFullWeight] = React.useState('');
  const [emptyWeight, setEmptyWeight] = React.useState('');
  const [currentWeight, setCurrentWeight] = React.useState('');

  
  const [calculatedVolume, setCalculatedVolume] = React.useState<number | null>(null);
  const [calculationMethod, setCalculationMethod] = React.useState<'weight' | null>(null);
  /** 0 — без шага округления; null — расчёт ещё не выполняли */
  const [volumeRoundingStepMl, setVolumeRoundingStepMl] = React.useState<number | null>(null);
  
  const [isSending, setIsSending] = React.useState(false);
  const [cameraOpen, setCameraOpen] = React.useState(false);
  const [pendingGrams, setPendingGrams] = React.useState<number>();
  const params = useSearchParams();

  // Consume the shortcut once so refresh and Back do not restart the camera.
  React.useEffect(() => {
    if (params.get('camera') !== '1') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('camera');
    window.history.replaceState(null, '', url);
    if (!isSending) setCameraOpen(true);
  }, [params, isSending]);
  
  // Состояние для разложения примиксов
  const [shouldExpandPremix, setShouldExpandPremix] = React.useState(false);
  const [sendMode, setSendMode] = React.useState<'set' | 'add'>('set');

  const filteredProducts = React.useMemo(() => {
    if (!products) return [];
    
    const uniqueProducts = dedupeProductsByName(products);

    return uniqueProducts.filter(p => {
      const categoryMatch = !selectedCategory || p.category === selectedCategory;
      const subCategoryMatch = !selectedSubCategory || p.subCategory === selectedSubCategory;
      if (p.isActive === false) return false;
      const searchMatch = !searchTerm || [p.name, buildProductDisplayName(p.name, p.bottleVolumeMl),
        p.barcode, p.externalCode, archiveCard(p.name)?.english]
        .some(value => value?.toLowerCase().includes(searchTerm.trim().toLowerCase()));
      return categoryMatch && subCategoryMatch && searchMatch;
    });
  }, [products, selectedCategory, selectedSubCategory, searchTerm]);

  const productOptions = React.useMemo<GroupedComboboxOption[]>(() => {
    if (filteredProducts.length === 0) return [];
    const groups: Record<string, { value: string; label: string }[]> = {};
    
    const names = filteredProducts.map(p => buildProductDisplayName(p.name, p.bottleVolumeMl));
    const unique = new Set<string>();
    const repeated = new Set<string>();
    for (const name of names) {
      if (unique.has(name)) repeated.add(name);
      unique.add(name);
    }
    filteredProducts.forEach((p, index) => {
      const category = translateCategory(p.category);
      if (!groups[category]) {
        groups[category] = [];
      }
      const label = repeated.has(names[index]) ? [
        names[index], p.barId ? 'Мой бар' : 'Библиотека',
        p.emptyBottleWeightG && 'тара ' + p.emptyBottleWeightG + ' г', p.barcode || p.externalCode,
      ].filter(Boolean).join(' · ') : names[index];
      groups[category].push({ value: p.id, label });
    });

    return Object.entries(groups)
      .map(([label, options]) => ({ label, options }))
      .sort((a,b) => a.label.localeCompare(b.label));

  }, [filteredProducts]);

  const handleProductSelect = (productId: string) => {
    const product = products?.find(p => p.id === productId);
    setSelectedProductId(productId);
    setCalculatedVolume(null);
    setCalculationMethod(null);
    setVolumeRoundingStepMl(null);
    // Сбрасываем состояние разложения при выборе нового продукта
    setShouldExpandPremix(false);
    setSendMode('set');
    setCurrentWeight('');
    if (product) {
        setBottleVolume(product.bottleVolumeMl?.toString() ?? '');
        setFullWeight(product.fullBottleWeightG?.toString() ?? '');
        setEmptyWeight(product.emptyBottleWeightG?.toString() ?? '');
        if (pendingGrams !== undefined) {
          const result = calculateVolumeMl({
            bottleVolumeMl: product.bottleVolumeMl ?? 0,
            fullBottleWeightG: product.fullBottleWeightG,
            emptyBottleWeightG: product.emptyBottleWeightG,
            currentWeightG: pendingGrams,
          });
          if (!result.ok || result.warnings.length) {
            toast({ variant: 'destructive', title: 'Проверьте бутылку',
              description: (result.ok ? result.warnings : result.errors).join(' ') });
            setSelectedProductId(undefined);
            resetInputs();
            return;
          }
          setCurrentWeight(String(pendingGrams));
          setPendingGrams(undefined);
          showResult(result);
        }
    }
  };
  
  const selectedProduct = React.useMemo(() => {
    return products?.find(p => p.id === selectedProductId);
  }, [products, selectedProductId]);
  
  // Согласовано с products-context: примикс по флагу или по категории
  const isPremix =
    selectedProduct?.isPremix === true || selectedProduct?.category === 'Premix';
  
  const handleCategoryChange = (category: ProductCategory | undefined) => {
    setSelectedCategory(category);
    setSelectedSubCategory(undefined);
    setSelectedProductId(undefined);
    resetInputs();
  };

  const handleSubCategoryChange = (subCategory: string | undefined) => {
    setSelectedSubCategory(subCategory);
    setSelectedProductId(undefined);
    resetInputs();
  }

  const resetInputs = () => {
    setBottleVolume('');
    setFullWeight('');
    setEmptyWeight('');
    setCurrentWeight('');
    setCalculatedVolume(null);
    setCalculationMethod(null);
    setVolumeRoundingStepMl(null);
    setShouldExpandPremix(false);
    setSendMode('set');
  };


  const calculateForWeight = (weight: string) => {
    const bv = parseFloat(bottleVolume.replace(',', '.'));
    const fw = parseFloat(fullWeight.replace(',', '.'));
    const ew = parseFloat(emptyWeight.replace(',', '.'));
    const cw = parseFloat(weight.replace(',', '.'));

    return calculateVolumeMl({
      bottleVolumeMl: bv,
      fullBottleWeightG: Number.isFinite(fw) ? fw : undefined,
      emptyBottleWeightG: Number.isFinite(ew) ? ew : undefined,
      currentWeightG: Number.isFinite(cw) ? cw : undefined,
    });
  };

  const showResult = (result: Extract<ReturnType<typeof calculateVolumeMl>, { ok: true }>) => {
    setCalculatedVolume(result.volumeMl);
    setCalculationMethod(result.method);
    setVolumeRoundingStepMl(result.roundingStepMl);
  };

  const handleCalculate = (weight = currentWeight) => {
    setCalculatedVolume(null);
    setCalculationMethod(null);
    setVolumeRoundingStepMl(null);

    const result = calculateForWeight(weight);
    if (!result.ok) {
      toast({
        variant: "destructive",
        title: "Ошибка расчета",
        description: result.errors.join(' '),
      });
      return;
    }

    showResult(result);
    if (result.warnings.length > 0) {
      toast({
        title: "Проверка данных",
        description: result.warnings.join(' '),
      });
    }
  };

  const handleSendToInventory = async (volume: number | null) => {
    if (volume === null || !selectedProductId || !barId || !user || !selectedProduct) {
      toast({
        variant: "destructive",
        title: "Ошибка",
        description: "Сначала рассчитайте объем и выберите продукт.",
      });
      return;
    }

    setIsSending(true);
    
    try {
        const sessionsRes = await workspaceFetch('/api/sessions', {
          cache: 'no-store',
        });
        const sessionsJson = await sessionsRes.json();
        if (!sessionsRes.ok || sessionsJson?.ok === false) throw new Error(sessionsJson?.error || 'Failed');
        const sessions = (sessionsJson.sessions ?? []) as InventorySession[];
        const activeSession = pickLatestInProgressSession(sessions);

        if (!activeSession) {
            toast({
                variant: "destructive",
                title: "Нет активной инвентаризации",
                description: "Пожалуйста, начните новую инвентаризацию на главной панели.",
            });
            setIsSending(false);
            return;
        }
        
        const ingredients = isPremix && shouldExpandPremix && selectedProduct.premixIngredients?.length
          ? expandPremixToIngredients(selectedProduct, volume)
          : [{ productId: selectedProduct.id, volumeMl: volume }];
        const response = await workspaceFetch('/api/sessions/' + activeSession.id, { cache: 'no-store' });
        const detail = await response.json();
        if (!response.ok || !detail.ok) throw new Error('Не удалось получить остатки');
        const lines: InventoryLine[] = detail.lines;
        const amounts = new Map<string, number>();
        for (const ing of ingredients) amounts.set(ing.productId, (amounts.get(ing.productId) ?? 0) + ing.volumeMl);
        const upsertLines = [];
        const addProductLines = [];
        for (const [productId, ml] of amounts) {
          const existing = lines.find(l => l.productId === productId);
          if (!existing) addProductLines.push({ productId, endStock: ml });
          else {
            if (existing.stockMode !== 'volume_ml') throw new Error('Для этой позиции не используется объём в мл.');
            const endStock = ml + (sendMode === 'add' ? existing.endStock : 0);
            upsertLines.push({ ...existing, counted: true, endStock });
          }
        }
        await saveInventory(activeSession.id, { upsertLines, addProductLines });
        setCurrentWeight('');
        setCalculatedVolume(null);
        toast({ title: 'Остатки сохранены', description: activeSession.name });
    } catch (serverError: unknown) {
        const errorMessage = serverError instanceof Error ? serverError.message : 'Не удалось отправить данные в инвентаризацию';
        toast({
            variant: "destructive",
            title: "Ошибка",
            description: errorMessage,
        });
    } finally {
        setIsSending(false);
    }
  };

  const target = React.useRef<HTMLDivElement>(null);
  const pending = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (cameraOpen) return;
    const element = pendingGrams !== undefined ? pending.current : calculatedVolume !== null ? target.current : null;
    if (!element) return;
    const frame = requestAnimationFrame(() => element.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [calculatedVolume, pendingGrams, cameraOpen]);

  return (
    <div className="w-full space-y-6">
      <SectionHeader
        title="Универсальный калькулятор"
        description="Рассчитайте остатки в бутылке и отправьте данные в текущую инвентаризацию."
      />
      
      <div className="mb-4 flex items-center gap-2">
        <HelpIcon 
          description="Выберите продукт и проверьте вес полной и пустой бутылки. Нажмите «Считать камерой» и наведите рамку на дисплей весов. Сверьте число и единицу. Можно сначала снять показание, затем выбрать бутылку. Вес также можно ввести вручную."
        />
        <span className="text-sm text-muted-foreground">Подсказка работы раздела</span>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Левая колонка: Выбор продукта и параметры */}
        <div className="lg:col-span-2 space-y-6">
          {/* Секция выбора продукта */}
          <Card className="animate-fade-in">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Package className="h-5 w-5 text-primary" />
                <CardTitle>Выбор продукта</CardTitle>
              </div>
              <CardDescription>Выберите продукт для автозаполнения параметров бутылки</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <CameraDialog showTrigger open={cameraOpen} onOpenChange={setCameraOpen}
                disabled={isSending} subject={selectedProduct?.name ?? 'Калькулятор · после замера выберите бутылку'}>
                {(grams, close) => {
                  const preview = selectedProduct ? calculateForWeight(String(grams)) : null;
                  const problem = preview && (preview.ok ? preview.warnings : preview.errors).join(' ');
                  return <>
                    {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> :
                      preview?.ok && <p className="text-sm font-semibold">Остаток · {formatVolumeMlForDisplay(preview.volumeMl)} мл</p>}
                    <Button type="button" className="h-11" disabled={isSending || !!problem}
                      onClick={() => {
                        if (!preview) setPendingGrams(grams);
                        else if (preview.ok && !problem) {
                          setCurrentWeight(String(grams));
                          showResult(preview);
                        }
                        close();
                      }}>Взять {grams} г</Button>
                  </>;
                }}
              </CameraDialog>
              {pendingGrams !== undefined && (
                <div ref={pending} className="scroll-my-24 flex items-center justify-between gap-2 rounded-xl border border-primary bg-primary/10 p-3">
                  <div role="status">
                    <p className="text-xl font-bold">{pendingGrams} г</p>
                    <p className="text-sm">Выберите бутылку для расчёта</p>
                  </div>
                  <Button variant="outline" type="button" onClick={() => setPendingGrams(undefined)}>Сбросить</Button>
                </div>
              )}
              <ProductSearch
                value={searchTerm}
                onChange={setSearchTerm}
                onCategoryChange={handleCategoryChange}
                onSubCategoryChange={handleSubCategoryChange}
                selectedCategory={selectedCategory}
                selectedSubCategory={selectedSubCategory}
                showFilters={true}
                placeholder="Поиск продуктов..."
                resultsCount={filteredProducts.length}
                isLoading={isLoadingProducts}
              />
              <Combobox 
                options={productOptions}
                value={selectedProductId}
                onSelect={handleProductSelect}
                placeholder="Выберите продукт"
                searchPlaceholder='Поиск продукта...'
                notFoundText={isLoadingProducts ? 'Загружаем продукты…' : 'Продукт не найден.'}
              />
            </CardContent>
          </Card>

          {/* Секция параметров бутылки */}
          <Card className="animate-fade-in">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Ruler className="h-5 w-5 text-primary" />
                <CardTitle>Параметры бутылки</CardTitle>
              </div>
              <CardDescription>Введите замеры для расчета объема жидкости</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {selectedProduct && !isPremix && (
                archiveCard(selectedProduct.name)?.warning ?
                  <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950">Сверьте версию бутылки. {archiveCard(selectedProduct.name)?.warning}</p> :
                mayBeEstimate(selectedProduct) ?
                  <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950">В карточке может быть расчётный вес. Для точного остатка сверьте массу полной бутылки на весах.</p> : null
              )}
              {/* Расчет по весу */}
              <div className="space-y-4 p-4 rounded-lg border border-border bg-card/50">
                <div className="flex items-center gap-2">
                  <Weight className="h-4 w-4 text-muted-foreground" />
                  <h3 className="text-base font-semibold">Расчет по весу</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="fullWeight" className="flex items-center gap-2">
                      <Weight className="h-3 w-3" />
                      Вес полной (г)
                    </Label>
                    <Input 
                      id="fullWeight" 
                      type="number" 
                      value={fullWeight} 
                      onChange={e => { setFullWeight(e.target.value); setCalculatedVolume(null); }}
                      placeholder="1150" 
                      disabled={!selectedProductId}
                      className="transition-all duration-200"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="emptyWeight" className="flex items-center gap-2">
                      <Weight className="h-3 w-3" />
                      Вес пустой (г)
                    </Label>
                    <Input 
                      id="emptyWeight" 
                      type="number" 
                      value={emptyWeight} 
                      onChange={e => { setEmptyWeight(e.target.value); setCalculatedVolume(null); }}
                      placeholder="450" 
                      disabled={!selectedProductId}
                      className="transition-all duration-200"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="currentWeight" className="flex items-center gap-2">
                    <Weight className="h-3 w-3" />
                    Текущий вес (г)
                  </Label>
                  <Input 
                    id="currentWeight" 
                    type="number" 
                    value={currentWeight} 
                    onChange={e => { setCurrentWeight(e.target.value); setCalculatedVolume(null); }}
                    placeholder="Замер с весов" 
                    disabled={!selectedProductId}
                    className="transition-all duration-200"
                  />
                </div>
              </div>

              <Separator />
              
              <div className="space-y-2">
                <Label htmlFor="bottleVolume" className="flex items-center gap-2">
                  <Package className="h-3 w-3" />
                  Номинальный объем (мл)
                </Label>
                <Input 
                  id="bottleVolume" 
                  type="number" 
                  value={bottleVolume} 
                  onChange={(e) => { setBottleVolume(e.target.value); setCalculatedVolume(null); }}
                  placeholder="700" 
                  disabled={!selectedProductId}
                  className="transition-all duration-200"
                />
              </div>

              <Button 
                onClick={() => handleCalculate()}
                className="w-full h-12 text-lg font-semibold" 
                disabled={!selectedProductId || isSending}
              >
                <Calculator className="mr-2 h-5 w-5" />
                Рассчитать
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Правая колонка: Результаты */}
        <div className="lg:col-span-1">
          {calculatedVolume !== null ? (
            <Card ref={target} className='scroll-my-24 bg-gradient-to-br from-primary/10 via-primary/5 to-background border-primary/20 animate-scale-up sticky top-6'>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-success" />
                  <CardTitle>Результат расчета</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="text-center p-6 rounded-lg bg-background/80 backdrop-blur-sm border border-primary/20">
                  <p className="text-sm text-muted-foreground flex items-center justify-center gap-2 mb-2">
                    <Weight className='h-4 w-4'/> 
                    Рассчитанный объем:
                  </p>
                  {calculationMethod && (
                    <p className="text-xs text-muted-foreground mb-2">
                      Метод: по весу (без линейки)
                      {volumeRoundingStepMl !== null && volumeRoundingStepMl > 0
                        ? ` · Шаг округления: ${volumeRoundingStepMl} мл`
                        : ' · Округление не применяется'}
                    </p>
                  )}
                  <div className="flex flex-wrap items-baseline justify-center gap-x-2 gap-y-1 mb-2 min-w-0 px-1">
                    <p
                      className="text-4xl sm:text-5xl font-bold gradient-text max-w-full text-center break-words tabular-nums"
                      title={Number.isFinite(calculatedVolume) ? String(calculatedVolume) : undefined}
                    >
                      {formatVolumeMlForDisplay(calculatedVolume)}
                    </p>
                    <span className="text-2xl font-semibold text-muted-foreground shrink-0">мл</span>
                  </div>
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto text-pretty px-2">
                    Значение пропорционально разнице масс: сейчас и при полном разливе по карточке. Если расходится с мерником —
                    проверьте фактический вес полной и пустой бутылки в профиле.
                  </p>
                  
                  <div className="space-y-2 mt-2 mb-4">
                    <Label className="text-sm">Отправка в инвентаризацию</Label>
                    <Select value={sendMode} onValueChange={(v) => setSendMode(v === 'add' ? 'add' : 'set')}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="set">Установить остаток (по умолчанию)</SelectItem>
                        <SelectItem value="add">Прибавить к остатку</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      “Установить” перезапишет остаток для продукта. “Прибавить” полезно, если вы намеренно суммируете несколько емкостей.
                    </p>
                  </div>

                  {/* Чекбокс для разложения примиксов */}
                  {isPremix && (
                    <>
                      <div className="flex items-center justify-center space-x-2 mt-4 mb-2">
                        <Checkbox
                          id="expandPremix"
                          checked={shouldExpandPremix}
                          onCheckedChange={(checked) => setShouldExpandPremix(checked === true)}
                        />
                        <Label htmlFor="expandPremix" className="text-sm font-normal cursor-pointer">
                          Разложить на ингредиенты
                        </Label>
                      </div>
                      <p className="text-xs text-muted-foreground mb-4">
                        {shouldExpandPremix 
                          ? 'Премикс будет разложен на ингредиенты'
                          : 'Премикс будет отправлен как единое целое'}
                      </p>
                    </>
                  )}
                  
                  <Button 
                    onClick={() => handleSendToInventory(calculatedVolume)} 
                    className="w-full mt-2 font-semibold" 
                    disabled={calculatedVolume === null || isSending || !barId || !allowMutate}
                    size="lg"
                  >
                    {isSending ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Отправка...
                      </>
                    ) : (
                      <>
                        <Send className="mr-2 h-4 w-4" />
                        Отправить в инвентаризацию
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <div className="rounded-full bg-muted p-4 mb-4">
                  <Calculator className="h-8 w-8 text-muted-foreground" />
                </div>
                <h3 className="text-lg font-semibold mb-2">Результаты расчета</h3>
                <p className="text-sm text-muted-foreground">
                  Введите параметры и нажмите "Рассчитать" для получения результата
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
