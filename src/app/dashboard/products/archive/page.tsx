'use client';

import {useMemo, useState} from 'react';
import Link from 'next/link';
import { ArrowLeft, Search, Check, ListFilter } from 'lucide-react';
import { archive, archiveWeight, type ArchiveCard } from '@/lib/catalog/archive';
import { matchesBottle, suggest } from '@/lib/catalog/suggestions';
import { normalizeForMatch } from '@/lib/inventory-import/normalize';
import { workspaceFetch } from '@/lib/workspace-fetch';
import { useAuthSession } from '@/contexts/auth-context';
import { useProducts } from '@/contexts/products-context';
import { useToast } from '@/hooks/use-toast';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import type { Product } from '@/lib/types';

type Preview = {card:ArchiveCard; target?:Product};
const filters = ['Все', 'Дополнить', 'Сверить версию', 'Есть расчёт'] as const;

export default function ArchivePage() {
  const {user} = useAuthSession();
  const {personalProducts,libraryProducts,upsertProduct,isLoading,error} = useProducts();
  const {toast} = useToast();
  const [library,setLibrary] = useState(false);
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState<string>('Все');
  const [preview,setPreview] = useState<Preview>();
  const [saving,setSaving] = useState(false);
  const canWrite = library ? user?.profile?.role === 'admin' && user?.barAccess !== 'viewer' : user?.barAccess === 'owner';
  const products = library ? libraryProducts : personalProducts;
  const rows = useMemo(() => archive.map(card => {
    const matches = products.filter(p => matchesBottle(p,card) &&
      (!p.bottleVolumeMl || !card.ml || card.ml === p.bottleVolumeMl));
    const target = matches.length === 1 ? matches[0] : undefined;
    const conflict = !!card.warning || matches.length > 1 || !!(target?.emptyBottleWeightG && card.tare &&
      target.emptyBottleWeightG !== card.tare);
    const fields = !conflict && suggest(card,target);
    return {card,target,conflict,fields};
  }),[products]);
  const visible = rows.filter(({card,target,conflict,fields}) =>
    normalizeForMatch([card.name,card.english,card.group,card.ml].join(' ')).includes(normalizeForMatch(query)) &&
    (filter==='Все' || (filter==='Дополнить' && fields && target) ||
      (filter==='Сверить версию' && conflict) || (filter==='Есть расчёт' && archiveWeight(card))));
  const patch = preview && suggest(preview.card,preview.target);

  async function apply() {
    if (!preview || !patch || saving) return;
    setSaving(true);
    try {
      const {card,target} = preview;
      const response = await workspaceFetch('/api/products/archive',{method:'POST',headers:{'Content-Type':'application/json'},
        body: JSON.stringify({library,row:card.row,target:target && {id:target.id,updatedAt:target.updatedAt}})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      upsertProduct(result.product);
      setPreview(undefined);
      toast({title:target ? 'Заполнены пустые поля' : 'Карточка добавлена',description:card.name});
    } catch (e) {
      toast({title:'Не удалось сохранить',description:e instanceof Error ? e.message : 'Повторите попытку',variant:'destructive'});
    } finally {setSaving(false);}
  }
  return <section className="mx-auto w-full max-w-6xl space-y-5">
    <Link href="/dashboard/products" className="inline-flex items-center gap-2 text-sm"><ArrowLeft size={16}/>Мои продукты</Link>
    <div className="space-y-3 rounded-2xl bg-zinc-950 p-6 text-white">
      <p className="text-xs font-bold uppercase tracking-widest text-primary">BarBoss · {archive.length} позиций</p>
      <h1 className="text-2xl font-bold">Справочник бутылок</h1>
      <p className="max-w-2xl text-sm text-zinc-300">Архив Excel. Сверьте упаковку и вес пустой бутылки с крышкой. Масса полной рассчитана по плотности, если она указана в файле.</p>
      {user?.profile?.role === 'admin' && <select aria-label="Где сохранить" className="rounded-lg bg-zinc-800 p-2 text-sm" value={library?'global':'local'}
        onChange={e=>setLibrary(e.target.value==='global')}>
        <option value="local">Мои продукты</option><option value="global">Общая библиотека</option>
      </select>}
    </div>
    <div className="relative"><Search className="absolute left-3 top-3 size-5 text-muted-foreground"/>
      <Input aria-label="Поиск по справочнику" className="h-11 pl-10" placeholder="Например, Джемесон или Jameson" value={query} onChange={e=>setQuery(e.target.value)}/>
    </div>
    <div className="flex flex-wrap items-center gap-2"><ListFilter className="size-4"/>
      {filters.map(f=><Button key={f} size="sm" variant={filter===f?'default':'outline'} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</Button>)}
      <span className="ml-auto text-sm text-muted-foreground">Найдено {visible.length}</span>
    </div>
    {error && <p role="alert">Каталог недоступен. Обновите страницу для сверки.</p>}
    {!canWrite && <p className="text-sm">Сохранять данные справочника в этот каталог может владелец.</p>}
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {visible.map(({card,target,conflict,fields})=><article key={card.row} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
        <p className="text-xs text-muted-foreground">{card.group} · № {card.row}</p>
        <div><h2 className="font-bold">{card.name}</h2><p className="text-sm text-muted-foreground">{card.english}</p></div>
        <div className="grid grid-cols-3 rounded-lg bg-muted p-3 text-xs">
          <div>Объём<b className="block text-base">{card.ml ? card.ml+' мл':'—'}</b></div>
          <div>Тара<b className="block text-base">{card.tare ? card.tare+' г':'—'}</b></div>
          <div>Плотность<b className="block text-base">{card.density?.toLocaleString('ru-RU') ?? '—'}</b></div>
        </div>
        {conflict ? <p className="mt-auto rounded-lg bg-amber-100 p-3 text-sm text-amber-950">{card.warning || 'Разные варианты тары. Сверьте карточки вручную.'}</p> :
          fields && canWrite ? <Button variant={target?'default':'outline'} disabled={isLoading || !!error} className="mt-auto"
            onClick={()=>setPreview({card,target})}>{target?'Дополнить карточку':'Посмотреть перед добавлением'}</Button> :
          <p className="mt-auto text-sm text-muted-foreground">{!card.ml?'Уточните объём':target?'В каталоге · нет безопасных дополнений':'Справочные данные'}</p>}
      </article>)}
    </div>
    <Dialog open={!!preview} onOpenChange={open=>{if(!open && !saving)setPreview(undefined)}}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-xl">
        <DialogHeader><DialogTitle>{preview?.card.name}</DialogTitle>
          <DialogDescription>{library?'Общая библиотека':'Мои продукты'} · {preview?.target?'Только пустые поля':'Новая карточка'}</DialogDescription>
        </DialogHeader>
        {patch && <div className="space-y-2 rounded-xl bg-muted p-4 text-sm">
          {patch.bottleVolumeMl && <p>Объём <b>{patch.bottleVolumeMl} мл</b></p>}
          {patch.emptyBottleWeightG && <p>Тара из архива <b>{patch.emptyBottleWeightG} г</b></p>}
          {patch.fullBottleWeightG && <p>Полная бутылка по расчёту <b>≈ {patch.fullBottleWeightG} г</b></p>}
        </div>}
        <p className="text-sm">Проверьте версию бутылки. Расчётную массу желательно заменить контрольным замером.</p>
        <Button onClick={apply} disabled={saving}><Check/> {saving?'Сохранение…':'Подтвердить и сохранить'}</Button>
      </DialogContent>
    </Dialog>
  </section>;
}
