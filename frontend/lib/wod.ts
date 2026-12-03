import { z } from "zod";


export const days = ["a", "b", "c"] as const;
export type DayId = typeof days[number];
const line = (max: number) => z.string().trim().min(1).max(max);
const exercise = z.object({ name: line(100), dose: z.string().trim().max(35) });
const group = z.object({
  rows: z.array(exercise.extend({ code: line(8) })).min(1).max(10),
  finisher: z.string().max(450), note: z.string().max(100),
});
export const warmupSchema = z.array(exercise).min(1).max(12);
export const daySchema = z.object({ title: line(32), W: group, M: group });
export type Warmup = z.infer<typeof warmupSchema>;
export type DayProgram = z.infer<typeof daySchema>;
export type Program = DayProgram & { warmup: Warmup };
export type Group = Program["W"];
export type Screen = { day: DayId; remaining: number; endsAt: number | null; paused?: boolean };
export type Version<T> = { revision: number; value: T };
export type Plan = { id: number; date: string | null };
export type ScheduledPlan = { planId: number; date: string };
export type Snapshot = { programs: Record<DayId, Version<Program>>; warmup: Version<Warmup>; screen: Version<Screen>; now: number;
  plans: Plan[]; planId: number; liveId: number; liveTitle: string; scheduledTV: ScheduledPlan | null; tvSchedule: ScheduledPlan[] };
export type TVSnapshot = { programs: Record<DayId, Program>; screen: Screen; screenRevision: number; now: number };
export const hour = 3600_000;
export function initialState(): Snapshot {
  function emptyDay(id: DayId): Version<Program> {
    return {revision: 0, value: {title: id.toUpperCase(), W: {rows: [], finisher: "", note: ""}, M: {rows: [], finisher: "", note: ""}, warmup: []}};
  }
  return {
    programs: {a: emptyDay("a"), b: emptyDay("b"), c: emptyDay("c")},
    warmup: { revision: 0, value: [] },
    screen: { revision: 0, value: { day: "a", remaining: hour, endsAt: null } }, now: 0,
    plans: [], planId: 1, liveId: 1, liveTitle: "", scheduledTV: null, tvSchedule: [],
  };
}
export function exerciseSet(code: string) {
  return code.trim().match(/^\d+/)?.[0];
}
export function sameWarmup(a: Warmup, b: Warmup) {
  return a.length === b.length && a.every((row, i) => row.name === b[i].name && row.dose === b[i].dose);
}
export function timeLeft(screen: Screen, now: number) {
  return Math.max(0, screen.endsAt === null ? screen.remaining : Math.min(screen.remaining, screen.endsAt - now));
}
export function clockText(ms: number) {
  const sec = Math.ceil(ms / 1000);
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
    .map((n, i) => i ? String(n).padStart(2, "0") : String(n)).join(":");
}
const revision = z.number().int().min(0);
export const commandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("createPlan"), date: z.string(), key: z.string().uuid(), autoTV: z.boolean().optional(),
    dayEdit: z.object({day:z.enum(days), revision, value:daySchema}).optional(),
    warmupEdit: z.object({revision, value:warmupSchema}).optional() }),
  z.object({ type: z.literal("datePlan"), date: z.string(), previous: z.string().nullable() }),
  z.object({ type: z.literal("schedulePlan"), date: z.string() }),
  z.object({ type: z.literal("save"), day: z.enum(days), revision, value: daySchema.extend({ warmup: warmupSchema.optional() }) }),
  z.object({ type: z.literal("warmup"), revision, value: warmupSchema }),
  z.object({ type: z.literal("day"), day: z.enum(days), revision }),
  z.object({ type: z.enum(["start", "pause", "reset"]), revision }),
]);
export type Command = z.infer<typeof commandSchema>;
