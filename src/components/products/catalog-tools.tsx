'use client';
import { useState, useEffect } from 'react';
import { workspaceFetch } from '@/lib/workspace-fetch';
import { useProducts } from '@/contexts/products-context';
import { useScale } from '@/contexts/scale-context';
import { Button } from '@/components/ui/button';
import { CameraWeight } from '@/components/scales/camera-weight';
import { ScaleButton } from '@/components/scales/scale-controls';
import { useToast } from '@/hooks/use-toast';
import type { Product } from '@/lib/types';
import { translateCategory } from '@/lib/utils';

function summary(p: Product) {
  return [p.bottleVolumeMl ? p.bottleVolumeMl+' мл' : 'Объём неизвестен',
    'тара '+(p.emptyBottleWeightG ?? '—')+' г','полная '+(p.fullBottleWeightG ?? '—')+' г'].join(' · ');
}

type Change = {createdAt:string;payload:{before?:Product;after:Product;source:string}};
export function BottleHistory({id}:{id:string}) {
  const [history,setHistory] = useState<Change[]>([]);
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    let active = true;
    workspaceFetch('/api/products/'+id).then(async response=>{
      if(!response.ok) throw new Error();
      const result = await response.json();
      if(active)setHistory(result.events);
    }).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[id]);
  return <details className="text-sm">
    <summary className="cursor-pointer font-semibold">История карточки · {history.length}</summary>
    {failed ? 'Не удалось загрузить историю' : !history.length && 'Изменений пока нет'}
    <div className="max-h-60 overflow-auto">{history.map(({createdAt,payload:p},index)=>
      <div key={index} className="mt-2 space-y-1 rounded-lg bg-muted p-3">
        <p>{new Date(createdAt).toLocaleString('ru-RU')} · {p.source}</p>
        {p.before && <p className="text-muted-foreground">Было · {p.before.name} · {summary(p.before)}</p>}
        <p>Стало · {p.after.name} · {summary(p.after)}</p>
      </div>)}</div>
  </details>;
}
export function ProfileScales({apply}:{apply:(key:'emptyBottleWeightG'|'fullBottleWeightG',g:number)=>void}) {
  const {mode,ready,take,used} = useScale();
  const weigh = async (field:'emptyBottleWeightG'|'fullBottleWeightG') => {
    if (ready && await take(ready)) apply(field,ready.grams);
  };
  return <div className="space-y-2">
    <CameraWeight wide subject="Карточка товара · выберите, какую бутылку взвесили">
      {(grams,close)=><>
        <Button type="button" className="h-11" onClick={()=>{apply('emptyBottleWeightG',grams);close();}}>Пустая бутылка · {grams} г</Button>
        <Button type="button" className="h-11" variant="outline" onClick={()=>{apply('fullBottleWeightG',grams);close();}}>Полная бутылка · {grams} г</Button>
        <p className="text-xs text-muted-foreground">Проверьте выбранное поле перед сохранением карточки.</p>
      </>}
    </CameraWeight>
    <div className="flex flex-wrap gap-2"><ScaleButton compact={mode==='off'}/>
      {mode!=='off' && <>
        <Button type="button" disabled={!ready} onClick={()=>weigh('emptyBottleWeightG')}>Взять тару</Button>
        <Button type="button" disabled={!ready} onClick={()=>weigh('fullBottleWeightG')}>Взять полную</Button></>}
    </div>
    <p className="text-xs text-muted-foreground">{used?'Снимите груз и дождитесь нуля. ':'Взвешивайте с одинаковой крышкой, без гейзера. '}Изменения вступят в силу после сохранения.</p>
  </div>;
}
type Proposal = {id:string;payload:Product};
export function ReviewQueue() {
  const {upsertProduct} = useProducts();
  const {toast} = useToast();
  const [items,setItems] = useState<Proposal[]>([]);
  const [failed,setFailed] = useState(false);
  const [busy,setBusy] = useState(false);
  useEffect(()=>{
    workspaceFetch('/api/products/review').then(async response=>{
      if(!response.ok) throw new Error();
      setItems((await response.json()).pending);
    }).catch(()=>setFailed(true));
  },[]);
  async function decide(id:string,approve:boolean) {
    setBusy(true);
    try {
      const response=await workspaceFetch('/api/products/review',{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({id,approve})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error);
      if(result.product) upsertProduct(result.product);
      setItems(old=>old.filter(row=>row.id!==id));
      toast({title:approve?'Копия опубликована':'Предложение отклонено'});
    } catch(e) {toast({title:e instanceof Error ? e.message:'Ошибка сохранения',variant:'destructive'});}
    finally {setBusy(false);}
  }
  return <details className="rounded-xl border p-4">
    <summary className="cursor-pointer font-bold">Предложения на проверку · {items.length}</summary>
    {failed?'Не удалось загрузить предложения':!items.length && 'Новых предложений нет'}
    {items.map(({id,payload:p})=><div key={id} className="mt-3 space-y-2 border-t pt-3 text-sm">
      <b>{p.name} · {translateCategory(p.category)}</b>
      <p>{summary(p)} {p.barcode && ' · '+p.barcode}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={()=>decide(id,true)}>Опубликовать копию</Button>
        <Button disabled={busy} variant="outline" onClick={()=>decide(id,false)}>Отклонить</Button>
      </div>
    </div>)}
  </details>;
}
