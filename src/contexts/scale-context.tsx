'use client';

import React, { useContext, useEffect, useRef, useState } from 'react';
import { connectRenpho } from '@/lib/scales/bluetooth';
import { publisher, relay, stopSharing, type Snapshot, type Station } from '@/lib/scales/relay';
import type { Reading } from '@/lib/scales/renpho';

type Mode = 'off' | 'connecting' | 'direct' | 'remote';

function useScaleConnection() {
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

  function disconnect(reason = '') {
    close();
    setBusy(false);
    setSharing(null);
    setMode('off');
    setMessage(reason);
    setReading(null);
    setClaimed(-1);
  }

  useEffect(() => {
    setSupported(window.isSecureContext && !!navigator.bluetooth?.requestDevice);
    const leave = () => disconnect();
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      close();
    };
  }, []);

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
  // while explicitly sharing, and release it as soon as the user stops.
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

  function connect() {
    const signal = begin();
    void connectRenpho(signal, {
      connected: () => setMode('direct'),
      closed: disconnect,
      reading: (value, hint) => {
        latest.current = value;
        setReading(value);
        setMessage(hint ?? '');
        sender.current?.update(value);
      },
    });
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

  async function share() {
    const signal = session.current?.signal;
    if (!signal || mode !== 'direct' || busy) return;
    if (sender.current) return stopSender();
    setBusy(true);
    setMessage('');
    try {
      const station = await relay<Station>({ action: 'share' });
      if (signal.aborted) return stopSharing(station.id);
      setSharing(station);
      sender.current = publisher(station.id, claimed, () => {
        stopSender();
        setMessage('Передача прервана. Проверьте сеть и создайте новый код.');
      });
      sender.current.update(latest.current);
    } catch {
      if (!signal.aborted) setMessage('Не удалось создать код. Проверьте сеть и права в баре.');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  function join(code: string) {
    const signal = begin();
    let timer: ReturnType<typeof setTimeout>;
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
          : { action: 'join', code });
        if (signal.aborted) return;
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
        if (!signal.aborted) disconnect('Нет связи с весами. Проверьте код, бар и доступ к сети.');
      }
    };
    void poll();
  }

  // Confirm exactly the reading the user saw, never a later measurement.
  async function take(value: Reading) {
    const signal = session.current?.signal;
    const current = latest.current;
    if (!signal || locked.current || sender.current || busy || !current?.stable ||
        current.grams !== value.grams || current.cycle !== value.cycle ||
        current.cycle <= claimed || current.grams <= 0 || current.until <= Date.now()) return false;
    locked.current = true;
    setBusy(true);
    try {
      if (remote.current) {
        await relay({ action: 'take', id: remote.current, cycle: value.cycle, grams: value.grams });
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
  const ready = !used && !busy && !sharing && reading?.stable && reading.grams > 0 &&
    reading.until > Date.now() ? reading : null;
  return { mode, supported, busy, reading, sharing, message, used, ready, connect, disconnect, share, join, take };
}

const ScaleContext = React.createContext<ReturnType<typeof useScaleConnection> | null>(null);

export function ScaleProvider({ children }: { children: React.ReactNode }) {
  const value = useScaleConnection();
  return <ScaleContext.Provider value={value}>{children}</ScaleContext.Provider>;
}

export function useScale() {
  const scale = useContext(ScaleContext);
  if (!scale) throw new Error('ScaleProvider missing');
  return scale;
}
