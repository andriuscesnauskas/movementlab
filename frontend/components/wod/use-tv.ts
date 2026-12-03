"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DayId, TVSnapshot } from "../../lib/wod";

// Join once per displayed workout. Polls after expiry or an owner's pause must not restart it.
export function useTVOpening() {
  const opened = useRef<DayId | null>(null);
  return useCallback(async (day: DayId, signal?: AbortSignal) => {
    if (opened.current === day || document.hidden) return;
    const response = await fetch("/api/tv/session", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ day }), signal, cache: "no-store",
    });
    if (!response.ok) throw new Error("Nepavyko prisijungti prie treniruotės.");
    if (!signal?.aborted) opened.current = day;
  }, []);
}

export function useTV(initial: TVSnapshot) {
  const [snapshot, setSnapshot] = useState(initial);
  const [offline, setOffline] = useState(false);
  const offset = useRef(initial.now - Date.now());
  const accept = useCallback((data: TVSnapshot, sent: number) => {
    offset.current = data.now - (sent + Date.now()) / 2;
    setSnapshot(old => data.screenRevision < old.screenRevision ||
      (data.screenRevision === old.screenRevision && data.now < old.now) ? old : data);
    setOffline(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const sent = Date.now();
        const res = await fetch("/api/tv", { cache: "no-store", signal: controller.signal });
        if (!res.ok) throw new Error();
        const data = await res.json() as TVSnapshot;
        if (controller.signal.aborted) return;
        accept(data, sent);
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      } finally { pending = false; }
    }
    void refresh();
    const id = window.setInterval(refresh, 2500);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      controller.abort(); clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [accept]);
  return { snapshot, offline, offset };
}
