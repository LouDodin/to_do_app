// Work for the AI (9 Dec 2026, Lou: "a defined label that I can put on tasks that I think can be automated",
// and "when tasks are done by AI, don't put them in ongoing or completed, but in a status like To review").
//  - "ai" (a visible label): Lou thinks Claude can do this task; the Night shift and the away shift take
//    these after the tasks given to them for tonight / for the away shift.
//  - "to-review" (visible): Claude has done it. The task stays open, in the block "To review" at the top of
//    Home, until Lou accepts it (done) or takes it back (open, without the two labels).
import { db } from '../db/schema';
import { ensureLabel } from './labels';
import { setTaskLabels, completeTask } from './tasks';
import type { VikunjaTask } from '../types';

export const AI_LABEL = 'ai';
export const TO_REVIEW_LABEL = 'to-review';

const has = (t: VikunjaTask, name: string) => (t.labels ?? []).some((l) => l.title.trim().toLowerCase() === name);
export const isForAi = (t: VikunjaTask) => has(t, AI_LABEL);
export const isToReview = (t: VikunjaTask) => has(t, TO_REVIEW_LABEL);

async function without(id: number, names: string[]): Promise<number[] | null> {
	const t = await db.tasks.get(id);
	if (!t) return null;
	return (t.labels ?? []).filter((l) => !names.includes(l.title.trim().toLowerCase())).map((l) => l.id);
}

export async function setForAi(id: number, on: boolean): Promise<void> {
	const keep = await without(id, [AI_LABEL]);
	if (!keep) return;
	await setTaskLabels(id, on ? [...keep, await ensureLabel(AI_LABEL, '7e57c2')] : keep);
}

/** What Claude did is right: the task is done. */
export async function acceptReview(id: number): Promise<void> {
	const keep = await without(id, [TO_REVIEW_LABEL, AI_LABEL]);
	if (!keep) return;
	await setTaskLabels(id, keep);
	await completeTask(id);
}

/** Not right, or not finished: back to Lou, open, without the AI labels. */
export async function backToMe(id: number): Promise<void> {
	const keep = await without(id, [TO_REVIEW_LABEL, AI_LABEL]);
	if (keep) await setTaskLabels(id, keep);
}
