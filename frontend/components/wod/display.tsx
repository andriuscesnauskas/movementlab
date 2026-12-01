"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize, Minimize, Pencil, Play, Pause, RotateCcw } from "lucide-react";
import { Board } from "./board";
import { days, timeLeft, type Screen, type Program, type Snapshot, type TVSnapshot } from "../../lib/wod";
import { useTV, useTVOpening } from "./use-tv";
import { useBoard, useTime } from "./use-board";

export default function Display({ initial }: { initial: TVSnapshot }) {
  const { snapshot, offline, offset } = useTV(initial);
  return <DisplayView program={snapshot.program} screen={snapshot.screen} offset={offset} initialNow={initial.now} offline={offline}/>;
}

export function OwnerDisplay({ initial }: { initial: Snapshot }) {
  const join = useTVOpening();
  const { snapshot, sync, send, busy, message, offset } = useBoard(initial, join);
  const screen = snapshot.screen.value;
  const allowed = sync === "ready" && !busy;
  const running = screen.endsAt !== null && screen.endsAt > Math.max(initial.now, snapshot.now);
  const dayControls = (<div className="day-switch" aria-label="Treniruotės">{days.map(id =>
        <button key={id} type="button" className={screen.day === id ? "selected" : ""} aria-pressed={screen.day === id} disabled={!allowed}
          onClick={() => void send({ type: "day", day: id, revision: snapshot.screen.revision })}>{snapshot.programs[id].value.title}</button>)}</div>);
  const controls = <><button className="icon-btn" title={running ? "Pristabdyti laikmatį" : "Paleisti laikmatį"} aria-label={running ? "Pristabdyti laikmatį" : "Paleisti laikmatį"} disabled={!allowed}
          onClick={() => void send({ type: running ? "pause" : "start", revision: snapshot.screen.revision })}>{running ? <Pause/> : <Play/>}</button>
        <button className="icon-btn" title="Atstatyti laikmatį" aria-label="Atstatyti laikmatį" disabled={!allowed}
          onClick={() => void send({ type: "reset", revision: snapshot.screen.revision })}><RotateCcw/></button>
        <a className="tool-link" href="/"><Pencil/>Administravimas</a></>;
  return <DisplayView program={snapshot.programs[screen.day].value} screen={screen} initialNow={initial.now} offset={offset}
    dayControls={dayControls} controls={controls} offline={sync === "offline"} message={message}/>;
}

function DisplayView({ program, screen, offset, initialNow, offline, dayControls, controls, message }: {
  program: Program; screen: Screen; offset: { current: number }; initialNow: number; offline: boolean;
  dayControls?: ReactNode; controls?: ReactNode; message?: string;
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
    requestTVFullscreen();
  }, [requestTVFullscreen]);
  const leave = useCallback(() => {
    setPresenting(false); setReveal(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);
  useEffect(() => { requestTVFullscreen(); }, [requestTVFullscreen]);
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
      if (e.key === "Escape" && presenting) leave();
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
    <div className="stage" onClick={presenting ? requestTVFullscreen : undefined}><Board program={program} remaining={left}/></div>
    {!presenting && <nav className="rail" aria-label="TV ekrano valdymas">
      {dayControls ?? <strong>{program.title}</strong>}
      <div className="rail-actions">
        {controls}
        <button className="primary" onClick={enter}><Maximize/>Visas ekranas</button>
      </div>
    </nav>}
    {presenting && <button className={"leave-full" + (reveal ? " reveal" : "")} onClick={leave}><Minimize/>Išeiti iš viso ekrano</button>}
    {!presenting && (message || offline) && <div className="toast" role="status">{message || "Nėra ryšio su treniruočių programa. Jungiamasi iš naujo…"}</div>}
  </main>;
}
