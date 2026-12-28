'use client';

import React, { useContext, useEffect, useRef, useState } from 'react';
import { webBluetooth } from '@/lib/scales/bluetooth';
import { publisher, relay, stopSharing, type Snapshot, type Station } from '@/lib/scales/relay';
import { canMutateWorkspace, useAuthSession } from './auth-context';
import type { ScalePicker, ScaleTransport } from '@/lib/scales/transport';
import type { Reading } from '@/lib/scales/renpho';

type Mode = 'off' | 'connecting' | 'direct' | 'remote';

// Remember only the working search method. Never save a device ID or
// turn an explicit request to show all nearby devices into the default.
const SEARCH_KEY = 'barboss.scale.search';
function preferredSearch(): Exclude<ScalePicker, 'all'> {
  try {
    const saved = localStorage.getItem(SEARCH_KEY);
    if (saved === 'manufacturer' || saved === 'service') return saved;
  } catch { /* Private browsing may disable storage. */ }
  return 'filtered';
}

function useScaleConnection(transport: ScaleTransport) {
  const { user } = useAuthSession();
  const canRelay = !!user && canMutateWorkspace(user);
  const [available, setAvailable] = useState<Station[]>([]);
  const [scanning, setScanning] = useState(false);
  const [accountStation, setAccountStation] = useState<string | null>(null);
  const autoJoin = useRef(true);
  const [showSearchOptions, setShowSearchOptions] = useState(false);
  const [defaultPicker, setDefaultPicker] = useState(preferredSearch);
  const [supported, setSupported] = useState(false);
  const [mode, setMode] = useState<Mode>('off');
  const [message, setMessage] = useState('');
  const [reading, setReading] = useState<Reading | null>(null);
  const [claimed, setClaimed] = useState(-1);
  const [sharing, setSharing] = useState<Station | null>(null);
  const [busy, setBusy] = useState(false);
  const session = useRef<AbortController | null>(null);
  const sender = useRef<ReturnType<typeof publisher> | null>(null);
  const remote = useRef<string | null>(null);
  const latest = useRef<Reading | null>(null);
  const locked = useRef(false);

  function close() {
    session.current?.abort();
    session.current = null;
    sender.current?.close();
    sender.current = null;
    remote.current = null;
    latest.current = null;
    locked.current = false;
  }

  function disconnect(reason = '', manual = false) {
    if (manual) autoJoin.current = false;
    setAccountStation(null);
    setAvailable([]);
    close();
    setBusy(false);
    setSharing(null);
    setMode('off');
    setShowSearchOptions(false);
    setMessage(reason);
    setReading(null);
    setClaimed(-1);
  }

  useEffect(() => {
    setSupported(transport.available());
    const leave = () => disconnect();
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      close();
    };
  }, [transport]);

  useEffect(() => {
    if (!reading) return;
    const timeout = setTimeout(() => {
      if (latest.current !== reading) return;
      latest.current = null;
      setReading(null);
      sender.current?.update(null);
    }, Math.max(0, reading.until - Date.now()));
    return () => clearTimeout(timeout);
  }, [reading]);

  // A phone can act as the transmitter. Ask for a screen wake lock only
  // while sharing, and release it as soon as the user stops.
  useEffect(() => {
    if (!sharing || !navigator.wakeLock) return;
    let active = true;
    let lock: WakeLockSentinel | undefined;
    async function acquire() {
      if (document.hidden || (lock && !lock.released)) return;
      try {
        const requested = await navigator.wakeLock.request('screen');
        if (active) lock = requested;
        else await requested.release();
      } catch {
        // Optional capability. The panel also asks the user to keep the screen on.
      }
    }
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release().catch(() => {});
    };
  }, [sharing]);

  function begin() {
    disconnect();
    setMode('connecting');
    session.current = new AbortController();
    return session.current.signal;
  }

  function connect(picker: ScalePicker = defaultPicker) {
    // A lost direct connection must not silently switch to another scale in the bar.
    autoJoin.current = false;
    const signal = begin();
    let remember = picker !== 'all' && picker !== defaultPicker;
    void transport.connect(signal, {
      connected: () => {
        if (signal.aborted) return;
        setMode('direct');
        if (canRelay) void share(-1);
      },
      closed(message, retry) {
        if (signal.aborted) return;
        disconnect(message);
        setShowSearchOptions(retry === 'alternatives');
      },
      reading: (value, hint) => {
        if (signal.aborted) return;
        if (remember && picker !== 'all' && value?.stable && value.grams > 0) {
          remember = false;
          setDefaultPicker(picker);
          try { localStorage.setItem(SEARCH_KEY, picker); } catch { /* Use in memory only. */ }
        }
        latest.current = value;
        setReading(value);
        setMessage(hint ?? '');
        sender.current?.update(value);
      },
    }, picker);
  }

  function stopSender() {
    const current = sender.current;
    if (!current) return;
    // The remote device may already have taken this reading.
    setClaimed(previous => Math.max(previous, current.cycle));
    current.close();
    sender.current = null;
    setSharing(null);
  }

  async function share(previouslyUsed: number) {
    const signal = session.current?.signal;
    if (!signal || signal.aborted || busy) return;
    if (sender.current) return stopSender();
    setBusy(true);
    setMessage('');
    try {
      const station = await relay<Station>({ action: 'share', personal: true });
      if (signal.aborted) return stopSharing(station.id);
      setSharing(station);
      sender.current = publisher(station.id, previouslyUsed, cycle => setClaimed(prev => Math.max(prev, cycle)), () => {
        stopSender();
        setMessage('Передача прервана. Весы работают только здесь.');
      });
      sender.current.update(latest.current);
    } catch {
      if (!signal.aborted) setMessage('Нет связи с другими устройствами. Весы работают только здесь.');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  async function invite() {
    if (!sharing || busy) return;
    const signal = session.current?.signal;
    setBusy(true);
    try {
      const updated = await relay<Station>({ action: 'invite', id: sharing.id });
      if (!signal?.aborted && sender.current) setSharing(updated);
    } catch {
      if (!signal?.aborted) setMessage('Не удалось получить код для сотрудника.');
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  const join = React.useCallback((source: { code: string } | { id: string }) => {
    const signal = begin();
    if ('id' in source) {
      remote.current = source.id;
      setAccountStation(source.id);
    }
    let timer: ReturnType<typeof setTimeout>;
    let retries = 0;
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    const poll = async () => {
      if (signal.aborted) return;
      if (remote.current && document.hidden) {
        latest.current = null;
        setReading(null);
        timer = setTimeout(poll, 1200);
        return;
      }
      const start = Date.now();
      try {
        const row = await relay<Snapshot>(remote.current
          ? { action: 'read', id: remote.current }
          : { action: 'join', ...source });
        if (signal.aborted) return;
        retries = 0;
        remote.current = row.id;
        setMode('remote');
        if (!locked.current) {
          const until = start + row.remaining;
          const value = row.grams !== null && until > Date.now()
            ? { grams: row.grams, stable: true, cycle: row.cycle, until } : null;
          latest.current = value;
          setReading(value);
          setClaimed(prev => Math.max(prev, row.claimed));
        }
        timer = setTimeout(poll, 1000);
      } catch {
        if (signal.aborted) return;
        latest.current = null;
        setReading(null);
        if (remote.current && retries++ < 2) {
          timer = setTimeout(poll, 1200);
          return;
        }
        // Never silently switch to a different scale if the selected one disappears.
        if (remote.current) autoJoin.current = false;
        disconnect('Нет связи с весами. Проверьте подключение и повторите попытку.');
      }
    };
    void poll();
  }, []);

  useEffect(() => {
    if (!canRelay || mode !== 'off') return;
    let cancelled = false;
    let checking = false;
    async function discover() {
      if (checking || document.hidden || session.current || !navigator.onLine) return;
      checking = true;
      try {
        const { stations } = await relay<{ stations: Station[] }>({ action: 'discover' });
        if (cancelled || document.hidden || session.current) return;
        if (stations.length > 1) autoJoin.current = false;
        if (autoJoin.current && stations.length === 1) join({ id: stations[0].id });
        else setAvailable(stations);
      } catch {
        if (!cancelled) setAvailable([]);
      } finally {
        checking = false;
      }
    }
    void discover();
    const timer = setInterval(discover, scanning ? 3000 : 20000);
    window.addEventListener('online', discover);
    document.addEventListener('visibilitychange', discover);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('online', discover);
      document.removeEventListener('visibilitychange', discover);
    };
  }, [mode, scanning, canRelay, join]);

  // Confirm exactly the reading the user saw, never a later measurement.
  async function take(value: Reading) {
    const signal = session.current?.signal;
    const current = latest.current;
    if (!signal || locked.current || busy || !current?.stable ||
        current.grams !== value.grams || current.cycle !== value.cycle ||
        current.cycle <= claimed || current.grams <= 0 || current.until <= Date.now()) return false;
    locked.current = true;
    setBusy(true);
    try {
      const id = remote.current ?? sharing?.id;
      if (id) {
        // The sender also uses the server claim so a phone and PC cannot both take a bottle.
        if (sender.current && !await sender.current.flush()) return false;
        if (signal.aborted) return false;
        await relay({ action: 'take', id, cycle: value.cycle, grams: value.grams });
      }
      if (signal.aborted) return false;
      setClaimed(value.cycle);
      setMessage('');
      return true;
    } catch {
      if (!signal.aborted) setMessage('Замер недоступен. Снимите груз, дождитесь нуля и взвесьте снова.');
      return false;
    } finally {
      if (!signal.aborted) {
        locked.current = false;
        setBusy(false);
      }
    }
  }

  const used = !!reading?.stable && reading.grams > 0 && reading.cycle <= claimed;
  const ready = !used && !busy && reading?.stable && reading.grams > 0 &&
    reading.until > Date.now() ? reading : null;
  return { mode, supported, showSearchOptions, defaultPicker, busy, reading, sharing, message, used, ready, connect, disconnect: () => disconnect('', true),
    share: () => share(claimed), invite, join, take, available, accountStation, setScanning };
}

const ScaleContext = React.createContext<ReturnType<typeof useScaleConnection> | null>(null);

export function ScaleProvider({ children, transport = webBluetooth }: {
  children: React.ReactNode; transport?: ScaleTransport;
}) {
  const value = useScaleConnection(transport);
  return <ScaleContext.Provider value={value}>{children}</ScaleContext.Provider>;
}

export function useScale() {
  const scale = useContext(ScaleContext);
  if (!scale) throw new Error('ScaleProvider missing');
  return scale;
}
