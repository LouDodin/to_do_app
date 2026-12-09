// What Lou gives the Night shift (9 Dec 2026): wishes and questions (a task in the project
// "Wishes & questions", answered by the night in its report), and approvals of the night's proposals
// (a task there whose title starts with "OK:", read by the night the same way). The tasks themselves are
// marked "for tonight" with setTaskTonight (actions/tasks.ts).
import { db } from '../db/schema';
import { createTask, ensureHiddenLabel } from './tasks';
import { createProject } from './projects';
import { VALIDATED_LABEL } from '../utils/context';
import { MAC_REQUESTS_PROJECT } from '../utils/bin';

export const WISHES_PROJECT = 'Wishes & questions';

async function wishesProjectId(): Promise<number> {
	const p = await db.projects.filter((x) => !x.is_archived && x.title.trim().toLowerCase() === WISHES_PROJECT.toLowerCase()).first();
	if (p) return p.id;
	return createProject({ title: WISHES_PROJECT, context: 'Perso' });
}

/** A wish or question for the night. Returns the task id. */
export async function addWish(title: string, description = ''): Promise<number> {
	const [project, validated] = await Promise.all([wishesProjectId(), ensureHiddenLabel(VALIDATED_LABEL, '4caf50')]);
	return createTask({ title: title.trim(), project_id: project, description, label_ids: [validated] });
}

/** A request to the Mac (an away shift, "Away off"): a task in the hidden project "Mac requests", read by
 *  night/bin/away.py, which answers in its description and marks it done. Never shown in a list. */
export async function macRequest(title: string, description = ''): Promise<number> {
	const existing = await db.projects.filter((x) => !x.is_archived && !x.parent_project_id && x.title === MAC_REQUESTS_PROJECT).first();
	const [project, validated] = await Promise.all([existing ? existing.id : createProject({ title: MAC_REQUESTS_PROJECT, context: 'Perso' }), ensureHiddenLabel(VALIDATED_LABEL, '4caf50')]);
	return createTask({ title: title.trim(), project_id: project, description, label_ids: [validated] });
}

/** Approve one of the night's proposals: the night reads it and does it. */
export function approveProposal(text: string): Promise<number> {
	return addWish(`OK: ${text}`.slice(0, 240), `Approved from the Morning page on ${new Date().toLocaleString('en-GB')}.\n\nProposal: ${text}`);
}
