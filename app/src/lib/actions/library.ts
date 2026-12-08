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
import { lookUp } from '../utils/catalogue';
import { libraryLists } from '../stores/libraryLists.svelte';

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

/** A new item, straight in the Library (not in the Inbox). Its author and year are then looked up. */
export async function addLibraryItem(title: string, info: LibraryInfo = {}, notes = ''): Promise<number> {
	const [label, validated, project] = await Promise.all([libraryLabelId(), ensureHiddenLabel(VALIDATED_LABEL, '4caf50'), libraryProjectId()]);
	// No status given (the New task window's book): the first of the user's statuses (5 Dec 2026).
	if (info.status === undefined && libraryLists.lists.statuses[0]) info = { ...info, status: libraryLists.lists.statuses[0] };
	const description = buildTaskDescription({ waiting: null, library: info }, notes);
	const id = await createTask({ title, description, project_id: project, label_ids: [label, validated], due_date: null });
	void autoFill(id);
	return id;
}

const ymd = () => new Date().toISOString().slice(0, 10);

/** The catalogues fill the author and the year when empty (5 Dec 2026), marked as theirs ("auto")
 *  so the page shows them in another colour; nothing else is taken (no link, no topic). */
export async function autoFill(id: number, look = lookUp): Promise<boolean> {
	const t = await db.tasks.get(id);
	if (!t) return false;
	const lib = parseTaskDescription(t.description).meta.library ?? {};
	if (lib.author && lib.year) return false;
	const found = await look(t.title);
	const now = await db.tasks.get(id);
	if (!now) return false;
	const cur = parseTaskDescription(now.description).meta.library ?? {};
	const patch: LibraryInfo = { checked: ymd() };
	const auto = new Set((cur.auto ?? '').split(',').filter(Boolean));
	if (found?.author && !cur.author) ((patch.author = found.author), auto.add('author'));
	if (found?.year && !cur.year) ((patch.year = found.year), auto.add('year'));
	await writeLibrary(id, { ...patch, auto: [...auto].join(',') });
	return !!(patch.author || patch.year);
}

async function writeLibrary(id: number, patch: LibraryInfo, rest?: string): Promise<void> {
	const t = await db.tasks.get(id);
	if (!t) return;
	const parsed = parseTaskDescription(t.description);
	const lib: LibraryInfo = { ...(parsed.meta.library ?? {}), ...patch };
	for (const k of Object.keys(lib) as (keyof LibraryInfo)[]) if (!lib[k] || (Array.isArray(lib[k]) && !(lib[k] as string[]).length)) delete lib[k];
	const description = buildTaskDescription({ ...parsed.meta, library: lib }, rest ?? parsed.rest);
	if (description !== (t.description ?? '')) await updateTask(id, { description });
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

/** Changes the user's own fields. A field the catalogues filled in becomes the user's once changed. */
export async function setLibraryInfo(id: number, patch: LibraryInfo): Promise<void> {
	const t = await db.tasks.get(id);
	if (!t) return;
	const cur = parseTaskDescription(t.description).meta.library ?? {};
	const auto = (cur.auto ?? '').split(',').filter((k) => k && !(k in patch));
	await writeLibrary(id, { ...patch, auto: auto.join(',') });
}

/** The comments: what the user wrote in the description (the hidden lines stay). */
export async function setLibraryComments(id: number, text: string): Promise<void> {
	await writeLibrary(id, {}, text);
}

/** A value taken off a list (5 Dec 2026): every item that had it goes back to empty. */
export async function clearLibraryValue(kind: 'types' | 'themes' | 'statuses', value: string): Promise<number> {
	const all = (await db.tasks.toArray()).filter((t) => isLibrary(t));
	const hit = all.filter((t) => {
		const m = parseTaskDescription(t.description).meta.library ?? {};
		return kind === 'types' ? m.type === value : kind === 'statuses' ? m.status === value : (m.themes ?? []).includes(value);
	});
	if (!hit.length) return 0;
	await recorded(`Remove "${value}"`, hit.map((t) => t.id), async () => {
		for (const t of hit) {
			const m = parseTaskDescription(t.description).meta.library ?? {};
			await writeLibrary(t.id, kind === 'types' ? { type: '' } : kind === 'statuses' ? { status: '' } : { themes: (m.themes ?? []).filter((x) => x !== value) });
		}
	});
	return hit.length;
}

/** Library items are never ticked (8 Dec 2026, Lou: "for the things already ticked, remove the
 *  ticking"): any one still marked done is opened again (an abandoned one stays abandoned, out of
 *  the Library). Runs when the app has its tasks and when the Library opens; harmless when none. */
let unticking = false;
export async function untickLibrary(): Promise<number> {
	if (unticking) return 0;
	unticking = true;
	try {
		const done = (await db.tasks.toArray()).filter((t) => t.done && isLibrary(t) && !(t.labels ?? []).some((l) => l.title.trim().toLowerCase() === 'ctx:abandoned'));
		for (const t of done) await updateTask(t.id, { done: false });
		return done.length;
	} finally {
		unticking = false;
	}
}
