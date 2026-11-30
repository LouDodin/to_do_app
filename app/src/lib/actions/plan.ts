// Planning a task in one gesture (30 Nov 2026, Lou: "swipe to plan on the phone"): Today, Tomorrow,
// This week, or a chosen day. The same labels and dates as the rest of the app:
//   Today: the "today" label (and a start date later than today is brought back to now);
//   Tomorrow: the "today" label and a start tomorrow at 9:00, so it waits until then and is on
//     tomorrow's list (Tomorrow page), as a choice made in the evening review is;
//   This week: the "week" label;
//   A day: its start that day at 9:00, plus "today" / "week" when it is today, tomorrow or this week.
// today and week never together (actions/tasks.ts).
import { db } from '../db/schema';
import { addTaskLabel, updateTask } from './tasks';
import { ensureLabel } from './labels';
import { noteChosenForTomorrow } from '../stores/dayPlan.svelte';

const startOf = (d: Date) => {
	const x = new Date(d);
	x.setHours(0, 0, 0, 0);
	return x;
};
const at9 = (d: Date) => {
	const x = startOf(d);
	x.setHours(9, 0, 0, 0);
	return x;
};

export async function planToday(id: number): Promise<void> {
	const t = await db.tasks.get(id);
	if (!t) return;
	const tomorrow = startOf(new Date(Date.now() + 86_400_000));
	if (t.start_date && !t.start_date.startsWith('0001') && Date.parse(t.start_date) >= tomorrow.getTime()) {
		await updateTask(id, { start_date: new Date().toISOString(), end_date: null });
	}
	await addTaskLabel(id, await ensureLabel('today', '000000'));
}

export async function planTomorrow(id: number): Promise<void> {
	await updateTask(id, { start_date: at9(new Date(Date.now() + 86_400_000)).toISOString(), end_date: null });
	await noteChosenForTomorrow(id);
	await addTaskLabel(id, await ensureLabel('today', '000000'));
}

export async function planWeek(id: number): Promise<void> {
	await addTaskLabel(id, await ensureLabel('week', '1e88e5'));
}

/** day: a local date (any time of it). */
export async function planDay(id: number, day: Date): Promise<void> {
	const today = startOf(new Date());
	const d = startOf(day);
	const diff = Math.round((d.getTime() - today.getTime()) / 86_400_000);
	if (diff <= 0) return planToday(id);
	if (diff === 1) return planTomorrow(id);
	await updateTask(id, { start_date: at9(d).toISOString(), end_date: null });
	const sunday = new Date(today);
	sunday.setDate(today.getDate() + (7 - ((today.getDay() + 6) % 7)));
	if (d < sunday) await planWeek(id);
}
