'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowDownToLine, CircleCheck, Loader2, LockKeyhole, Search } from 'lucide-react';
import { useAuthSession } from '@/contexts/auth-context';
import { useProducts } from '@/contexts/products-context';
import { iikoHost, type Item } from '@/lib/iiko/catalog';
import { normalizeForMatch } from '@/lib/inventory-import/normalize';
import { translateCategory } from '@/lib/utils';
import { workspaceFetch } from '@/lib/workspace-fetch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Row = Item & {existing:boolean};
type Preview = {preview:string; rows:Row[]; closed:boolean; groupsAvailable:boolean};
const limit = 3000;

async function call<T>(body:object): Promise<T> {
  const res = await workspaceFetch('/api/integrations/iiko', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), cache:'no-store',
  });
  const result = await res.json().catch(() => null);
  if (!res.ok || !result) throw new Error(result?.error || 'Нет ответа BarBoss. Обновите страницу.');
  return result;
}

export default function IikoPage() {
  const {user} = useAuthSession();
  const {refresh} = useProducts();
  const [server,setServer] = useState('');
  const [login,setLogin] = useState('');
  const [data,setData] = useState<Preview>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [query,setQuery] = useState('');
  const [alcohol,setAlcohol] = useState(false);
  const [show,setShow] = useState(60);
  const [selected,setSelected] = useState(new Set<string>());
  const [receipt,setReceipt] = useState<{added:number; skipped:number}>();
  const filtered = useMemo(() => {
    const term = normalizeForMatch(query);
    return data?.rows.filter(row => (!alcohol || row.alcohol) &&
      (!term || normalizeForMatch([row.group,row.name,row.num].join(' ')).includes(term))) ?? [];
  }, [data,alcohol,query]);
  const available = filtered.filter(row => !row.existing);
  const host = iikoHost(server);
  const bar = user?.bars?.find(b => b.barId === user.workingBarId);
  const back = <Link href="/dashboard/products" className="inline-flex items-center gap-2 text-sm"><ArrowLeft size={16}/>Мои продукты</Link>;

  if (user?.barAccess !== 'owner') return <div>{back}<p>Подключение доступно владельцу выбранного бара.</p></div>;

  async function check(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (!host) return setError('Скопируйте адрес сервера вида bar.iiko.it из окна входа iikoOffice.');
    if (!window.crypto.subtle) return setError('Для проверки откройте BarBoss по HTTPS.');
    const input = e.currentTarget.elements.namedItem('password') as HTMLInputElement;
    const bytes = new TextEncoder().encode(input.value);
    input.value = '';
    setBusy(true);
    try {
      // iikoServer requires this legacy digest. Treat it as a credential.
      const hash = await crypto.subtle.digest('SHA-1',bytes);
      const pass = Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('');
      const preview = await call<Preview>({action:'preview', server:host, login, pass});
      setData(preview);
      setAlcohol(preview.rows.some(row=>row.alcohol));
      setSelected(new Set());
      setQuery('');
      setShow(60);
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : 'Проверьте соединение и повторите попытку.');
    } finally { bytes.fill(0); setBusy(false); }
  }

  async function apply() {
    if (!data || busy || !selected.size) return;
    setBusy(true);
    setError('');
    try {
      const result = await call<{added:number;skipped:number}>({action:'import',preview:data.preview,ids:[...selected]});
      setReceipt(result);
      setData(undefined);
      refresh();
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : 'Связь прервалась. Проверьте раздел «Продукты».');
    } finally { setBusy(false); }
  }
  return <section className="mx-auto max-w-2xl space-y-4 pb-8">
    {back}
    <div className="space-y-2 rounded-2xl bg-zinc-950 p-5 text-white">
      <p className="flex items-center gap-2 text-sm font-bold text-amber-400"><ArrowDownToLine size={17}/> {bar?.name}</p>
      <h1 className="text-2xl font-bold">Импорт из iiko</h1>
      <p className="text-sm text-zinc-300">Добавляйте товары в выбранный бар. Цены, остатки и существующие карточки сохранятся без изменений.</p>
    </div>

    {receipt ? <div className="space-y-4 rounded-xl border p-5" role="status">
      <h2 className="flex items-center gap-2 text-lg font-bold"><CircleCheck/>Импорт завершён</h2>
      <p>Добавлено {receipt.added} · Пропущено совпадений {receipt.skipped}</p>
      <p className="text-sm">Перед расчётом остатков проверьте объём бутылки и заполните веса в карточке.</p>
      <Button asChild><Link href="/dashboard/products">К продуктам</Link></Button>
    </div> : !data ? <form method="post" onSubmit={check} className="space-y-4 rounded-xl border bg-card p-5" autoComplete="off">
      <h2 className="font-bold">Подключение к iikoOffice</h2>
      <label className="block space-y-2 text-sm">Сервер
        <Input disabled={busy} required placeholder="bar.iiko.it" value={server} maxLength={120} autoCapitalize="none"
          onChange={e=>setServer(e.target.value)} />
      </label>
      <p className="text-xs text-muted-foreground">{host ? 'https://'+host+'/resto' :
        'Адрес из окна «Добавить сервер». Поддерживаются серверы *.iiko.it, HTTPS, порт 443, путь /resto.'}</p>
      <label className="block space-y-2 text-sm">Логин iikoOffice
        <Input disabled={busy} required value={login} maxLength={128} autoCapitalize="none" onChange={e=>setLogin(e.target.value)}/>
      </label>
      <label className="block space-y-2 text-sm">Пароль iikoOffice
        <Input disabled={busy} required id="password" type="password" autoComplete="off"/>
      </label>
      <div className="flex gap-2 text-xs leading-relaxed text-muted-foreground">
        <LockKeyhole className="size-4 shrink-0"/>
        <p>Сверьте адрес перед входом. Через BarBoss на этот сервер отправляется хеш пароля. BarBoss не сохраняет пароль и ключ iiko. Для работы достаточно учётной записи с доступом на чтение номенклатуры по API.</p>
      </div>
      <Button type="submit" className="h-11 w-full" disabled={busy || !login.trim() || !server.trim()}>
        {busy && <Loader2 className="animate-spin"/>}{busy ? 'Читаем номенклатуру…' : 'Проверить подключение'}
      </Button>
      <p className="text-xs text-muted-foreground">Проверка покажет список для выбора. В iiko ничего не изменится.</p>
    </form> : <>
      <div className="space-y-2 rounded-xl border p-4 text-sm">
        <h2 className="flex items-center gap-2 font-bold"><CircleCheck size={18}/>Номенклатура доступна</h2>
        <p>{host} · Товаров {data.rows.length}</p>
        <p className="text-muted-foreground">Список доступен 10 минут. Группы и названия помогают найти алкоголь. Сверьте результат перед добавлением.</p>
        {!data.groupsAvailable && <p>Группы недоступны. Проверьте также список «Все товары».</p>}
        {!data.closed && <p>iiko не подтвердила закрытие сеанса. Если занята лицензия, обратитесь к администратору.</p>}
        <button className="underline" disabled={busy} onClick={()=>{setData(undefined);setError('')}}>Сменить подключение</button>
      </div>
      <div className="relative">
        <Search className="absolute left-3 top-3 size-4 text-muted-foreground"/>
        <Input className="h-10 pl-10" placeholder="Название, группа или артикул" value={query} onChange={e=>{setQuery(e.target.value);setShow(60)}}/>
      </div>
      <div className="flex flex-wrap gap-2">
        {[true,false].map(flag=><Button key={String(flag)} size="sm" variant={alcohol===flag?'default':'outline'}
          aria-pressed={alcohol===flag} onClick={()=>{setAlcohol(flag); setShow(60)}}>{flag?'Похожи на алкоголь':'Все товары'}</Button>)}
      </div>
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <p className="text-sm">Найдено {filtered.length} · Совпадений в баре {filtered.length - available.length}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <button className="underline disabled:opacity-50" disabled={busy || !available.length}
            onClick={()=>setSelected(new Set(available.slice(0,limit).map(row=>row.id)))}>
            {available.length > limit ? 'Выбрать первые '+limit : 'Выбрать все новые из списка'}
          </button>
          <button disabled={busy} className="underline" onClick={()=>setSelected(new Set())}>Снять выбор</button>
        </div>
        <div className="max-h-[42vh] divide-y overflow-y-auto">
          {filtered.slice(0,show).map(row=><label key={row.id} className="flex gap-3 py-3 text-sm">
            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-amber-400"
              checked={selected.has(row.id)} disabled={busy || row.existing || (selected.size>=limit && !selected.has(row.id))}
              onChange={e=>{
                const next = new Set(selected);
                if (e.target.checked) next.add(row.id); else next.delete(row.id);
                setSelected(next);
              }}/>
            <span className="min-w-0 break-words">
              <b>{row.name}</b>
              <span className="block text-xs text-muted-foreground">{[row.group,row.num && 'Арт. '+row.num].filter(Boolean).join(' · ')}</span>
              <span className="text-xs">{row.existing ? 'Уже есть или совпал артикул' :
                translateCategory(row.category) + ' · ' + (row.ml ? row.ml+' мл из названия' : 'Уточните объём после импорта')}</span>
            </span>
          </label>)}
          {filtered.length>show && <Button variant="outline" className="w-full" onClick={()=>setShow(show+60)}>Показать ещё</Button>}
        </div>
        {selected.size>0 && <p className="text-xs text-muted-foreground">Выбрано вне фильтра {selected.size - available.filter(r=>selected.has(r.id)).length}. Повторные совпадения будут пропущены.</p>}
        <Button className="h-11 w-full" onClick={apply} disabled={!selected.size || busy}>
          {busy ? 'Сохраняем…' : 'Добавить в бар · '+selected.size}
        </Button>
      </div>
    </>}
    {error && <p role="alert" className="rounded-xl border border-destructive p-4 text-sm">{error}</p>}
  </section>;
}
