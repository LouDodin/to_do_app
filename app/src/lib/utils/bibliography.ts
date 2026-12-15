// The Bibliography page's logic (7 Dec 2026, Lou): pure functions, tested in bibliography.test.ts.
//  - topics: each account has its own list (a name and keywords); an article belongs to a topic when
//    the user said so, or when a keyword appears in its title, abstract, journal or tags;
//  - ranking: a small BM25 over title (counted three times), tags, abstract and journal, used for
//    "Ask" (the best article for a subject) and for the article of the day (the best one not read yet
//    for the current focus);
//  - BibTeX: for the chosen articles, keys kept stable (the Mac's index gives Better BibTeX keys);
//  - OpenAlex: the free catalogue of scholarly works (no key, CORS open), for searching outside the
//    database, from the device. Only the words typed are sent.
import type { PaperInfo } from './taskMeta';

export type Topic = { name: string; keywords: string[]; proposed?: string };
export type Paper = { id: number; title: string; m: PaperInfo; notes: string; done: boolean };

export const DEFAULT_STATUSES = ['Suggested', 'To read', 'Reading', 'Read', 'Skipped'];
// The paper pipeline (Lou, 15 Dec 2026): Claude reads a paper and writes its Obsidian notes and Anki cards.
// Lou sets "To prepare" (queue it) and "Reviewed by Lou" (he has read Claude's notes); the Mac sets the others.
export const CLAUDE_STATES = ['To prepare', 'Preparing', 'Prepared by Claude', 'Reviewed by Lou', 'Reviewed · Anki updated'];
/** The Claude values a user may choose by hand; the others are only shown (the Mac sets them). */
export const CLAUDE_BY_USER = ['', 'To prepare', 'Reviewed by Lou'];
/** The choices offered for a paper's Claude field: the user's, plus the current value if the Mac set another. */
export function claudeChoices(current?: string): string[] {
	const c = (current ?? '').trim();
	return c && !CLAUDE_BY_USER.includes(c) ? [...CLAUDE_BY_USER, c] : CLAUDE_BY_USER;
}
/** True when the Mac found no legal copy of the PDF: Lou has to get it (library, author). */
export const pdfNeeded = (m: { pdf?: string; file?: string }) => /^needed$/i.test((m.pdf ?? '').trim()) && !m.file;
export const UNREAD = (s?: string) => !/^(read|lu|done|skipped|dropped)$/i.test((s ?? '').trim());

// ------------------------------------------------------------------ words

const STOP = new Set(
	'a an the of on in for and or to with from by at as is are be its it this that these those via under into between toward towards we our their using use used based new study analysis approach effect effects role data than can may also not no but were was has have had which who what when where how all both each more most other some such only over after before during within without about against de la le les des du et en un une pour par sur dans avec'.split(' ')
);

export function words(s: string): string[] {
	return (s ?? '')
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((w) => w.length > 1 && !STOP.has(w))
		.map(stem);
}

/** A light English stemmer: enough to match "viruses" with "virus", "infected" with "infection". */
export function stem(w: string): string {
	if (w.length < 5) return w;
	for (const [suf, rep] of [
		['ational', 'ate'],
		['ization', 'ize'],
		['iveness', 'ive'],
		['ousness', 'ous'],
		['ically', 'ic'],
		['ations', 'ate'],
		['ation', 'ate'],
		['ities', 'ity'],
		['ments', 'ment'],
		['ness', ''],
		['ings', ''],
		['ing', ''],
		['ies', 'y'],
		['ied', 'y'],
		['ses', 's'],
		['es', 'e'],
		['ed', ''],
		['s', '']
	] as const)
		if (w.endsWith(suf) && w.length - suf.length >= 3) return w.slice(0, w.length - suf.length) + rep;
	return w;
}

const haystack = (p: Paper) => `${p.title} ${[...(p.m.tags ?? []), ...(p.m.keywords ?? [])].join(' ')} ${p.m.journal ?? ''} ${p.m.abstract ?? ''} ${p.notes}`;

/** A keyword matches as a phrase of whole (stemmed) words. */
function hasPhrase(text: string[], phrase: string[]): boolean {
	if (!phrase.length) return false;
	outer: for (let i = 0; i + phrase.length <= text.length; i++) {
		for (let j = 0; j < phrase.length; j++) if (text[i + j] !== phrase[j]) continue outer;
		return true;
	}
	return false;
}

/** The topics of an article: the user's own, then those whose name or a keyword it contains. */
export function topicsOf(p: Paper, topics: Topic[]): string[] {
	const own = p.m.topics ?? [];
	const text = words(haystack(p));
	const found = topics.filter((t) => !own.includes(t.name) && [t.name, ...t.keywords].some((k) => hasPhrase(text, words(k)))).map((t) => t.name);
	return [...own, ...found];
}

// ------------------------------------------------------------------ ranking (BM25)

export type Ranked = { p: Paper; score: number; hits: string[] };

export function rank(query: string, papers: Paper[], opts: { onlyUnread?: boolean } = {}): Ranked[] {
	const q = [...new Set(words(query))];
	if (!q.length || !papers.length) return [];
	const docs = papers.map((p) => {
		const w = [...words(p.title), ...words(p.title), ...words(p.title), ...words((p.m.tags ?? []).join(' ')), ...words((p.m.topics ?? []).join(' ')), ...words(p.m.journal ?? ''), ...words(p.m.abstract ?? ''), ...words(p.notes)];
		const tf = new Map<string, number>();
		for (const x of w) tf.set(x, (tf.get(x) ?? 0) + 1);
		return { p, tf, len: w.length };
	});
	const N = docs.length;
	const avg = docs.reduce((a, d) => a + d.len, 0) / N || 1;
	const df = new Map(q.map((t) => [t, docs.filter((d) => d.tf.has(t)).length]));
	const k1 = 1.4;
	const b = 0.6;
	const out: Ranked[] = [];
	for (const d of docs) {
		if (opts.onlyUnread && !UNREAD(d.p.m.status)) continue;
		let s = 0;
		const hits: string[] = [];
		for (const t of q) {
			const f = d.tf.get(t) ?? 0;
			if (!f) continue;
			hits.push(t);
			const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
			s += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / avg));
		}
		// Every word of the question found counts more than one word found many times.
		if (s > 0) out.push({ p: d.p, score: s * (0.5 + hits.length / q.length / 2), hits });
	}
	return out.sort((a, c) => c.score - a.score);
}

/** Is the best answer good enough? At least half the question's words, and a real score. */
export function goodEnough(r: Ranked | undefined, query: string): boolean {
	if (!r) return false;
	const q = new Set(words(query));
	return r.hits.length >= Math.max(1, Math.ceil(q.size / 2)) && r.score > 1.5;
}

const dayNumber = (ymd: string) => Math.floor(Date.parse(ymd + 'T12:00:00Z') / 86400000);

/**
 * The article of the day: among the articles not read yet, the best for the current focus (or the
 * topics, when there is no focus). The same all day on every device; another one the next day, as
 * long as there are several good ones. Recently suggested ones (`recent`) are skipped.
 */
export function articleOfTheDay(papers: Paper[], focus: string, topics: Topic[], ymd: string, recent: string[] = []): Ranked | null {
	const query = focus.trim() || topics.flatMap((t) => [t.name, ...t.keywords]).join(' ');
	if (!query) return null;
	const pool = papers.filter((p) => !p.done && UNREAD(p.m.status));
	let ranked = rank(query, pool);
	const fresh = ranked.filter((r) => !recent.includes(r.p.m.id ?? String(r.p.id)));
	if (fresh.length) ranked = fresh;
	if (!ranked.length) return null;
	const top = ranked.slice(0, Math.min(5, ranked.length)).filter((r) => r.score >= ranked[0].score * 0.6);
	return top[dayNumber(ymd) % top.length];
}

// ------------------------------------------------------------------ BibTeX

const ascii = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]/g, '');

export function citeKey(p: Paper, taken: Set<string>): string {
	const own = p.m.key && /^[A-Za-z][\w:.-]*$/.test(p.m.key) ? p.m.key : '';
	if (own && !taken.has(own)) return own;
	const first = (p.m.authors ?? '').split(';')[0] ?? '';
	const last = ascii(first.includes(',') ? first.split(',')[0] : (first.trim().split(/\s+/).pop() ?? '')) || 'Anon';
	const word = (p.title.split(/\s+/).find((w) => !STOP.has(w.toLowerCase()) && ascii(w)) ?? 'Paper').replace(/^./, (c) => c.toUpperCase());
	const base = `${last}${p.m.year ?? ''}${ascii(word)}`;
	let k = base;
	for (let i = 0; taken.has(k); i++) k = base + 'abcdefghijklmnopqrstuvwxyz'[i % 26];
	return k;
}

const esc = (s: string) => s.replace(/([&%#_$])/g, '\\$1');

export function toBibtex(papers: Paper[]): string {
	const taken = new Set<string>();
	const out: string[] = [];
	for (const p of papers) {
		const key = citeKey(p, taken);
		taken.add(key);
		const m = p.m;
		const type = ({ book: 'book', bookSection: 'incollection', thesis: 'phdthesis', conferencePaper: 'inproceedings' } as Record<string, string>)[m.kind ?? ''] ?? 'article';
		const authors = (m.authors ?? '')
			.split(';')
			.map((a) => a.trim())
			.filter(Boolean)
			.join(' and ');
		const f: [string, string | undefined][] = [
			['title', `{${esc(p.title)}}`],
			['author', authors ? esc(authors) : undefined],
			[type === 'article' ? 'journal' : 'booktitle', m.journal ? esc(m.journal) : undefined],
			['year', m.year],
			['volume', m.volume],
			['number', m.issue],
			['pages', m.pages?.replace(/-+/g, '--')],
			['doi', m.doi],
			['url', m.doi ? undefined : m.url]
		];
		out.push(`@${type}{${key},\n${f.filter(([, v]) => v).map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}\n`);
	}
	return out.join('\n');
}

// ------------------------------------------------------------------ OpenAlex

export type Found = { title: string; m: PaperInfo };
type Get = (url: string) => Promise<unknown>;
type Work = {
	id?: string;
	doi?: string | null;
	title?: string | null;
	display_name?: string;
	publication_year?: number;
	type?: string;
	authorships?: { author?: { display_name?: string } }[];
	primary_location?: { source?: { display_name?: string } | null; landing_page_url?: string | null } | null;
	biblio?: { volume?: string | null; issue?: string | null; first_page?: string | null; last_page?: string | null };
	abstract_inverted_index?: Record<string, number[]> | null;
	concepts?: { display_name: string; score: number }[];
	keywords?: { display_name: string }[];
	cited_by_count?: number;
};

/** OpenAlex gives the abstract as word → positions; back to text. */
export function abstractText(inv: Record<string, number[]> | null | undefined): string {
	if (!inv) return '';
	const at: string[] = [];
	for (const [w, ps] of Object.entries(inv)) for (const p of ps) at[p] = w;
	return at.filter(Boolean).join(' ');
}

/** "Yau, Sheree" from "Sheree Yau". */
export function lastFirst(name: string): string {
	const parts = name.trim().split(/\s+/);
	if (parts.length < 2) return name.trim();
	const last = parts.pop()!;
	return `${last}, ${parts.join(' ')}`;
}

export function fromWork(w: Work, today: string, source: string): Found | null {
	const title = (w.title ?? w.display_name ?? '').replace(/<[^>]+>/g, '').trim();
	if (!title) return null;
	const doi = (w.doi ?? '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').toLowerCase();
	const b = w.biblio ?? {};
	const m: PaperInfo = {
		id: doi ? `doi:${doi}` : `oa:${(w.id ?? '').split('/').pop()}`,
		doi: doi || undefined,
		authors: (w.authorships ?? [])
			.map((a) => a.author?.display_name)
			.filter((x): x is string => !!x)
			.slice(0, 25)
			.map(lastFirst)
			.join('; '),
		year: w.publication_year ? String(w.publication_year) : undefined,
		journal: w.primary_location?.source?.display_name ?? undefined,
		abstract: abstractText(w.abstract_inverted_index).slice(0, 1500) || undefined,
		url: w.primary_location?.landing_page_url ?? (doi ? `https://doi.org/${doi}` : undefined),
		volume: b.volume ?? undefined,
		issue: b.issue ?? undefined,
		pages: b.first_page ? (b.last_page ? `${b.first_page}-${b.last_page}` : b.first_page) : undefined,
		keywords: [...(w.keywords ?? []).map((k) => k.display_name), ...(w.concepts ?? []).filter((c) => c.score > 0.4).map((c) => c.display_name)].slice(0, 10),
		kind: w.type === 'article' ? 'journalArticle' : w.type,
		found: today,
		source,
		status: 'Suggested'
	};
	for (const k of Object.keys(m) as (keyof PaperInfo)[]) if (m[k] === undefined || m[k] === '') delete m[k];
	return { title, m };
}

const OA = 'https://api.openalex.org/works';

/** Searches OpenAlex. `since` (YYYY-MM-DD) keeps only works published from that day. */
export async function searchOpenAlex(query: string, get: Get, opts: { since?: string; perPage?: number; mailto?: string; today: string; source: string }): Promise<Found[]> {
	const filters = ['has_abstract:true', ...(opts.since ? [`from_publication_date:${opts.since}`] : [])];
	const params = new URLSearchParams({ search: query, filter: filters.join(','), per_page: String(opts.perPage ?? 10), sort: 'relevance_score:desc' });
	if (opts.mailto) params.set('mailto', opts.mailto);
	const r = (await get(`${OA}?${params}`)) as { results?: Work[] };
	return (r.results ?? []).map((w) => fromWork(w, opts.today, opts.source)).filter((x): x is Found => !!x);
}

/** Same article? By DOI, else by title. */
export function sameArticle(a: { title: string; m: PaperInfo }, b: { title: string; m: PaperInfo }): boolean {
	if (a.m.doi && b.m.doi) return a.m.doi.toLowerCase() === b.m.doi.toLowerCase();
	const n = (s: string) => words(s).join(' ');
	return n(a.title) === n(b.title);
}
