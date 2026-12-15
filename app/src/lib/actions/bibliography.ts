// The Bibliography (7 Dec 2026, Lou): every article, one task each, with the hidden "bibliography"
// label, in a "Bibliography" project (created the first time, Pro), never a task to do (not on the
// home page, in the reviews or the Planner). Its data is the hidden [paper] line (utils/taskMeta.ts).
// Articles come from the Mac's index (Zotero, Obsidian, the PDFs: server/mac/bibliography), from the
// daily watch below, and from "Ask" when the database has nothing good.
import { db } from '../db/schema';
import { createTask, ensureHiddenLabel, updateTask } from './tasks';
import { createProject } from './projects';
import { VALIDATED_LABEL } from '../utils/context';
import { parseTaskDescription, buildTaskDescription, type PaperInfo } from '../utils/taskMeta';
import { searchOpenAlex, sameArticle, fromWork, type Found, type Paper } from '../utils/bibliography';
import { bib, changeBib } from '../stores/bibliography.svelte';
import type { VikunjaTask } from '../types';

export const BIB_LABEL = 'bibliography';
export const BIB_PROJECT = 'Bibliography';
export const isPaper = (t: { labels?: { title: string }[] }) => (t.labels ?? []).some((l) => l.title.trim().toLowerCase() === BIB_LABEL);

const ymd = () => {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function toPaper(t: VikunjaTask): Paper {
	const { meta, rest } = parseTaskDescription(t.description);
	return { id: t.id, title: t.title, m: meta.paper ?? {}, notes: rest.trim(), done: !!t.done };
}

export async function bibliographyProjectId(): Promise<number> {
	const p = await db.projects.filter((x) => !x.parent_project_id && !x.is_archived && x.title.trim().toLowerCase() === BIB_PROJECT.toLowerCase()).first();
	if (p) return p.id;
	return createProject({ title: BIB_PROJECT, context: 'Pro' });
}

/** A new article in the Bibliography. Returns its task id. */
export async function addPaper(title: string, info: PaperInfo, notes = ''): Promise<number> {
	const [label, validated, project] = await Promise.all([ensureHiddenLabel(BIB_LABEL, '6d4c41'), ensureHiddenLabel(VALIDATED_LABEL, '4caf50'), bibliographyProjectId()]);
	const m: PaperInfo = { found: ymd(), source: 'App', status: bib.s.statuses[1] ?? bib.s.statuses[0], ...info };
	if (!m.id) m.id = m.doi ? `doi:${m.doi.toLowerCase()}` : `app:${new Date().toISOString()}`;
	const description = buildTaskDescription({ waiting: null, library: null, paper: m }, notes);
	return createTask({ title, description, project_id: project, label_ids: [label, validated], due_date: null });
}

/** Changes the article's data (status, topics…). */
export async function setPaperInfo(id: number, patch: PaperInfo): Promise<void> {
	const t = await db.tasks.get(id);
	if (!t) return;
	const parsed = parseTaskDescription(t.description);
	const m: PaperInfo = { ...(parsed.meta.paper ?? {}), ...patch };
	if (patch.status && /^read$/i.test(patch.status) && !m.read_on) m.read_on = ymd();
	const description = buildTaskDescription({ ...parsed.meta, paper: m }, parsed.rest);
	if (description !== (t.description ?? '')) await updateTask(id, { description });
}

/** The article's title (the task's title; copied to the Obsidian note's Title every night). */
export async function setPaperTitle(id: number, title: string): Promise<void> {
	const t = await db.tasks.get(id);
	if (!t || !title.trim() || title.trim() === t.title) return;
	await updateTask(id, { title: title.trim() });
}

/** The user's comments on an article (the description, without the hidden line). */
export async function setPaperNotes(id: number, text: string): Promise<void> {
	const t = await db.tasks.get(id);
	if (!t) return;
	const parsed = parseTaskDescription(t.description);
	const description = buildTaskDescription(parsed.meta, text);
	if (description !== (t.description ?? '')) await updateTask(id, { description });
}

const getJson = async (url: string) => {
	const r = await fetch(url, { headers: { Accept: 'application/json' } });
	if (!r.ok) throw new Error(`${r.status}`);
	return r.json();
};

/** Searches outside the database (OpenAlex), marking those already in it. */
export async function searchOutside(query: string, papers: Paper[], opts: { since?: string; perPage?: number } = {}): Promise<{ f: Found; have: Paper | undefined }[]> {
	const doi = query.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
	if (/^10\.\d{4,9}\/\S+$/.test(doi)) {
		const w = await getJson(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}`).catch(() => null);
		const f = w ? fromWork(w, ymd(), 'DOI') : null;
		return f ? [{ f, have: papers.find((p) => sameArticle(p, f)) }] : [];
	}
	const found = await searchOpenAlex(query, getJson, { ...opts, mailto: bib.s.mailto || undefined, today: ymd(), source: `Search: ${query.slice(0, 60)}` });
	return found.map((f) => ({ f, have: papers.find((p) => sameArticle(p, f)) }));
}

let watching = false;
/**
 * The daily watch: once a day (on whichever device opens the page first), the newest articles of the
 * last two months on each topic, the best three not in the database yet, added as "Suggested" with
 * the reason. Returns how many were added.
 */
export async function dailyWatch(papers: Paper[]): Promise<number> {
	const today = ymd();
	if (watching || !bib.s.watch || bib.s.watchedOn === today || !bib.s.topics.length || !navigator.onLine) return 0;
	watching = true;
	try {
		await changeBib((s) => ({ ...s, watchedOn: today }));
		const since = new Date(Date.now() - 62 * 86400000).toISOString().slice(0, 10);
		const seen = [...papers];
		let added = 0;
		// At most one article a topic, six a day: a watch, not a flood.
		for (const t of bib.s.topics.slice(0, 15)) {
			if (added >= 6) break;
			const q = [t.name, ...t.keywords.slice(0, 3)].join(' ');
			let res: { f: Found; have: Paper | undefined }[] = [];
			try {
				res = await searchOutside(q, seen, { since, perPage: 8 });
			} catch {
				continue;
			}
			for (const { f, have } of res.filter((r) => !r.have).slice(0, 1)) {
				if (have || seen.some((p) => sameArticle(p, f))) continue;
				const id = await addPaper(f.title, { ...f.m, source: 'Watch', status: 'Suggested', why: `New on "${t.name}"` });
				seen.push({ id, title: f.title, m: f.m, notes: '', done: false });
				added++;
			}
		}
		return added;
	} finally {
		watching = false;
	}
}
