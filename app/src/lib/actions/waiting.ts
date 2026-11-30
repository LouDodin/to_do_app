// Waiting for (30 Nov 2026, Lou): a property of the task rather than a project. The task gets the
// waiting-for label and a hidden line with who or what it waits for and, if given, the day to
// follow it up (utils/taskMeta.ts). From that day it also gets the "to-chase" label (here at
// once when the day has come, otherwise by the PC each morning), shown in Today on the home page.
import { db } from '../db/schema';
import { recorded } from '../stores/history.svelte';
import { addTaskLabel, removeTaskLabel, updateTask, ensureHiddenLabel } from './tasks';
import { parseTaskDescription, buildTaskDescription, type Waiting } from '../utils/taskMeta';
import { today } from '../utils/projectMeta';

export const WAITING_LABEL = 'waiting-for';
export const CHASE_LABEL = 'to-chase';
const has = (t: { labels?: { title: string }[] }, l: string) => (t.labels ?? []).some((x) => x.title.trim().toLowerCase() === l);
export const isWaiting = (t: { labels?: { title: string }[] }) => has(t, WAITING_LABEL);

/** Sets (or, with null, ends) what a task waits for. */
export async function setWaiting(id: number, w: Waiting | null): Promise<void> {
	await recorded(w ? 'Waiting for' : 'No longer waiting', [id], async () => {
		const t = await db.tasks.get(id);
		if (!t) return;
		const { meta, rest } = parseTaskDescription(t.description);
		const description = buildTaskDescription({ ...meta, waiting: w ? { what: w.what.trim(), on: w.on || null } : null }, rest);
		if (description !== (t.description ?? '')) await updateTask(id, { description });
		const wl = await ensureHiddenLabel(WAITING_LABEL, '1e88e5');
		if (w && !isWaiting(t)) await addTaskLabel(id, wl);
		if (!w && isWaiting(t)) await removeTaskLabel(id, wl);
		const due = !!w?.on && w.on <= today();
		const fresh = (await db.tasks.get(id)) ?? t;
		if (due && !has(fresh, CHASE_LABEL)) await addTaskLabel(id, await ensureHiddenLabel(CHASE_LABEL, 'ff8a00'));
		if (!due && has(fresh, CHASE_LABEL)) await removeTaskLabel(id, await ensureHiddenLabel(CHASE_LABEL, 'ff8a00'));
	});
}
