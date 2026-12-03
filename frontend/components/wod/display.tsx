"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize, Minimize, Pencil, Play, Pause, RotateCcw } from "lucide-react";
import { Board } from "./board";
import { days, timeLeft, type DayId, type Screen, type Program, type Snapshot, type TVSnapshot } from "../../lib/wod";
import { useTV, useTVOpening } from "./use-tv";
import { useBoard, useTime } from "./use-board";

function DaySwitch({ current, title, onChoose, disabled }: {
  current: DayId; title: (day: DayId) => string; onChoose: (day: DayId) => void; disabled?: boolean;
}) {
  return <div className="day-switch" role="group" aria-label="Treniruotės diena">{days.map((id, i) =>
    <button key={id} type="button" className={current === id ? "selected" : ""} aria-pressed={current === id}
      disabled={disabled} onClick={() => onChoose(id)} onKeyDown={e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        const next = i + (e.key === "ArrowRight" ? 1 : -1);
        const button = e.currentTarget.parentElement?.querySelectorAll("button")[next];
        if (button) { e.preventDefault(); button.focus(); }
      }}>{title(id)}</button>)}</div>;
}

export default function Display({ initial }: { initial: TVSnapshot }) {
  const { snapshot, offline, offset } = useTV(initial);
  const [previewDay, setPreviewDay] = useState<DayId | null>(null);
  const day = previewDay ?? snapshot.screen.day;
  return <DisplayView program={snapshot.programs[day]} screen={snapshot.screen} offset={offset} initialNow={initial.now}
    offline={offline} dayTitle={id => snapshot.programs[id].title} currentDay={day}
    preview={previewDay !== null && day !== snapshot.screen.day}
    selectDay={async id => { setPreviewDay(id === snapshot.screen.day ? null : id); return true; }}
    controls={previewDay !== null && <button className="tool-link" onClick={() => setPreviewDay(null)}>Rodyti salės dieną</button>}/>;
}

export function OwnerDisplay({ initial }: { initial: Snapshot }) {
  const join = useTVOpening();
  const { snapshot, sync, send, busy, message, offset } = useBoard(initial, join);
  const screen = snapshot.screen.value;
  const allowed = sync === "ready" && !busy;
  const running = screen.endsAt !== null && screen.endsAt > Math.max(initial.now, snapshot.now);
  const controls = <><button className="icon-btn" title={running ? "Pristabdyti laikmatį" : "Paleisti laikmatį"} aria-label={running ? "Pristabdyti laikmatį" : "Paleisti laikmatį"} disabled={!allowed}
          onClick={() => void send({ type: running ? "pause" : "start", revision: snapshot.screen.revision })}>{running ? <Pause/> : <Play/>}</button>
        <button className="icon-btn" title="Atstatyti laikmatį" aria-label="Atstatyti laikmatį" disabled={!allowed}
          onClick={() => void send({ type: "reset", revision: snapshot.screen.revision })}><RotateCcw/></button>
        <a className="tool-link" href="/"><Pencil/>Administravimas</a></>;
  return <DisplayView program={snapshot.programs[screen.day].value} screen={screen} initialNow={initial.now} offset={offset}
    dayTitle={id => snapshot.programs[id].value.title} daysDisabled={!allowed}
    selectDay={async id => id === screen.day || !!(await send({type:"day", day:id, revision:snapshot.screen.revision}))}
    controls={controls} offline={sync === "offline"} message={message}/>;
}

function DisplayView({ program, screen, offset, initialNow, offline, dayTitle, selectDay, daysDisabled, controls, message, currentDay = screen.day, preview = false }: {
  program: Program; screen: Screen; offset: { current: number }; initialNow: number; offline: boolean;
  dayTitle: (day: DayId) => string; selectDay: (day: DayId) => Promise<boolean>; daysDisabled?: boolean;
  controls?: ReactNode; message?: string; currentDay?: DayId; preview?: boolean;
}) {
  const now = useTime(offset, screen.endsAt !== null, initialNow);
  const left = timeLeft(screen, now);
  const [presenting, setPresenting] = useState(true);
  const [reveal, setReveal] = useState(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const requestTVFullscreen = useCallback(async () => {
    if (document.fullscreenElement) return;
    // Some TV browsers allow this on load. Others keep the viewport-filling layout until a gesture.
    try { await root.current?.requestFullscreen?.({ navigationUI: "hide" }); } catch { /* Keep presenting. */ }
  }, []);
  const enter = useCallback(() => {
    setPresenting(true); setReveal(false);
    return requestTVFullscreen();
  }, [requestTVFullscreen]);
  const leave = useCallback(() => {
    setPresenting(false); setReveal(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);
  async function chooseDay(day: DayId) {
    // Request native fullscreen while the remote's OK press still counts as a user gesture.
    const fullscreen = enter();
    if (!await selectDay(day)) { await fullscreen; leave(); }
  }
  useEffect(() => { requestTVFullscreen(); }, [requestTVFullscreen]);
  useEffect(() => {
    if (!presenting) root.current?.querySelector<HTMLButtonElement>('.day-switch button[aria-pressed="true"]')?.focus();
  }, [presenting]);
  const showExit = () => {
    if (!presenting) return;
    setReveal(true);
    if (timeout.current) clearTimeout(timeout.current);
    timeout.current = setTimeout(() => setReveal(false), 2300);
  };
  useEffect(() => {
    const onFull = () => { if (!document.fullscreenElement) { setPresenting(false); setReveal(false); } };
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        if (document.fullscreenElement) leave(); else enter();
      }
      if ((e.key === "Escape" || e.key === "ArrowDown") && presenting) {
        e.preventDefault();
        leave();
      }
      if (e.key === "Enter" && presenting && (e.target === document.body || e.target === document.documentElement)) {
        requestTVFullscreen();
      }
    };
    document.addEventListener("fullscreenchange", onFull);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("fullscreenchange", onFull); window.removeEventListener("keydown", onKey); };
  }, [enter, leave, presenting, requestTVFullscreen]);
  useEffect(() => () => { if (timeout.current) clearTimeout(timeout.current); }, []);
  return <main className={"display" + (presenting ? " presenting" : "")} ref={root} onPointerMove={showExit} onPointerDown={showExit}>
    <div className="stage" onClick={presenting ? requestTVFullscreen : undefined}><Board program={program} remaining={preview ? null : left}/></div>
    {!presenting && <nav className="rail" aria-label="TV ekrano valdymas">
      <DaySwitch current={currentDay} title={dayTitle} onChoose={chooseDay} disabled={daysDisabled}/>
      <div className="rail-actions">
        {controls}
        <button className="primary" onClick={enter}><Maximize/>Visas ekranas</button>
      </div>
    </nav>}
    {presenting && <button className={"leave-full" + (reveal ? " reveal" : "")} onClick={leave}><Minimize/>Išeiti iš viso ekrano</button>}
    {!presenting && (message || offline) && <div className="toast" role="status">{message || "Nėra ryšio su treniruočių programa. Jungiamasi iš naujo…"}</div>}
  </main>;
}
