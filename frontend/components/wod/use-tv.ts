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
  const [message, setMessage] = useState("");
  const changing = useRef(false);
  const offset = useRef(initial.now - Date.now());
  const join = useTVOpening();
  const day = snapshot.screen.day;
  const accept = useCallback((data: TVSnapshot, sent: number) => {
    offset.current = data.now - (sent + Date.now()) / 2;
    setSnapshot(old => data.screenRevision < old.screenRevision ||
      (data.screenRevision === old.screenRevision && data.now < old.now) ? old : data);
    setOffline(false);
  }, []);

  async function selectDay(next: DayId) {
    if (changing.current) return false;
    if (next === day) return true;
    changing.current = true;
    setMessage("");
    const sent = Date.now();
    try {
      const res = await fetch("/api/tv", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day: next, revision: snapshot.screenRevision }),
      });
      if (res.status === 409) {
        setMessage("Ekranas ką tik atsinaujino. Pasirink dieną dar kartą.");
        return false;
      }
      if (!res.ok) throw new Error();
      accept(await res.json(), sent);
      return true;
    } catch {
      setMessage("Dienos pakeisti nepavyko. Patikrink ryšį ir bandyk dar kartą.");
      return false;
    } finally { changing.current = false; }
  }
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        await join(day, controller.signal);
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
  }, [accept, day, join]);
  return { snapshot, offline, offset, message, selectDay };
}
