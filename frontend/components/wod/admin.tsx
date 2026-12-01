"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronUp, ChevronDown, ClipboardList, Monitor, Play, Pause, RotateCcw, Plus, Trash2, Check } from "lucide-react";
import { clockText, days, daySchema, exerciseSet, timeLeft, warmupSchema, type DayId, type DayProgram, type Version, type Warmup } from "../../lib/wod";
import { useBoard, useTime } from "./use-board";

type Section = "warmup" | "W" | "M";
type Row = { code?: string; name: string; dose: string };
const sectionTitle = { warmup: "Visų dienų apšilimas", W: "W programa", M: "M programa" };
function RowEditor({ rows, coded, disabled, update }: { rows: Row[]; coded: boolean; disabled: boolean; update: (rows: Row[]) => void }) {
  const max = coded ? 10 : 12;
  function replace(i: number, patch: Partial<Row>) { update(rows.map((row, at) => at === i ? { ...row, ...patch } : row)); }
  function move(i: number, delta: number) {
    const next = [...rows];
    [next[i], next[i + delta]] = [next[i + delta], next[i]];
    update(next);
  }
  return <div className="row-editor">
    <div className="edit-grid grid-labels" aria-hidden="true"><span>{coded ? "Kodas" : "Nr."}</span><span>Pratimas</span><span>Kiekis / trukmė</span><span/></div>
    {rows.map((row, i) => <div key={i} className="edit-grid edit-row" data-set={coded ? exerciseSet(row.code ?? "") : undefined}>
      {coded ? <input className="code-input" aria-label={"Kodas " + (i + 1)} required maxLength={8} value={row.code ?? ""} onChange={e => replace(i, { code: e.target.value })}/> : <span className="ordinal">{i + 1}</span>}
      <input aria-label={"Pratimas " + (i + 1)} required maxLength={100} value={row.name} onChange={e => replace(i, { name: e.target.value })}/>
      <input aria-label={"Kiekis arba trukmė " + (i + 1)} maxLength={35} value={row.dose} onChange={e => replace(i, { dose: e.target.value })}/>
      <div className="row-tools">
        <button type="button" className="mini" aria-label={"Pakelti " + (i + 1) + " pratimą"} title="Pakelti" disabled={!i || disabled} onClick={() => move(i, -1)}><ChevronUp/></button>
        <button type="button" className="mini" aria-label={"Nuleisti " + (i + 1) + " pratimą"} title="Nuleisti" disabled={i === rows.length - 1 || disabled} onClick={() => move(i, 1)}><ChevronDown/></button>
        <button type="button" className="mini remove" aria-label={"Pašalinti " + (i + 1) + " pratimą"} title="Pašalinti" disabled={rows.length < 2 || disabled} onClick={() => update(rows.filter((_, n) => n !== i))}><Trash2/></button>
      </div>
    </div>)}
    <button className="add-btn" type="button" disabled={rows.length >= max || disabled} onClick={() => update([...rows, { ...(coded ? { code: "" } : {}), name: "", dose: "" }])}><Plus/>Pridėti pratimą</button>
  </div>;
}

export default function Admin() {
  const { snapshot, sync, busy, send, message, setMessage, offset } = useBoard();
  const screen = snapshot.screen.value;
  const now = useTime(offset, screen.endsAt !== null);
  const left = timeLeft(screen, now), running = screen.endsAt !== null && left > 0;
  const [day, selectDay] = useState<DayId>("a");
  const [section, setSection] = useState<Section>("warmup");
  const [draft, setDraft] = useState<Version<DayProgram> | null>(null);
  const [warmDraft, setWarmDraft] = useState<Version<Warmup> | null>(null);
  const [notice, setNotice] = useState("");
  const dirty = useRef(false);
  dirty.current = !!(draft || warmDraft);
  const stored = snapshot.programs[day];
  const program = (draft || stored).value;
  const editingWarmup = section === "warmup";
  const currentDraft = editingWarmup ? warmDraft : draft;
  const currentVersion = editingWarmup ? snapshot.warmup : stored;
  const conflict = currentDraft !== null && currentDraft.revision !== currentVersion.revision;
  const disabled = busy || sync !== "ready";
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => { if (dirty.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, []);
  const change = (patch: Partial<DayProgram>) => {
    setDraft({ revision: (draft || stored).revision, value: { ...program, ...patch } });
    setNotice(""); setMessage("");
  };
  function choose(id: DayId) {
    if (day === id) return;
    if (draft && !window.confirm("Pereiti prie kitos dienos ir atmesti neišsaugotus pakeitimus?")) return;
    selectDay(id); setDraft(null); setNotice(""); setMessage("");
  }
  async function save() {
    if (conflict) return;
    if (editingWarmup) {
      if (!warmDraft) return;
      const valid = warmupSchema.safeParse(warmDraft.value);
      if (!valid.success) { setMessage("Įrašyk kiekvieno apšilimo pratimo pavadinimą."); return; }
      if (await send({ type: "warmup", value: valid.data, revision: warmDraft.revision })) {
        setWarmDraft(null); setNotice("Apšilimas išsaugotas visoms dienoms.");
      }
      return;
    }
    if (!draft) return;
    const valid = daySchema.safeParse(draft.value);
    if (!valid.success) {
      const field = valid.error.issues[0]?.path[0];
      if (field === "W" || field === "M") setSection(field);
      setMessage("Įrašyk dienos pavadinimą, kiekvieno pratimo pavadinimą ir W bei M pratimų kodus."); return;
    }
    const result = await send({ type: "save", day, value: valid.data, revision: draft.revision });
    if (result) { setDraft(null); setNotice("Programa išsaugota."); }
  }
  const action = (type: "start" | "pause" | "reset") => { setNotice(""); void send({ type, revision: snapshot.screen.revision }); };
  const group = section === "warmup" ? null : program[section];
  return <main className="admin">
    <header className="admin-header"><div className="admin-width top-line"><img className="admin-logo" src="/movement-lab-white.png" width={1181} height={276} alt="Movement LAB"/><nav className="admin-links" aria-label="Administravimo puslapiai"><a href="/rezultatai" className="tool-link"><ClipboardList/>Klientų rezultatai</a><a href="/wod" className="tool-link"><Monitor/>TV ekranas</a><form action="/atsijungti" method="post"><button className="tool-link" type="submit">Atsijungti</button></form></nav></div></header>
    <div className="admin-width editor-shell">
      <h1>Administravimas</h1>
      <section className="live-panel" aria-label="TV valdymas">
        <div><div className="micro-label">Rodoma per TV</div><strong>{snapshot.programs[screen.day].value.title}</strong></div>
        <div className="clock-controls"><span className="admin-clock">{clockText(left)}</span>
        <button type="button" className="icon-btn" aria-label={running ? "Pristabdyti laikmatį" : "Paleisti laikmatį"} title={running ? "Pristabdyti laikmatį" : "Paleisti laikmatį"} disabled={disabled} onClick={() => action(running ? "pause" : "start")}>{running ? <Pause/> : <Play/>}</button>
        <button type="button" className="icon-btn" aria-label="Atstatyti laikmatį" title="Atstatyti laikmatį" disabled={disabled} onClick={() => action("reset")}><RotateCcw/></button></div>
      </section>
      <div className="program-head"><h2>Treniruočių programa</h2><div className="day-switch">{days.map(id => <button key={id} disabled={busy} className={id === day ? "selected" : ""} onClick={() => choose(id)} aria-pressed={id === day}>{snapshot.programs[id].value.title}</button>)}</div></div>
      <div className="editor-panel">
        <div className="program-settings">{editingWarmup ? <strong>{program.title}</strong> : <label>Dienos pavadinimas<input maxLength={32} value={program.title} required disabled={disabled} onChange={e => change({ title: e.target.value })}/></label>}
          <button className="secondary" disabled={disabled || !!draft || day === screen.day} onClick={async () => {
            const result = await send({ type: "day", day, revision: snapshot.screen.revision });
            if (result) setNotice("TV ekrane rodoma " + result.programs[day].value.title + ".");
          }}><Monitor/>{day === screen.day ? "Rodoma per TV" : "Rodyti per TV"}</button></div>
        <nav className="edit-tabs" aria-label="Programos dalys">{(["warmup", "W", "M"] as const).map(s =>
          <button key={s} disabled={busy} className={(section === s ? "current " : "") + "tab-" + s} aria-pressed={s === section} onClick={() => { setSection(s); setNotice(""); setMessage(""); }}>{sectionTitle[s]}</button>)}</nav>
        <fieldset disabled={disabled} className="edit-fields" aria-label={sectionTitle[section]}>
          <RowEditor rows={group?.rows ?? (warmDraft ?? snapshot.warmup).value} coded={!!group} disabled={disabled} update={rows => {
            if (section === "warmup") {
              setWarmDraft({ revision: (warmDraft ?? snapshot.warmup).revision, value: rows });
              setNotice(""); setMessage("");
            }
            else change({ [section]: { ...program[section], rows } });
          }}/>
          {group && section !== "warmup" && <div className="finisher-fields"><h3>Finisher</h3><label>Baigiamoji užduotis<textarea maxLength={450} rows={4} value={group.finisher} onChange={e => change({ [section]: { ...group, finisher: e.target.value } })}/></label>
            <label>Papildoma pastaba<input maxLength={100} value={group.note} onChange={e => change({ [section]: { ...group, note: e.target.value } })}/></label></div>}
        </fieldset>
        <div className="save-strip"><div role="status" className="form-status">{sync === "login" ? <a href="/" target="_top">Prisijungti prie administravimo</a> : sync === "offline" ? "Nėra ryšio. Bandoma prisijungti…" : message || notice || (currentDraft ? "Yra neišsaugotų pakeitimų." : warmDraft ? "Apšilime yra neišsaugotų pakeitimų." : draft ? "Dienos programoje yra neišsaugotų pakeitimų." : "")}
        {conflict && <button className="text-button" onClick={() => { if (window.confirm("Įkelti išsaugotą versiją ir atmesti vietinius pakeitimus?")) { if (editingWarmup) setWarmDraft(null); else setDraft(null); setMessage(""); setNotice(""); } }}>Įkelti išsaugotą versiją</button>}</div>
          <button className="primary" disabled={!currentDraft || disabled || conflict} onClick={() => void save()}><Check/>{editingWarmup ? "Išsaugoti apšilimą" : "Išsaugoti"}</button></div>
      </div>
    </div>
  </main>;
}
