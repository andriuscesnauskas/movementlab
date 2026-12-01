"use client";
import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, CalendarDays, Check, ChevronDown, Plus, Search, Settings2, SlidersHorizontal, Tablet, Trash2, UserRoundPlus, Users, X } from "lucide-react";
import { days, exerciseSet, type DayId } from "../../lib/wod";
import { divisions, groupNames, resultKey, shiftDate, studioDate, weeks, type Client, type Division, type ResultEdit, type TrackingCommand, type TrackingView } from "../../lib/tracking";

const normalize = (value: string) => value.toLocaleLowerCase("lt").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function period(start: string) { return start + " – " + shiftDate(start, 27); }
type ClientForm = { value: Client; previous: Client | null };
const ipadPreference = "movement-lab.tracker.ipad";
const clientFilterKey = "movement-lab.tracker.client-filter";
type ClientFilter = { selectedOnly: boolean; ids: string[] };
function readClientFilter(): ClientFilter {
  try {
    const saved = JSON.parse(sessionStorage.getItem(clientFilterKey) || "null");
    if (typeof saved?.selectedOnly === "boolean" && Array.isArray(saved.ids) && saved.ids.every((id: unknown) => typeof id === "string")) return saved;
  } catch { /* The filter also works without storage. */ }
  return { selectedOnly: false, ids: [] };
}

function nextResult(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
  const field = event.currentTarget;
  const fields = Array.from(field.closest("tbody")?.querySelectorAll<HTMLInputElement>("td input:enabled") ?? []);
  const next = fields[fields.indexOf(field) + 1];
  event.preventDefault();
  if (next) { next.focus(); next.select(); }
  else field.blur();
}

export default function Tracker({ initial }: { initial: TrackingView }) {
  const [view, setView] = useState(initial);
  const [ipad, setIpad] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [week, setWeek] = useState<number | "all">("all");
  const visibleWeeks = ipad && week !== "all" ? weeks.filter(w => w === week) : weeks;
  useEffect(() => {
    try { setIpad(localStorage.getItem(ipadPreference) === "on"); } catch { /* Storage is optional. */ }
  }, []);
  function toggleIpad() {
    const next = !ipad;
    setIpad(next);
    setShowOptions(false);
    try { localStorage.setItem(ipadPreference, next ? "on" : "off"); } catch { /* Keep the choice for this visit. */ }
  }
  const [query, setQuery] = useState("");
  const [division, setDivision] = useState<Division | "all">("all");
  const [clientFilter, setClientFilter] = useState(readClientFilter);
  useEffect(() => {
    try { sessionStorage.setItem(clientFilterKey, JSON.stringify(clientFilter)); } catch { /* Optional. */ }
  }, [clientFilter]);
  const [panel, setPanel] = useState<"visibility" | "cycle" | "client" | "clients" | null>(null);
  const [form, setForm] = useState<ClientForm | null>(null);
  const [start, setStart] = useState("");
  const [edits, setEdits] = useState<Record<string, ResultEdit>>({});
  const [visibility, setVisibility] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const lock = useRef(false);
  const pending = Object.keys(edits).length + Object.keys(visibility).length;
  useEffect(() => {
    if (!pending) return;
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [pending]);
  async function request(cycle: string, day: DayId, cmd?: TrackingCommand) {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setError(""); setConflict(false); setNotice("");
    try {
      const url = "/api/rezultatai?" + new URLSearchParams({ cycle, day });
      const response = await fetch(url, { cache: "no-store", ...(cmd && {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cmd),
      }) });
      if (!response.ok) {
        const data = await response.json() as { error?: string };
        setConflict(response.status === 409);
        throw new Error(data.error || "Nepavyko įkelti duomenų.");
      }
      setView(await response.json() as TrackingView);
      return true;
    } catch (cause) {
      setError(cause instanceof Error && !/fetch|JSON|Load failed/i.test(cause.message) ? cause.message : "Ryšys nutrūko. Bandyk dar kartą.");
      return false;
    } finally { lock.current = false; setBusy(false); }
  }
  async function select(cycle: string, day: DayId) {
    if (pending && !window.confirm("Pereiti ir atmesti neišsaugotus lentelės pakeitimus?")) return;
    if (await request(cycle, day)) { setEdits({}); setVisibility({}); setPanel(null); }
  }
  async function saveSheet() {
    if (!pending) return;
    if (await request(view.cycle, view.day, { type:"sheet", cycle:view.cycle, day:view.day, results:Object.values(edits),
      visibility:Object.entries(visibility).map(([movement,hidden]) => ({movement,hidden})) })) {
      setEdits({}); setVisibility({}); setNotice("Pakeitimai išsaugoti.");
    }
  }
  function changeCell(client: Client, movement: string, week: number, value: string) {
    const key = resultKey(client.id,movement,week);
    const before = edits[key]?.before ?? view.sheet.results[key] ?? "";
    setEdits(previous => {
      const next = {...previous};
      if (value === before) delete next[key];
      else next[key] = { client:client.id, movement, week, value, before };
      return next;
    });
    setNotice("");
  }
  const hidden = (id: string) => visibility[id] ?? view.sheet.hidden.includes(id);
  function toggle(id: string) {
    const value = !hidden(id);
    setVisibility(previous => {
      const next = {...previous};
      if (value === view.sheet.hidden.includes(id)) delete next[id]; else next[id] = value;
      return next;
    });
    setNotice("");
  }
  function openClient(client: Client | null) {
    setForm({ value:client ? {...client} : { id:crypto.randomUUID(), name:"", division:division === "all" ? "W" : division, notes:"" }, previous:client });
    setPanel("client"); setError(""); setNotice("");
  }
  async function saveClient() {
    if (!form) return;
    if (await request(view.cycle, view.day, { type:"client", client:form.value, previous:form.previous })) {
      if (!form.previous) {
        setQuery(""); if (division !== "all") setDivision(form.value.division);
        setClientFilter(f => f.selectedOnly ? {...f, ids:[...f.ids, form.value.id]} : f);
      }
      setPanel(null); setNotice(form.previous ? "Kliento duomenys išsaugoti." : "Klientas pridėtas.");
    }
  }
  async function removeClient() {
    const client = form?.previous;
    if (!client || !window.confirm(`Ištrinti klientą „${client.name}“? Bus ištrintos jo pastabos ir visų ciklų rezultatai. Šio veiksmo atšaukti negalima.`)) return;
    if (await request(view.cycle,view.day,{type:"deleteClient",previous:client})) {
      setEdits(current => Object.fromEntries(Object.entries(current).filter(([,edit]) => edit.client !== client.id)));
      setClientFilter(f => ({...f, ids:f.ids.filter(id => id !== client.id)}));
      setForm(null); setPanel(null); setNotice("Klientas ištrintas.");
    }
  }
  function openCycle() {
    const next = shiftDate(view.cycles[0],28);
    setStart(next > studioDate() ? next : studioDate()); setPanel("cycle"); setError(""); setNotice("");
  }
  async function newCycle() {
    if (view.cycles.includes(start)) { setError("Toks ciklas jau yra. Pasirink jį ciklų sąraše."); return; }
    if (await request(view.cycle,view.day,{type:"cycle",start})) {
      setPanel(null); setEdits({}); setVisibility({}); setNotice("Naujas ciklas pradėtas.");
    }
  }
  const selectedIds = new Set(clientFilter.ids);
  const selectedCount = view.clients.filter(c => selectedIds.has(c.id)).length;
  const matches = view.clients.filter(c => (!clientFilter.selectedOnly || selectedIds.has(c.id)) && normalize(c.name).includes(normalize(query.trim())));
  const groups = divisions.filter(group => division === "all" || group === division);
  const visibleCount = matches.filter(c => groups.includes(c.division)).length;
  const managementActions = <div className="track-actions"><button className="secondary" disabled={busy || !!pending} onClick={openCycle}><CalendarDays/>Naujas ciklas</button>
    <button className="primary" disabled={busy} onClick={() => openClient(null)}><UserRoundPlus/>Pridėti klientą</button></div>;
  return <main className={"admin tracker" + (ipad ? " tracker-ipad" : "")} aria-label="Klientų rezultatai">
    {!ipad && <header className="admin-header"><div className="track-width top-line"><img className="admin-logo" src="/movement-lab-white.png" width={1181} height={276} alt="Movement LAB"/>
      <a className="tool-link" href="/"><ArrowLeft/>Administravimas</a></div></header>}
    <div className="track-width">
      {!ipad && <div className="track-title"><div><h1>Klientų rezultatai</h1><p>Keturių savaičių treniruočių žurnalas</p></div>{managementActions}</div>}
      <div className="track-filters">
        <div><span className="track-label">Programa</span><div className="track-days" aria-label="Pasirinkti programą">{days.map(day =>
          <button key={day} aria-pressed={day === view.day} disabled={busy} onClick={() => { if (day !== view.day) void select(view.cycle,day); }}>{day.toUpperCase()}</button>)}</div></div>
        <label className="track-client-search">Klientų paieška<span className="track-search"><Search/><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Ieškoti pagal vardą"/></span></label>
        <button type="button" className="secondary track-client-filter" aria-expanded={panel === "clients"} onClick={() => setPanel(panel === "clients" ? null : "clients")}><Users/>{clientFilter.selectedOnly ? `Tik pasirinkti (${selectedCount})` : "Visi klientai"}</button>
        {ipad && <><label>Savaitė<span className="track-select"><select value={week} onChange={e => setWeek(e.target.value === "all" ? "all" : Number(e.target.value))}>
          <option value="all">Visos savaitės</option>{weeks.map(w => <option key={w} value={w}>{w} savaitė</option>)}</select><ChevronDown/></span></label>
          <button type="button" className="secondary" aria-expanded={showOptions} aria-controls="track-options" onClick={() => setShowOptions(!showOptions)}><Settings2/>Parinktys</button></>}
        <div id="track-options" className="track-options" hidden={ipad && !showOptions}>
          <label className="track-cycle">Ciklas<span className="track-select"><select value={view.cycle} disabled={busy} onChange={e => void select(e.target.value,view.day)}>{view.cycles.map(c => <option key={c} value={c}>{period(c)}</option>)}</select><ChevronDown/></span></label>
          <label>Grupė<span className="track-select"><select value={division} onChange={e => setDivision(e.target.value as typeof division)}><option value="all">Visos grupės</option>{divisions.map(g => <option key={g} value={g}>{groupNames[g]}</option>)}</select><ChevronDown/></span></label>
          <button className="secondary" aria-expanded={panel === "visibility"} disabled={busy} onClick={() => setPanel(panel === "visibility" ? null : "visibility")}><SlidersHorizontal/>Pratimų matomumas</button>
          {ipad && managementActions}
        </div>
        <button type="button" className="secondary track-mode" aria-pressed={ipad} onClick={toggleIpad}><Tablet/>{ipad ? "Įprastas vaizdas" : "iPad režimas"}</button>
      </div>
      {panel && <section className="track-panel">
        <div className="track-panel-title"><h2>{panel === "clients" ? "Rodomi klientai" : panel === "visibility" ? "Rodomi pratimai" : panel === "cycle" ? "Naujas ciklas" : form?.previous ? "Kliento duomenys" : "Naujas klientas"}</h2>
          <button className="icon-btn" aria-label="Uždaryti" disabled={busy} onClick={() => setPanel(null)}><X/></button></div>
        {panel === "clients" && <>
          <div className="track-days client-modes" role="group" aria-label="Klientų rodymas">
            <button type="button" aria-pressed={!clientFilter.selectedOnly} onClick={() => setClientFilter(f => ({...f,selectedOnly:false}))}>Rodyti visus</button>
            <button type="button" aria-pressed={clientFilter.selectedOnly} onClick={() => setClientFilter(f => ({...f,selectedOnly:true}))}>Tik pasirinkti</button>
          </div>
          {clientFilter.selectedOnly && <div className="track-checks client-checks">{divisions.map(g => <fieldset key={g}><legend>{groupNames[g]}</legend>
            {view.clients.filter(c => c.division === g).map(client => <label key={client.id}><input type="checkbox" checked={selectedIds.has(client.id)} onChange={e => {
              const checked = e.target.checked;
              setClientFilter(f => ({...f,ids:checked ? [...f.ids,client.id] : f.ids.filter(id => id !== client.id)}));
            }}/>{client.name}</label>)}</fieldset>)}</div>}
        </>}
        {panel === "visibility" && <><p>Pažymėti pratimai rodomi šio ciklo {view.day.toUpperCase()} lentelėje. Paslėptų pratimų rezultatai išlieka.</p>
          <div className="track-checks">{divisions.map(g => <fieldset disabled={busy} key={g}><legend>{groupNames[g]}</legend>{view.program[g].map(m =>
            <label key={m.id}><input type="checkbox" checked={!hidden(m.id)} onChange={() => toggle(m.id)}/><span><b>{m.code}</b> {m.name}</span></label>)}</fieldset>)}</div></>}
        {panel === "client" && form && <form className="track-form" onSubmit={e => { e.preventDefault(); void saveClient(); }}>
          <label>Vardas<input autoFocus required maxLength={80} value={form.value.name} onChange={e => setForm({...form,value:{...form.value,name:e.target.value}})}/></label>
          <label>Kliento grupė<span className="track-select"><select disabled={!!form.previous} value={form.value.division} onChange={e => setForm({...form,value:{...form.value,division:e.target.value as Division}})}>{divisions.map(g => <option key={g} value={g}>{groupNames[g]}</option>)}</select><ChevronDown/></span></label>
          <label>Pastabos ir tikslai<input maxLength={600} value={form.value.notes} onChange={e => setForm({...form,value:{...form.value,notes:e.target.value}})}/></label>
          <button className="primary" disabled={busy || !form.value.name.trim()}>{form.previous ? <Check/> : <Plus/>}{form.previous ? "Išsaugoti klientą" : "Įtraukti klientą"}</button>
          {form.previous && <button type="button" className="secondary track-delete" disabled={busy} onClick={() => void removeClient()}><Trash2/>Ištrinti klientą</button>}</form>}
        {panel === "cycle" && <><p>Į naują ciklą bus įkeltos dabar administravime išsaugotos A, B ir C programos. Ankstesnius rezultatus galėsi peržiūrėti pasirinkęs jų ciklą.</p>
          <form className="track-form cycle-form" onSubmit={e => { e.preventDefault();void newCycle(); }}><label>Ciklo pradžia<input type="date" required value={start} onChange={e => setStart(e.target.value)}/></label>
          <button className="primary" disabled={busy || !!pending || !start}><Plus/>Sukurti ciklą</button></form></>}
      </section>}
      <div className="track-sheet-title"><h2>{view.program.title}</h2>{ipad && <span className="track-period">{period(view.cycle)}</span>}<span>{view.clients.length ? "Klientų: " + visibleCount : "Klientų dar nėra"}</span></div>
      {clientFilter.selectedOnly && !visibleCount && <p className="track-empty">{selectedCount ? "Pagal šiuos filtrus klientų nerasta." : "Pasirink klientus, kurių rezultatus nori matyti."}</p>}
      {groups.map(g => {
        const rows = matches.filter(c => c.division === g);
        if (clientFilter.selectedOnly && !rows.length) return null;
        const moves = view.program[g].filter(m => !hidden(m.id));
        return <section className={'track-group track-' + g} key={g} aria-label={groupNames[g]}>
          <div className="track-group-title"><h3>{groupNames[g]}</h3><span>{rows.length}</span></div>
          <div className="track-scroll" tabIndex={0} role="region" aria-label={groupNames[g] + " rezultatų lentelė"}><table className={visibleWeeks.length === 1 ? "track-single-week" : undefined}>
            <colgroup><col className="client-col"/></colgroup>{moves.map(m => <colgroup key={m.id}><col span={visibleWeeks.length}/></colgroup>)}
            <thead><tr><th rowSpan={2} className="client-head" scope="col">Klientas</th>{moves.map(m => <th key={m.id} scope="colgroup" colSpan={visibleWeeks.length} data-set={exerciseSet(m.code)} className={"movement-head" + (m.finisher ? " finish-head" : "")}><span>{m.code}</span><strong>{m.name}</strong>{m.dose && <small>{m.dose}</small>}</th>)}</tr>
            <tr>{moves.map(m => <Fragment key={m.id}>{visibleWeeks.map(w => <th key={w} className={w===visibleWeeks[0] ? "week first-week":"week"} scope="col">{w} sav.</th>)}</Fragment>)}</tr></thead>
            <tbody>{rows.map(client => <tr key={client.id}><th className="client-head" scope="row"><button title="Keisti kliento duomenis" onClick={() => openClient(client)}>{client.name}</button>{client.notes && <small>{client.notes}</small>}</th>
              {moves.map(m => <Fragment key={m.id}>{visibleWeeks.map(w => {
                const key = resultKey(client.id,m.id,w);
                return <td key={w} className={w === visibleWeeks[0] ? "first-week":""}><input aria-label={client.name + ", " + m.code + " " + m.name + ", " + w + " savaitė"} disabled={busy} maxLength={64} className={edits[key] ? "edited":""}
                  enterKeyHint={ipad ? "next" : undefined} onKeyDown={ipad ? nextResult : undefined}
                  value={edits[key]?.value ?? view.sheet.results[key] ?? ""} onChange={e => changeCell(client,m.id,w,e.target.value)} /></td>;
              })}</Fragment>)}</tr>)}</tbody>
          </table></div>{!moves.length && <p className="track-empty">Visi šios grupės pratimai paslėpti. Juos gali įjungti pasirinkęs „Pratimų matomumas“.</p>}
          {!rows.length && <p className="track-empty">{query ? "Pagal šią paiešką klientų nerasta." : "Šioje grupėje dar nėra klientų."}</p>}
        </section>;
      })}
      {(!ipad || pending > 0 || busy || error || notice) && <div className="track-save"><div className="track-feedback" role="status">{error || (busy ? "Prašome palaukti…" : pending ? "Yra neišsaugotų pakeitimų." : notice)}
        {conflict && <button className="text-button" onClick={() => void select(view.cycle,view.day)}>Įkelti naujausius duomenis</button>}</div>
        <button className="primary" disabled={!pending || busy} onClick={() => void saveSheet()}><Check/>Išsaugoti pakeitimus</button></div>}
    </div>
  </main>;
}
