"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { clockText, exerciseSet, type Group, type Program } from "../../lib/wod";

function Fit({ children, className = "" }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const target = box.current;
    if (!target) return;
    const fit = () => {
      const text = target.firstElementChild as HTMLElement;
      text.style.fontSize = "";
      const style = getComputedStyle(target);
      const size = parseFloat(style.fontSize);
      const height = target.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (!target.clientWidth || !target.clientHeight || !size) return;
      const fits = () => text.scrollWidth <= text.clientWidth + 1 && text.scrollHeight <= height + 1;
      if (fits()) return;
      let low = 1, high = size;
      for (let i = 0; i < 10; i++) {
        const mid = (low + high) / 2;
        text.style.fontSize = mid + "px";
        if (fits()) low = mid; else high = mid;
      }
      text.style.fontSize = low + "px";
    };
    fit();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", fit);
      return () => window.removeEventListener("resize", fit);
    }
    const observer = new ResizeObserver(fit);
    observer.observe(target);
    return () => observer.disconnect();
  }, [children]);
  return <div ref={box} className={"fit " + className}><div>{children}</div></div>;
}

function Column({ label, group }: { label: "W" | "M"; group: Group }) {
  return <section className={"column column-" + label} aria-label={label + " programa"}>
    <h2 className="column-heading">{label}</h2>
    <div className="exercise-list" style={{ gridTemplateRows: "repeat(" + group.rows.length + ", minmax(0,1fr))" }}>
      {group.rows.map((row, i) => <div key={i} className="exercise" data-set={exerciseSet(row.code)}>
        <Fit className="code">{row.code}</Fit><Fit className="exercise-name">{row.name.replace(/Ring Hold$/, "Ring\u00a0Hold")}</Fit><Fit className="dose">{row.dose}</Fit>
      </div>)}
    </div>
    <h3 className="finisher-heading"><span>3</span> FINISHER</h3>
    <div className="finisher"><Fit>{group.finisher}{group.note && <small>{group.note}</small>}</Fit></div>
  </section>;
}
export function Board({ program, remaining }: { program: Program; remaining: number | null }) {
  const time = remaining === null ? null : clockText(remaining);
  return <div className="frame"><div className="slide" lang="en" aria-label={program.title}>
    <section className="side">
      <h1 className="day-title"><Fit>{program.title}</Fit></h1>
      <h2 className="warm-title">WARM UP</h2>
      <div className="warm-list"><Fit><ol>{program.warmup.map((r, i) =>
        <li key={i}><span>{i + 1}</span><span>{r.name}{r.dose && " " + r.dose}</span></li>)}</ol></Fit></div>
      {time === null ? <div className="clock" aria-label="Programos peržiūra"><span>–:––:––</span></div> : <div className="clock" role="timer" aria-label={time}><span>{time}</span></div>}
    </section>
    <Column label="W" group={program.W} /><Column label="M" group={program.M} />
  </div></div>;
}
