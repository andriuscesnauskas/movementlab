"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { initialState, type Command, type DayId, type Snapshot } from "../../lib/wod";

export function useBoard(initial?: Snapshot, joinTV?: (day: DayId) => Promise<void>, planId?: number) {
  const [snapshot, setSnapshot] = useState(() => initial ?? initialState());
  const [sync, setSync] = useState<"loading" | "ready" | "login" | "offline">("loading");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const offset = useRef(initial ? initial.now - Date.now() : 0);
  const day = snapshot.screen.value.day;
  const locked = useRef(false);
  const accepted = useRef(0);
  const sequence = useRef(0);
  const url = planId ? "/api/programa?plan=" + planId : "/api/programa";

  const accept = useCallback((data: Snapshot, order: number, sent: number) => {
    if (order < accepted.current) return;
    accepted.current = order;
    offset.current = data.now - (sent + Date.now()) / 2;
    setSnapshot(old => {
      if (data.planId !== old.planId) return data;
      const newer = { ...data, programs: { ...old.programs }, screen: old.screen, warmup: old.warmup };
      if (data.warmup.revision >= old.warmup.revision) newer.warmup = data.warmup;
      for (const id of ["a", "b", "c"] as const) {
        if (data.programs[id].revision >= old.programs[id].revision) newer.programs[id] = data.programs[id];
        const record = newer.programs[id];
        newer.programs[id] = { ...record, value: { ...record.value, warmup: newer.warmup.value } };
      }
      if (data.screen.revision >= old.screen.revision) newer.screen = data.screen;
      return newer;
    });
    setSync("ready");
  }, []);

  const refresh = useCallback(async () => {
    const order = ++sequence.current;
    try {
      if (joinTV) await joinTV(day);
      const sent = Date.now();
      const res = await fetch(url, { cache: "no-store" });
      if (res.status === 401) { if (order >= accepted.current) setSync("login"); return; }
      if (!res.ok) throw new Error();
      accept(await res.json(), order, sent);
    } catch { if (order >= accepted.current) setSync("offline"); }
  }, [accept, day, joinTV, url]);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => { if (!document.hidden) void refresh(); }, 2500);
    const focus = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", focus);
    window.addEventListener("online", focus);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", focus); window.removeEventListener("online", focus); };
  }, [refresh]);

  const send = async (command: Command): Promise<Snapshot | null> => {
    if (locked.current) return null;
    locked.current = true; setBusy(true); setMessage("");
    const order = ++sequence.current;
    const sent = Date.now();
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command) });
      if (!res.ok) {
        const data = await res.json() as { error?: string };
        if (res.status === 401) setSync("login");
        if (res.status === 409) await refresh();
        throw new Error(data.error || "Pakeitimo išsaugoti nepavyko.");
      }
      const data = await res.json() as Snapshot;
      if (command.type === "createPlan") return data;
      accept(data, order, sent);
      void refresh();
      return data;
    } catch (error) {
      setMessage(error instanceof Error && !/fetch|JSON|Load failed/i.test(error.message) ? error.message : "Ryšys nutrūko. Patikrink ryšį ir bandyk dar kartą.");
      return null;
    } finally { locked.current = false; setBusy(false); }
  };
  return { snapshot, sync, busy, send, message, setMessage, offset };
}

export function useTime(offset: { current: number }, ticking: boolean, initialNow?: number) {
  const [now, setNow] = useState(() => initialNow ?? Date.now());
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNow(Date.now() + offset.current);
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [ticking, offset]);
  return now;
}
