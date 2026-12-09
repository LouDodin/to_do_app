// Automatic planning of a day (9 Dec 2026, Lou: "automate the planification of tasks"). Pure: from the
// plannable tasks (utils/reviews.ts plannable), a proposed list for one day that fits the time given,
// most pressing first, each with why it was chosen. Nothing changes until the proposal is applied
// (components/AutoPlanDialog.svelte puts the "today" label, like the moon on Tomorrow).
import type { VikunjaTask } from '../types';
import { hasDate } from './dates';
import { isOngoing, isTonight } from './context';

export interface PlanItem {
	t: VikunjaTask;
	minutes: number;
	score: number;
	why: string[];
	/** Must be done that day (overdue or due that day): kept even beyond the time given. */
	must: boolean;
	/** Within the time given (or a must). */
	fits: boolean;
}

const names = (t: VikunjaTask) => (t.labels ?? []).map((l) => l.title.trim().toLowerCase());

/** Minutes a task takes, from its duration label ("<15", "<30", "<60", ">60", "1h-2h", "45min"); 30 by default. */
export function minutesOf(t: VikunjaTask): number {
	for (const n of names(t)) {
		let m: RegExpMatchArray | null;
		if ((m = n.match(/^<\s*(\d+)$/))) return Math.max(10, Math.round(+m[1] * 0.75));
		if ((m = n.match(/^>\s*(\d+)$/))) return Math.round(+m[1] * 1.5);
		if ((m = n.match(/^(\d+)h\s*-\s*(\d+)h$/))) return Math.round(((+m[1] + +m[2]) / 2) * 60);
		if ((m = n.match(/^(\d+)\s*min$/))) return +m[1];
		if ((m = n.match(/^(\d+)\s*h$/))) return +m[1] * 60;
	}
	return 30;
}

const dayStart = (d: Date) => {
	const x = new Date(d);
	x.setHours(0, 0, 0, 0);
	return x.getTime();
};

/**
 * day: the day to plan (any time of it). budget: minutes of work available. planned: task ids the Night
 * shift planned for that day (Morning data), they come first after what is due.
 */
export function planFor(tasks: VikunjaTask[], day: Date, budget: number, planned: number[] = []): PlanItem[] {
	const d0 = dayStart(day);
	const d1 = d0 + 86_400_000;
	const plannedSet = new Set(planned);
	const items: PlanItem[] = [];
	for (const t of tasks) {
		if (t.done) continue;
		const n = names(t);
		if (n.includes('to-review')) continue; // done by Claude, waits for the review on Home
		const why: string[] = [];
		let score = 0;
		let must = false;
		if (hasDate(t.start_date) && Date.parse(t.start_date!) >= d1) continue; // starts later
		if (hasDate(t.due_date)) {
			const due = Date.parse(t.due_date!);
			if (due < d0) ((score += 100), (must = true), why.push('overdue'));
			else if (due < d1) ((score += 85), (must = true), why.push('due that day'));
			else if (due < d1 + 86_400_000) ((score += 45), why.push('due the day after'));
			else if (due < d0 + 7 * 86_400_000) ((score += 20), why.push('due this week'));
		}
		if (n.includes('today')) ((score += 60), why.push('on the list already'));
		if (plannedSet.has(t.id)) ((score += 55), why.push('planned by the night'));
		if (n.includes('p1') || n.includes('last-day') || n.includes('overdue')) ((score += 40), why.push('red'));
		if (isOngoing(t)) ((score += 35), why.push('ongoing'));
		if (n.includes('week')) ((score += 25), why.push("on the week's list"));
		if (n.includes('to-chase')) ((score += 30), why.push('to chase'));
		if (isTonight(t)) ((score += 10), why.push('given to the night'));
		if (n.includes('next-action')) ((score += 15), why.push('next action'));
		if (t.priority) score += Math.min(5, t.priority) * 6;
		// Nothing says it is for now (being given to the night is not enough): left for the reviews.
		if (!why.filter((w) => w !== 'given to the night').length && !t.priority) continue;
		const minutes = minutesOf(t);
		// Quick ones go up a little: more done, less waiting.
		if (minutes <= 15) score += 6;
		items.push({ t, minutes, score, why, must, fits: false });
	}
	items.sort((a, b) => Number(b.must) - Number(a.must) || b.score - a.score || a.minutes - b.minutes || a.t.id - b.t.id);
	let used = 0;
	for (const it of items) {
		if (it.must || used + it.minutes <= budget) {
			it.fits = true;
			used += it.minutes;
		}
	}
	return items;
}

export const totalMinutes = (items: PlanItem[]) => items.reduce((s, i) => s + i.minutes, 0);
export const fmtMinutes = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`);
