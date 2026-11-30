// The Planner's slots (30 Nov 2026, Lou Canava's feedback): a task can sit in the grid more than
// once. Its own start and end dates are its first slot ("main", in Vikunja, as before); more slots
// ("extra") and a weekly repeat ("rule": every Monday 18:00–19:00, with one-week changes) live in
// the account's settings (frontend_settings.tasks_planner). Each slot can be ticked done for its
// day without completing the task. Pure functions, tested without a browser.
import type { VikunjaTask } from '../types';
import { hasDate } from './dates';

export type Slot = { id: string; s: string; e: string };
/** Weekly repeat: weekdays 0 = Monday … 6 = Sunday, from a time, for `min` minutes. */
export type Rule = {
	days: number[];
	start: string; // 'HH:MM'
	min: number;
	from: string; // 'YYYY-MM-DD', the first day it can happen
	until?: string; // 'YYYY-MM-DD', the last day it can happen
	skip?: Record<string, true>; // a day taken off
	moved?: Record<string, { s: string; e: string }>; // a day changed for that week only
	main?: true; // made from the task's own slot, which it then replaces in the grid
};
export type PlannerData = {
	slots: Record<string, Slot[]>;
	rules: Record<string, Rule>;
	/** Slots ticked done: occurrence key → the day it was for (kept 90 days). */
	done: Record<string, string>;
};
export const emptyPlanner = (): PlannerData => ({ slots: {}, rules: {}, done: {} });

export type Occurrence = {
	task: VikunjaTask;
	kind: 'main' | 'extra' | 'rule';
	/** Unique and stable: the key of its done tick too. */
	key: string;
	slotId?: string;
	day?: string; // rule: the day of the occurrence (as planned by the rule)
	start: Date;
	end: Date;
	done: boolean;
};

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const weekday = (d: Date) => (d.getDay() + 6) % 7;
export const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const atTime = (day: Date, t: string) => {
	const [h, m] = t.split(':').map(Number);
	const d = new Date(day);
	d.setHours(h || 0, m || 0, 0, 0);
	return d;
};
export const isPlanned = (t: VikunjaTask) => hasDate(t.start_date) && hasDate(t.end_date) && Date.parse(t.end_date!) > Date.parse(t.start_date!);

export const mainKey = (t: VikunjaTask) => `${t.id}:m:${t.start_date}`;
export const extraKey = (taskId: number, slotId: string) => `${taskId}:x:${slotId}`;
export const ruleKey = (taskId: number, day: string) => `${taskId}:r:${day}`;

/** Every slot of these tasks between `from` (included) and `to` (excluded). */
export function occurrences(tasks: VikunjaTask[], data: PlannerData, from: Date, to: Date): Occurrence[] {
	const out: Occurrence[] = [];
	const a = from.getTime();
	const b = to.getTime();
	const inRange = (s: Date, e: Date) => e.getTime() > a && s.getTime() < b;
	for (const t of tasks) {
		const rule = data.rules[String(t.id)];
		if (isPlanned(t) && !rule?.main) {
			const s = new Date(Date.parse(t.start_date!));
			const e = new Date(Date.parse(t.end_date!));
			if (inRange(s, e)) out.push({ task: t, kind: 'main', key: mainKey(t), start: s, end: e, done: !!data.done[mainKey(t)] });
		}
		for (const sl of data.slots[String(t.id)] ?? []) {
			const s = new Date(sl.s);
			const e = new Date(sl.e);
			const k = extraKey(t.id, sl.id);
			if (inRange(s, e)) out.push({ task: t, kind: 'extra', key: k, slotId: sl.id, start: s, end: e, done: !!data.done[k] });
		}
		if (rule && !t.done) {
			// Each day of the range, and a week either side: one week's change can move it to another day.
			const first = new Date(from);
			first.setDate(first.getDate() - 7);
			const last = new Date(to);
			last.setDate(last.getDate() + 7);
			for (let d = first; d < last; d.setDate(d.getDate() + 1)) {
				const day = ymd(d);
				if (!rule.days.includes(weekday(d)) || day < rule.from || (rule.until && day > rule.until) || rule.skip?.[day]) continue;
				const mv = rule.moved?.[day];
				const s = mv ? new Date(mv.s) : atTime(d, rule.start);
				const e = mv ? new Date(mv.e) : new Date(s.getTime() + rule.min * 60_000);
				if (!inRange(s, e)) continue;
				const k = ruleKey(t.id, day);
				out.push({ task: t, kind: 'rule', key: k, day, start: s, end: e, done: !!data.done[k] });
			}
		}
	}
	return out;
}

/** True when the task has any slot in the grid (to add another one rather than move it). */
export function hasSlot(t: VikunjaTask, data: PlannerData): boolean {
	return isPlanned(t) || !!data.rules[String(t.id)] || (data.slots[String(t.id)]?.length ?? 0) > 0;
}

/** A new rule from one slot: every week on that weekday (or the days chosen), same time and length. */
export function ruleFrom(start: Date, end: Date, days?: number[], until?: string, main?: boolean): Rule {
	// From the Monday of that week: the other days chosen show this week too.
	const monday = new Date(start);
	monday.setDate(monday.getDate() - weekday(monday));
	return { ...(main ? { main: true as const } : {}), days: days?.length ? [...new Set(days)].sort() : [weekday(start)], start: hhmm(start), min: Math.max(15, Math.round((end.getTime() - start.getTime()) / 60_000)), from: ymd(monday), ...(until ? { until } : {}) };
}

/** One occurrence moved or resized, for every week: the rule's time, length and weekday follow. */
export function moveRuleAll(rule: Rule, day: string, start: Date, end: Date): Rule {
	const was = weekday(new Date(`${day}T12:00:00`));
	const now = weekday(start);
	const days = was === now ? rule.days : [...new Set(rule.days.map((x) => (x === was ? now : x)))].sort();
	const moved = { ...(rule.moved ?? {}) };
	delete moved[day];
	return { ...rule, days, start: hhmm(start), min: Math.max(15, Math.round((end.getTime() - start.getTime()) / 60_000)), moved };
}

/** Done ticks older than 90 days go; so do changes for weeks long past (the settings stay small). */
export function tidy(data: PlannerData, now = new Date()): PlannerData {
	const old = new Date(now);
	old.setDate(old.getDate() - 90);
	const cut = ymd(old);
	const done = Object.fromEntries(Object.entries(data.done).filter(([, d]) => d >= cut));
	const rules: Record<string, Rule> = {};
	for (const [id, r] of Object.entries(data.rules)) {
		const skip = Object.fromEntries(Object.entries(r.skip ?? {}).filter(([d]) => d >= cut));
		const moved = Object.fromEntries(Object.entries(r.moved ?? {}).filter(([d]) => d >= cut));
		rules[id] = { ...r, skip, moved };
	}
	const slots: Record<string, Slot[]> = {};
	for (const [id, l] of Object.entries(data.slots)) {
		const kept = l.filter((s) => s.e.slice(0, 10) >= cut);
		if (kept.length) slots[id] = kept;
	}
	return { slots, rules, done };
}

/** A stored value, checked (anything unexpected is dropped, never trusted blindly). */
export function readPlanner(v: unknown): PlannerData {
	const d = emptyPlanner();
	if (!v || typeof v !== 'object') return d;
	const o = v as Record<string, unknown>;
	const isIso = (x: unknown): x is string => typeof x === 'string' && !Number.isNaN(Date.parse(x));
	const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
	if (o.slots && typeof o.slots === 'object')
		for (const [id, l] of Object.entries(o.slots as Record<string, unknown>))
			if (Array.isArray(l)) {
				const ok = l.filter((s): s is Slot => !!s && typeof s === 'object' && typeof (s as Slot).id === 'string' && isIso((s as Slot).s) && isIso((s as Slot).e));
				if (ok.length) d.slots[id] = ok;
			}
	if (o.rules && typeof o.rules === 'object')
		for (const [id, r] of Object.entries(o.rules as Record<string, unknown>)) {
			const x = r as Rule;
			if (!x || !Array.isArray(x.days) || typeof x.start !== 'string' || !/^\d{2}:\d{2}$/.test(x.start) || typeof x.min !== 'number' || !isDay(x.from)) continue;
			d.rules[id] = {
				days: x.days.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6),
				start: x.start,
				min: Math.max(15, Math.min(24 * 60, x.min)),
				from: x.from,
				...(isDay(x.until) ? { until: x.until } : {}),
				...(x.main === true ? { main: true as const } : {}),
				skip: Object.fromEntries(Object.entries(x.skip ?? {}).filter(([k]) => isDay(k)).map(([k]) => [k, true as const])),
				moved: Object.fromEntries(Object.entries(x.moved ?? {}).filter(([k, m]) => isDay(k) && m && isIso(m.s) && isIso(m.e)))
			};
		}
	if (o.done && typeof o.done === 'object') for (const [k, v2] of Object.entries(o.done as Record<string, unknown>)) if (isDay(v2)) d.done[k] = v2;
	return d;
}
