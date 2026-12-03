import { z } from "zod";
import { days, type DayId, type Snapshot } from "./wod";

export const divisions = ["W", "M"] as const;
export type Division = typeof divisions[number];
export const groupNames = { W: "Moterys", M: "Vyrai" };
export const weeks = [1, 2, 3, 4] as const;
export type Client = { id: string; name: string; division: Division; notes: string };
export type Movement = { id: string; code: string; name: string; dose: string; finisher?: boolean };
export type CycleProgram = { title: string; W: Movement[]; M: Movement[] };
export type CyclePrograms = Record<DayId, CycleProgram>;
export type Sheet = { results: Record<string, string>; hidden: string[] };
export type TrackingView = {
  cycles: string[]; cycle: string; day: DayId; program: CycleProgram; clients: Client[]; sheet: Sheet;
};
export function buildCycle(state: Snapshot): CyclePrograms {
  function movements(day: DayId, division: Division): Movement[] {
    const group = state.programs[day].value[division];
    const rows: Movement[] = group.rows.map((row, i) => ({ ...row, id: division + i }));
    if (group.finisher.trim()) rows.push({ id: division + "F", code: "FINISHER", name: group.finisher, dose: group.note, finisher: true });
    return rows;
  }
  return Object.fromEntries(days.map(day => [day, {
    title: state.programs[day].value.title, W: movements(day, "W"), M: movements(day, "M"),
  }])) as CyclePrograms;
}
export function shiftDate(date: string, daysToAdd: number) {
  const utc = new Date(date + "T12:00:00Z");
  utc.setUTCDate(utc.getUTCDate() + daysToAdd);
  return utc.toISOString().slice(0, 10);
}
export function period(start: string) { return start + " – " + shiftDate(start, 27); }
export function studioDate(at = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Vilnius", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-");
}
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(date => {
  const time = Date.parse(date + "T12:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
});
const client = z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(80), division: z.enum(divisions), notes: z.string().max(600) });
const movement = z.string().regex(/^[WM](?:\d{1,2}|F)$/);
const result = z.object({ client: z.string().uuid(), movement, week: z.number().int().min(1).max(4), value: z.string().trim().max(64), before: z.string().max(64) });
const visibility = z.object({ movement, hidden: z.boolean() });
export type ResultEdit = z.infer<typeof result>;
export type VisibilityEdit = z.infer<typeof visibility>;
export const resultKey = (clientId: string, movementId: string, week: number) => [clientId, movementId, week].join("/");
export const trackingCommand = z.discriminatedUnion("type", [
  z.object({ type: z.literal("cycle"), start: dateSchema }),
  z.object({ type: z.literal("client"), client, previous: client.nullable() }),
  z.object({ type: z.literal("deleteClient"), previous: client }),
  z.object({ type: z.literal("sheet"), cycle: dateSchema, day: z.enum(days), results: z.array(result).max(10000), visibility: z.array(visibility).max(24) }),
]);
export type TrackingCommand = z.infer<typeof trackingCommand>;
