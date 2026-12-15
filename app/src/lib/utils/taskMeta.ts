// A task's own properties that Vikunja has no field for (30 Nov 2026), kept as hidden lines at the
// top of its description, the way projects keep theirs (utils/projectMeta.ts), so they follow the
// task to every device and the PC's automations read them:
//   [waiting-for:2026-12-05] Bob, the signed quote      waiting for someone or something, a date
//   [waiting-for] the bank's answer                      (no follow-up date)
//   [library] {"type":"Book","author":"…","source":"Paul","status":"Want"}   a book, film, series…
// The app hides these lines in the description box and writes them back on save.

export type Waiting = { what: string; on: string | null }; // on: YYYY-MM-DD, the follow-up day
export type LibraryInfo = {
	type?: string; // Book, Film, Series, Podcast, Documentary, Game, Other
	title?: string; // the title as the catalogue knows it
	year?: string;
	author?: string; // author, director or creator
	topic?: string;
	source?: string; // who suggested it
	status?: string; // the user's: Want, In progress, Done, Dropped
	checked?: string; // YYYY-MM-DD: the PC looked it up (found or not)
	link?: string; // the catalogue page (https)
	works?: string; // a person noted (an author, a director): their main works, "A; B; C" (30 Nov 2026)
	// 5 Dec 2026 (Lou): themes from the account's own list (several), and which fields the
	// catalogues filled in ("author,year"): shown in another colour until the user changes them.
	themes?: string[];
	auto?: string;
};
// An article of the Bibliography page (7 Dec 2026, Lou): [paper] {"id":"doi:…","doi":"…","authors":"A; B",…}.
// Written by the page and by the Mac's bibliography sync; see utils/bibliography.ts.
export type PaperInfo = {
	id?: string; // doi:…, arxiv:…, zot:…, t:<hash> (the Mac's index) or app:<date-time>
	key?: string; // the BibTeX citation key
	doi?: string;
	authors?: string; // "Last, First; Last, First"
	year?: string;
	journal?: string;
	abstract?: string;
	status?: string; // the user's: Suggested, To read, Reading, Read, Skipped
	topics?: string[]; // set by the user (the page also finds topics from the account's keywords)
	tags?: string[]; // the user's tags, the same as in Obsidian (the Mac copies them to the notes every night)
	keywords?: string[]; // the catalogue's keywords (OpenAlex), when added from a search
	priority?: string; // the user's (Obsidian "Priority")
	description?: string; // one line on what it is (Obsidian "Description")
	comment?: string; // short remarks (Obsidian "Comments")
	found?: string; // YYYY-MM-DD: when it entered the bibliography
	source?: string; // Zotero, Obsidian, Mac, Watch, Search…
	file?: string; // the PDF, relative to the store folder on the Mac
	url?: string;
	kind?: string;
	volume?: string;
	issue?: string;
	pages?: string;
	why?: string; // why the watch suggested it
	read_on?: string;
	origin?: string; // who recommended it
	rating?: string;
	auto?: string;
	claude?: string; // the paper pipeline (15 Dec 2026): To prepare, Preparing, Prepared by Claude, Reviewed by Lou, Reviewed · Anki updated
	claude_date?: string; // YYYY-MM-DD: when the Claude field last changed
	pdf?: string; // "Needed" when the Mac found no legal copy of the PDF (Lou gets it by hand)
};
export type TaskMeta = { waiting: Waiting | null; library: LibraryInfo | null; paper?: PaperInfo | null };

const WAIT = /^[ \t]*\[waiting-for(?::(\d{4}-\d{2}-\d{2}))?\][ \t]*([^\r\n]*)(?:\r?\n|$)/i;
const LIB = /^[ \t]*\[library\][ \t]*(\{[^\r\n]*\})?[ \t]*(?:\r?\n|$)/i;
const PAPER = /^[ \t]*\[paper\][ \t]*(\{[^\r\n]*\})?[ \t]*(?:\r?\n|$)/i;
const PAPER_LISTS = ['topics', 'tags', 'keywords'];

/** A stored [paper] value, checked: strings only (lists for topics and tags), no empty fields. */
export function cleanPaper(v: unknown): PaperInfo {
	const out: Record<string, unknown> = {};
	if (!v || typeof v !== 'object') return out;
	for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
		if (PAPER_LISTS.includes(k)) {
			if (Array.isArray(x)) {
				const l = [...new Set(x.filter((y): y is string => typeof y === 'string').map((y) => y.trim().slice(0, 80)).filter(Boolean))].slice(0, 30);
				if (l.length) out[k] = l;
			}
		} else if (typeof x === 'string' && x.trim()) out[k] = x.trim().slice(0, k === 'abstract' ? 3000 : 600);
	}
	if (typeof out.url === 'string' && !/^https?:\/\//.test(out.url)) delete out.url;
	return out as PaperInfo;
}

const KEYS: (keyof LibraryInfo)[] = ['type', 'title', 'year', 'author', 'topic', 'source', 'status', 'checked', 'link', 'works', 'themes', 'auto'];

function cleanLibrary(v: unknown): LibraryInfo {
	const out: LibraryInfo = {};
	if (!v || typeof v !== 'object') return out;
	for (const k of KEYS) {
		const x = (v as Record<string, unknown>)[k];
		if (k === 'themes') {
			if (Array.isArray(x)) {
				const th = [...new Set(x.filter((y): y is string => typeof y === 'string').map((y) => y.trim().slice(0, 60)).filter(Boolean))].slice(0, 12);
				if (th.length) out.themes = th;
			}
			continue;
		}
		if (typeof x === 'string' && x.trim()) (out as Record<string, string>)[k] = x.trim().slice(0, k === 'link' || k === 'works' ? 400 : 200);
	}
	if (out.link && !/^https:\/\//.test(out.link)) delete out.link;
	return out;
}

export function parseTaskDescription(description: string | undefined | null): { meta: TaskMeta; rest: string } {
	const meta: TaskMeta = { waiting: null, library: null };
	let rest = description ?? '';
	for (let i = 0; i < 4; i++) {
		const p = rest.match(PAPER);
		if (p) {
			let parsed: unknown = {};
			try {
				parsed = p[1] ? JSON.parse(p[1]) : {};
			} catch {
				parsed = {};
			}
			meta.paper = cleanPaper(parsed);
			rest = rest.slice(p[0].length);
			continue;
		}
		const w = rest.match(WAIT);
		if (w) {
			meta.waiting = { what: w[2].trim(), on: w[1] ?? null };
			rest = rest.slice(w[0].length);
			continue;
		}
		const l = rest.match(LIB);
		if (l) {
			let parsed: unknown = {};
			try {
				parsed = l[1] ? JSON.parse(l[1]) : {};
			} catch {
				parsed = {};
			}
			meta.library = cleanLibrary(parsed);
			rest = rest.slice(l[0].length);
			continue;
		}
		break;
	}
	return { meta, rest };
}

export function buildTaskDescription(meta: TaskMeta, rest: string): string {
	const lines: string[] = [];
	if (meta.waiting) lines.push(`[waiting-for${meta.waiting.on ? `:${meta.waiting.on}` : ''}]${meta.waiting.what ? ` ${meta.waiting.what.replace(/[\r\n]+/g, ' ').trim()}` : ''}`);
	if (meta.library) lines.push(`[library] ${JSON.stringify(cleanLibrary(meta.library))}`);
	if (meta.paper) lines.push(`[paper] ${JSON.stringify(cleanPaper(meta.paper))}`);
	return lines.length ? `${lines.join('\n')}\n${rest}` : rest;
}

export function withTaskMeta(description: string | undefined | null, patch: Partial<TaskMeta>): string {
	const { meta, rest } = parseTaskDescription(description);
	return buildTaskDescription({ ...meta, ...patch }, rest);
}

export const taskMeta = (t: { description?: string | null } | undefined) => parseTaskDescription(t?.description).meta;
/** The description without its hidden lines (what the user wrote). */
export const userDescription = (d: string | undefined | null) => parseTaskDescription(d).rest;

/** The lists the account starts with (it then keeps its own: stores/libraryLists.svelte.ts). */
export const LIBRARY_TYPES = ['Book', 'Film', 'Series', 'Documentary', 'Podcast', 'Game', 'Other'];
export const LIBRARY_STATUSES = ['Want', 'In progress', 'Done', 'Dropped'];
