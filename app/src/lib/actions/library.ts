// The Library (30 Nov 2026, Lou): books, films, series… noted fast, like a shopping item. Tick the
// book when adding or defining a task: it gets the "library" label, leaves the Inbox for a
// "Library" project (created the first time) and is never a task to do (not on the home page, in
// the reviews or the Planner). The Library page lists them as a table; each night the PC looks the
// titles up in free catalogues (Wikidata, Open Library) and fills the type, author and topic.
// Who suggested it and the status are the user's (utils/taskMeta.ts, the [library] line).
import { db } from '../db/schema';
import { createTask, addTaskLabel, removeTaskLabel, moveTaskToProject, ensureHiddenLabel, validateTask, updateTask } from './tasks';
import { createProject } from './projects';
import { VALIDATED_LABEL, isInboxProject } from '../utils/context';
import { recorded } from '../stores/history.svelte';
import { parseTaskDescription, buildTaskDescription, type LibraryInfo } from '../utils/taskMeta';

export const LIBRARY_LABEL = 'library';
export const LIBRARY_PROJECT = 'Library';
export const isLibrary = (t: { labels?: { title: string }[] }) => (t.labels ?? []).some((l) => l.title.trim().toLowerCase() === LIBRARY_LABEL);

const libraryLabelId = () => ensureHiddenLabel(LIBRARY_LABEL, '8d6e63');

/** The top-level "Library" project, created (Perso) the first time. */
export async function libraryProjectId(): Promise<number> {
	const p = await db.projects.filter((x) => !x.parent_project_id && !x.is_archived && x.title.trim().toLowerCase() === LIBRARY_PROJECT.toLowerCase()).first();
	if (p) return p.id;
	return createProject({ title: LIBRARY_PROJECT, context: 'Perso' });
}

/** A new item, straight in the Library (not in the Inbox). */
export async function addLibraryItem(title: string, info: LibraryInfo = {}, notes = ''): Promise<number> {
	const [label, validated, project] = await Promise.all([libraryLabelId(), ensureHiddenLabel(VALIDATED_LABEL, '4caf50'), libraryProjectId()]);
	const description = buildTaskDescription({ waiting: null, library: info }, notes);
	return createTask({ title, description, project_id: project, label_ids: [label, validated], due_date: null });
}

/** Ticks or unticks the book on an existing task. Ticked from the Inbox, it leaves the Inbox. */
export async function setLibrary(id: number, on: boolean, info?: LibraryInfo): Promise<void> {
	await recorded(on ? 'To the Library' : 'Out of the Library', [id], async () => {
		const t = await db.tasks.get(id);
		if (!t) return;
		const label = await libraryLabelId();
		const { meta, rest } = parseTaskDescription(t.description);
		if (!on) {
			if (isLibrary(t)) await removeTaskLabel(id, label);
			if (meta.library) await updateTask(id, { description: buildTaskDescription({ ...meta, library: null }, rest) });
			return;
		}
		if (!isLibrary(t)) await addTaskLabel(id, label);
		const lib = { ...(meta.library ?? {}), ...(info ?? {}) };
		const description = buildTaskDescription({ ...meta, library: lib }, rest);
		if (description !== (t.description ?? '')) await updateTask(id, { description });
		const projects = new Map((await db.projects.toArray()).map((p) => [p.id, p]));
		if (isInboxProject(t.project_id, projects)) await moveTaskToProject(id, await libraryProjectId());
		await validateTask(id);
	});
}

/** Changes the user's own fields (status, who suggested it, or a correction). */
export async function setLibraryInfo(id: number, patch: LibraryInfo): Promise<void> {
	const t = await db.tasks.get(id);
	if (!t) return;
	const { meta, rest } = parseTaskDescription(t.description);
	const lib: LibraryInfo = { ...(meta.library ?? {}), ...patch };
	for (const k of Object.keys(lib) as (keyof LibraryInfo)[]) if (!lib[k]) delete lib[k];
	await updateTask(id, { description: buildTaskDescription({ ...meta, library: lib }, rest) });
}
