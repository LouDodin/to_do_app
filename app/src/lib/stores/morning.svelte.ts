// The Morning days (9 Dec 2026): the tasks of the project "Morning" (one a day, written by the Mac), newest
// first, each with its data block read (utils/morningData.ts). Call morningDays() while a component starts
// (it is a live query). Also: the checks ticked on this device, kept for 30 days.
import { liveState } from '../db/live.svelte';
import { db } from '../db/schema';
import { parseMorning, morningHtml, type MorningData } from '../utils/morningData';
import type { VikunjaTask } from '../types';

export interface MorningDay {
	task: VikunjaTask;
	day: string;
	data: MorningData | null;
	html: string;
}

export const MORNING_PROJECT = 'Morning';

export function toDays(projectId: number | undefined, tasks: VikunjaTask[]): MorningDay[] {
	if (projectId === undefined) return [];
	return tasks
		.filter((t) => t.project_id === projectId)
		.sort((a, b) => (b.created ?? '').localeCompare(a.created ?? '') || b.id - a.id)
		.map((task) => {
			const data = parseMorning(task.description);
			return { task, data, html: morningHtml(task.description), day: data?.day ?? (task.created ?? '').slice(0, 10) };
		});
}

export function morningDays() {
	return liveState(async () => {
		const p = await db.projects.filter((x) => x.title === MORNING_PROJECT).first();
		if (!p) return [] as MorningDay[];
		return toDays(p.id, await db.tasks.where('project_id').equals(p.id).toArray());
	}, [] as MorningDay[]);
}

const TICKS = 'orga_morning_ticks';
function readTicks(): Record<string, string> {
	try {
		return JSON.parse(localStorage.getItem(TICKS) ?? '{}');
	} catch {
		return {};
	}
}
export const ticks = $state({ map: readTicks() });
export function toggleTick(key: string): void {
	const m = { ...ticks.map };
	if (m[key]) delete m[key];
	else m[key] = new Date().toISOString().slice(0, 10);
	const limit = new Date(Date.now() - 30 * 86400e3).toISOString().slice(0, 10);
	for (const [k, d] of Object.entries(m)) if (d < limit) delete m[k];
	ticks.map = m;
	try {
		localStorage.setItem(TICKS, JSON.stringify(m));
	} catch {
		/* kept for this visit */
	}
}
