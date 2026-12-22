import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowLeft, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Copy,
  Link2, LogOut, Pencil, Plus, Trash2, Unlink, X
} from "lucide-react";
import { shiftDate, studioDate } from "../lib/tracking";

type Entry = {
  id?: number; revision?: number; coach: string; start: string; end: string;
  cover: string[]; overrides: Record<string, string[]>;
};
type View = { coaches: string[]; viewer: string | null; records: Entry[]; activeLinks?: string[] };
type Task = { type: "links" } | { type: "day"; date: string } | { type: "edit"; item: Entry; date?: string };
type Action = { type: "link" | "revoke"; coach: string } | (Entry & { type: "delete" | "save" });
const months = ["Sausis","Vasaris","Kovas","Balandis","Gegužė","Birželis","Liepa","Rugpjūtis","Rugsėjis","Spalis","Lapkritis","Gruodis"];
const shortMonths = ["Sau","Vas","Kov","Bal","Geg","Bir","Lie","Rgp","Rgs","Spa","Lap","Gru"];
const weekdays = ["Pr","An","Tr","Kt","Pn","Št","Sk"];
const colors = ["#9be9c0","#86c7ff","#d2adff","#ffac9e"];
const min = "2027-01-01", max = "2027-12-31";
const pad = (n: number) => String(n).padStart(2, "0");
const monthOf = (date: string) => Number(date.slice(5,7)) - 1;
const first = (month: number) => "2027-" + pad(month+1) + "-01";
const last = (month: number) => month===11 ? max : shiftDate(first(month+1),-1);
const color = (index: number) => ({"--coach":colors[index]} as CSSProperties);
const onDay = (r: Entry, date: string) => date >= r.start && date <= r.end;
const coverAt = (r: Entry, date: string) => r.overrides[date] ?? r.cover;
const dayName = (date: string) => shortMonths[monthOf(date)].toLowerCase()+". "+Number(date.slice(8));
const caption = (r: Entry) => (dayName(r.start) + (r.end===r.start ? "" : "–" +
  (monthOf(r.start)===monthOf(r.end) ? Number(r.end.slice(8)) : dayName(r.end))) + " d.");
function dates(start: string, end: string) {
  const values: string[] = [];
  if (!start || !end || start < min || end > max) return values;
  for (let d=start; d<=end; d=shiftDate(d,1)) values.push(d);
  return values;
}
function coverText(names: string[]) {
  return names.length ? "Pavaduos " + names.join(", ") : "Pavadavimas nesutartas";
}
function coverRuns(item: Entry) {
  const runs: Entry[] = [];
  for (const date of dates(item.start,item.end)) {
    const prev = runs[runs.length-1], cover = coverAt(item,date);
    if (prev && prev.cover.join()===cover.join()) prev.end=date;
    else runs.push({...item,start:date,end:date,cover});
  }
  return runs;
}

export function Invite() {
  const form = useRef<HTMLFormElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const token = location.hash.slice(1);
    history.replaceState(null,"",location.pathname);
    if (!/^[a-f0-9]{64}$/.test(token)) { setFailed(true); return; }
    form.current!.querySelector("input")!.value = token;
    form.current!.submit();
  }, []);
  return <main className="auth"><form ref={form} method="post" action="/atostogos/kvietimas">
    <img src="/movement-lab-white.png" alt="Movement LAB"/><input type="hidden" name="invite"/>
    <p>{failed ? "Atidaryk visą trenerio nuorodą." : "Atidaromas atostogų kalendorius…"}</p>
  </form></main>;
}

async function request(action?: Action): Promise<View & {invite?: string}> {
  const res = await fetch("/api/atostogos",action ? {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(action)
  } : {cache:"no-store"});
  if (res.status===401 || res.status===403) {
    if (res.status===401) location.reload();
    throw new Error("Nėra prieigos. Prisijunk iš naujo.");
  }
  const value = await res.json();
  if (!res.ok) throw new Error(value.error || "Nepavyko išsaugoti.");
  return value;
}

function Modal({title, close, children, busy}: {title:string;close:()=>void;children:ReactNode;busy:boolean}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el=ref.current!;
    el.showModal();
    return () => el.close();
  },[]);
  return <dialog className="vac-dialog" ref={ref} aria-labelledby="vac-title" onCancel={e=>{ e.preventDefault(); if (!busy) close(); }}>
    <div className="vac-dialog-head"><h2 id="vac-title">{title}</h2>
      <button className="vac-icon" type="button" disabled={busy} onClick={close} aria-label="Uždaryti"><X/></button>
    </div>{children}
  </dialog>;
}

function Choices({names, value, update}: {names:string[]; value:string[]; update:(next:string[])=>void}) {
  return <div className="vac-choices">{names.map(name=><button type="button" key={name}
    aria-pressed={value.includes(name)} onClick={()=>update(names.filter(n=>n===name ? !value.includes(n) : value.includes(n)))}>
    {value.includes(name) && <Check/>}{name}</button>)}</div>;
}

function Editor({view, item, date, close, save, busy, error}: {
  view: View; item:Entry; date?:string; close:()=>void; save:(cmd:Action)=>void; busy:boolean; error:string;
}) {
  const [draft, setDraft] = useState(item);
  const [confirm,setConfirm] = useState(false);
  const selectedDay = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    selectedDay.current?.scrollIntoView({block:"nearest"});
  },[date]);
  const {start,end,coach,cover,overrides} = draft;
  const days = dates(start,end), options = view.coaches.filter(n=>n!==coach);
  const exceptions = Object.fromEntries(Object.entries(overrides).filter(([d])=>onDay(draft,d)));
  const multiple = days.length>1;
  const patch = (data:Partial<Entry>)=>setDraft({...draft,...data});
  const changeDay = (d:string,names:string[])=>{
    const next = {...overrides};
    if (names.join()===cover.join()) delete next[d]; else next[d]=names;
    patch({overrides:next});
  };
  const problem = (() => {
    if (!days.length) return "Pasirink tinkamą 2027 metų laikotarpį.";
    for (const other of view.records) {
      if (other.id===item.id || other.end<start || other.start>end) continue;
      if (other.coach===coach) return coach+" jau pažymėjo atostogas "+caption(other)+" Redaguok esamą įrašą.";
      for (const day of days) {
        if (!onDay(other,day)) continue;
        if (coverAt(draft,day).includes(other.coach)) return dayName(day)+" d. "+other.coach+" atostogauja. Pakeisk šios dienos pavadavimą.";
        if (coverAt(other,day).includes(coach)) return dayName(day)+" d. "+coach+" jau paskirtas pavaduoti ("+other.coach+"). Pirmiausia pakeiskite pavadavimą.";
      }
    }
    return "";
  })();
  return <Modal title={item.id ? "Redaguoti atostogas" : "Žymėti atostogas"} close={close} busy={busy}>
    <form onSubmit={e=>{e.preventDefault(); if (!busy && !problem && !confirm) save({...draft, type:"save",
      cover:multiple ? cover : coverAt(draft,start), overrides:multiple ? exceptions : {}});}}>
      <fieldset disabled={busy}>
        {item.id || view.viewer ? <div className="vac-person" style={color(view.coaches.indexOf(coach))}><b>{coach[0]}</b>{coach}</div> :
          <label>Atostogaus<select value={coach} onChange={e=>patch({coach:e.target.value,cover:[],overrides:{}})}>
            {view.coaches.map(n=><option key={n}>{n}</option>)}</select></label>}
        <div className="vac-range">
          <label>Nuo<input required type="date" min={min} max={max} value={start} onChange={e=>{
            const next=e.target.value; patch({start:next,end:next && (start===end || !end || end<next) ? next : end});
          }}/></label>
          <label>Iki (imtinai)<input required type="date" min={start || min} max={max} value={end} onChange={e=>patch({end:e.target.value})}/></label>
        </div>
        <div className="vac-subtitle">Kas pavaduos?</div>
        <p>Pasirink vieną ar kelis trenerius. Jei dar nesusitarėte, palik tuščią.</p>
        <Choices names={options} value={multiple ? cover : coverAt(draft,start)} update={names=>{
          if (multiple) patch({cover:names});
          else { const next={...overrides}; delete next[start]; patch({cover:names,overrides:next}); }
        }}/>
        {multiple && <details className="vac-daily" open={!!date || !!Object.keys(item.overrides).length}>
          <summary><ChevronDown/>Pavadavimas pagal dienas{Object.keys(exceptions).length>0 && " ("+Object.keys(exceptions).length+")"}</summary>
          <div className="vac-scroll">{days.map(d=><div key={d} className="vac-daily-line" ref={d===date ? selectedDay : null} data-selected={d===date} role="group" aria-label={d}>
            <div><time dateTime={d}>{dayName(d)} d.</time>{overrides[d] && <button type="button" onClick={()=>changeDay(d,cover)}>Atkurti</button>}</div>
            <Choices names={options} value={coverAt(draft,d)} update={names=>changeDay(d,names)}/>
          </div>)}</div>
        </details>}
        {problem && <p className="vac-error" role="alert">{problem}</p>}
        {error && <p className="vac-error" role="alert">{error}</p>}
        {confirm ? <div className="vac-confirm"><strong>Pašalinti šias atostogas?</strong><div className="vac-actions">
          <button type="button" className="secondary" onClick={()=>setConfirm(false)}>Ne</button>
          <button type="button" className="secondary vac-red" onClick={()=>save({...item,type:"delete"})}>Taip, pašalinti</button></div></div> :
          <div className="vac-actions">
            {item.id && <button className="vac-icon vac-red" type="button" aria-label="Pašalinti atostogas" onClick={()=>setConfirm(true)}><Trash2/></button>}
            <button type="button" className="secondary" onClick={close}>Atšaukti</button>
            <button type="submit" className="primary" disabled={!!problem}>{busy ? "Saugoma…" : "Išsaugoti"}</button>
          </div>}
      </fieldset>
    </form>
  </Modal>;
}

export default function Vacations({initial}: {initial:View}) {
  const today=studioDate();
  const [view,setView] = useState(initial);
  const [month,setMonth] = useState(today<min ? 0 : today>max ? 11 : monthOf(today));
  const [filter,setFilter] = useState("");
  const [task,setTask] = useState<Task|null>(null);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);
  const [link,setLink] = useState<{name:string;url:string;copied:boolean}|null>(null);
  const [revoke,setRevoke] = useState("");
  const {coaches, viewer, records} = view;
  const start = first(month), end = last(month);
  const shown = records.filter(r=>!filter || filter===r.coach);
  const leading = (new Date(start+"T12:00Z").getUTCDay()+6)%7;
  const cellCount = Math.ceil((leading+Number(end.slice(8)))/7)*7;
  const at = (date:string) => records.filter(r=>onDay(r,date));
  const canEdit = (r:Entry)=>!viewer || viewer===r.coach;
  const open = (next: Task|null)=>{
    setError(""); setNotice(""); setTask(next); setLink(null); setRevoke("");
  };
  const create = (d: string = today>=start && today<=end ? today : start) => {
    const available=coaches.filter(name=>!at(d).some(r=>r.coach===name || coverAt(r,d).includes(name)));
    const coach=viewer || (available.includes(filter) && filter) || available[0] || coaches[0];
    open({type:"edit",item:{coach,start:d,end:d,cover:[],overrides:{}}});
  };
  useEffect(()=>{
    if (task) return;
    let live=true;
    async function refresh() {
      if (document.hidden) return;
      try {
        const result=await request();
        if (live) {setView(result); setError("");}
      } catch { if(live) setError("Nepavyko atnaujinti kalendoriaus. Patikrink ryšį."); }
    }
    const timer=setInterval(refresh,30000);
    window.addEventListener("focus",refresh);
    void refresh();
    return ()=>{live=false;clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[task]);
  useEffect(()=>{
    if (!notice) return;
    const t=setTimeout(()=>setNotice(""),3200);
    return ()=>clearTimeout(t);
  },[notice]);

  async function save(action:Action) {
    if (busy) return;
    setBusy(true);setError("");setLink(null);
    try {
      const {invite,...result}=await request(action);
      setView(result);
      if (invite) {
        const url=location.origin+"/atostogos/kvietimas#"+invite;
        let copied=false;
        try { await navigator.clipboard.writeText(url); copied=true; } catch { /* The field also allows manual copying. */ }
        setLink({name:action.coach,url,copied});
      } else if (action.type==="revoke") {
        setRevoke(""); setNotice("Nuoroda panaikinta.");
      } else {
        if (action.type==="save") {
          setMonth(monthOf(action.start));
          if (filter && filter!==action.coach) setFilter("");
        }
        open(null); setNotice(action.type==="delete" ? "Atostogos pašalintos." : "Atostogos išsaugotos.");
      }
    } catch (e) {setError(e instanceof Error && !(e instanceof TypeError) ? e.message : "Nepavyko išsaugoti. Patikrink ryšį ir bandyk dar kartą.");}
    finally {setBusy(false);}
  }
  function entry(r:Entry, day?:string) {
    const runs=day ? [{...r,cover:coverAt(r,day)}] : coverRuns(r);
    const contents=<>
      <span className="vac-entry-top"><i/>{r.coach}{canEdit(r)&&<Pencil/>}</span>
      {!day && <strong>{caption(r)}</strong>}
      {runs.map(run=><span className={run.cover.length?"":"vac-warn"} key={run.start}>
        {runs.length>1 ? caption(run)+" · " : ""}{coverText(run.cover)}
      </span>)}
    </>;
    const style=color(coaches.indexOf(r.coach));
    return canEdit(r) ? <button className="vac-entry" style={style} key={r.id} onClick={()=>open({type:"edit",item:r,date:day})}>{contents}</button>
      : <div className="vac-entry" style={style} key={r.id}>{contents}</div>;
  }
  return <main className="vac">
    <header className="admin-header"><div className="vac-width top-line">
      <img className="admin-logo" src="/movement-lab-white.png" width={1181} height={276} alt="Movement LAB"/>
      <nav className="admin-links" aria-label="Navigacija">
        {viewer ? <b>{viewer}</b> : <a className="tool-link" href="/"><ArrowLeft/>Administravimas</a>}
        <form action="/atsijungti" method="post"><button type="submit" className="tool-link" aria-label="Atsijungti"><LogOut/><span>Atsijungti</span></button></form>
      </nav>
    </div></header>
    <div className="vac-width">
      <div className="vac-head">
        <h1>Atostogos <span>2027</span></h1>
        <div className="vac-tools">
          {!viewer && <button className="secondary" onClick={()=>open({type:"links"})}><Link2/>Trenerių nuorodos</button>}
          <button className="primary" onClick={()=>create()}><Plus/>Žymėti atostogas</button>
        </div>
      </div>
      <nav className="vac-months" aria-label="Mėnesiai">
        {months.map((name,i)=><button key={name} aria-label={name} title={name} aria-pressed={i===month}
          onClick={()=>setMonth(i)}>{shortMonths[i]}
          {shown.some(r=>r.start<=last(i) && r.end>=first(i)) && <i/>}
        </button>)}
      </nav>
      <div className="vac-layout">
        <section className="vac-calendar vac-box" aria-label="Kalendorius">
          <div className="vac-cal-head">
            <h2 aria-live="polite">{months[month]}</h2>
            <div className="vac-arrows">
              <button className="vac-icon" aria-label="Ankstesnis mėnuo" disabled={month===0} onClick={()=>setMonth(month-1)}><ChevronLeft/></button>
              <button className="vac-icon" aria-label="Kitas mėnuo" disabled={month===11} onClick={()=>setMonth(month+1)}><ChevronRight/></button>
            </div>
          </div>
          <div className="vac-grid">
            {weekdays.map(d=><span className="vac-week" key={d}>{d}</span>)}
            {Array.from({length:cellCount},(_,i)=>{
              const d=shiftDate(start,i-leading);
              if (d<start || d>end) return <span className="vac-blank" aria-hidden="true" key={d}/>;
              const all=at(d), list=all.filter(r=>!filter || filter===r.coach);
              const label=list.map(r=>r.coach+" · "+coverText(coverAt(r,d))).join(", ");
              return <button key={d} className="vac-day" aria-current={d===today?"date":undefined} aria-label={d+(label?" · "+label:"")}
                title={label || "Žymėti atostogas"} onClick={()=>all.length ? open({type:"day",date:d}) : create(d)}>
                <span>{Number(d.slice(8))}</span>
                <span className="vac-labels">{list.map(r=>
                  <span key={r.id} style={color(coaches.indexOf(r.coach))}>{r.coach[0]}<span>{r.coach.slice(1)}</span>
                    {!coverAt(r,d).length && <i/>}</span>
                )}</span>
              </button>;
            })}
          </div>
          <div className="vac-hint">{filter ? <button onClick={()=>setFilter("")}>{filter} <X/></button> :
            <span>Pasirink dieną kalendoriuje.</span>}<span><i/>Pavadavimas nesutartas</span></div>
        </section>
        <aside>
          <section className="vac-box vac-team">
            <div><h2>Komanda</h2><span>Dienos per metus</span></div>
            {coaches.map((name,i)=>{
              const count=records.filter(r=>r.coach===name).reduce((sum,r)=>sum+dates(r.start,r.end).length,0);
              return <button style={color(i)} key={name} aria-pressed={filter===name}
                onClick={()=>setFilter(filter===name?"":name)} title={"Filtruoti pagal trenerį · "+name}>
                <span className="vac-person"><b>{name[0]}</b>{name}</span><span>{count} d.</span>
              </button>;
            })}
          </section>
          <section className="vac-box vac-list">
            <h2>Metų planas</h2>
            {!shown.length ? <div className="vac-empty"><CalendarDays/><p>{filter ? "Šis treneris dar nepažymėjo atostogų." : "Atostogų dar nepažymėta."}</p></div> :
              <div>{shown.map(r=>entry(r))}</div>}
          </section>
        </aside>
      </div>
      {error && !task && <p className="vac-error" role="alert">{error}</p>}
      {notice && !task && <div className="toast" role="status">{notice}</div>}
    </div>
    {task?.type==="edit" && <Editor {...task} view={view} close={()=>open(null)} busy={busy} save={save} error={error}/>}
    {task?.type==="day" && <Modal title={"2027 m. "+dayName(task.date)+" d."} close={()=>open(null)} busy={false}>
      <div className="vac-list">{at(task.date).map(r=>entry(r,task.date))}</div>
      {(!viewer || !at(task.date).some(r=>r.coach===viewer)) && <div className="vac-actions">
        <button className="primary" onClick={()=>create(task.date)}><Plus/>Žymėti atostogas</button>
      </div>}
    </Modal>}
    {task?.type==="links" && !viewer && <Modal title="Trenerių nuorodos" close={()=>open(null)} busy={busy}>
      <p>Kiekvienam treneriui nusiųsk jo asmeninę nuorodą. Ją turintis žmogus matys visų planus ir galės keisti tik to trenerio atostogas.</p>
      {coaches.map((name,i)=><div className="vac-link-row" key={name}>
        <span className="vac-person" style={color(i)}><b>{name[0]}</b>{name}</span>
        <button disabled={busy} className="secondary" onClick={()=>{setRevoke("");void save({type:"link",coach:name});}}><Copy/>Kopijuoti</button>
        {view.activeLinks?.includes(name) && <button disabled={busy} className="vac-icon vac-red" aria-label={"Panaikinti nuorodą · "+name}
          title="Panaikinti nuorodą" onClick={()=>{setLink(null);setRevoke(name);}}><Unlink/></button>}
      </div>)}
      {link && <label className="vac-link">{link.name} · {link.copied?"nuoroda nukopijuota":"nukopijuok šią nuorodą"}
        <input readOnly value={link.url} onFocus={e=>e.target.select()} onClick={e=>e.currentTarget.select()}/></label>}
      {revoke && <div className="vac-confirm"><strong>{revoke} · panaikinti nuorodą ir užbaigti prisijungimus?</strong>
        <div className="vac-actions"><button className="secondary" onClick={()=>setRevoke("")}>Atšaukti</button>
          <button disabled={busy} className="secondary vac-red" onClick={()=>void save({type:"revoke",coach:revoke})}>Panaikinti</button></div></div>}
      {error && <p className="vac-error" role="alert">{error}</p>}
      {notice && !link && !revoke && <p role="status">{notice}</p>}
    </Modal>}
  </main>;
}
