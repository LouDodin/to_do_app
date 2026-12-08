// The Bibliography's settings, as stored (7 Dec 2026): checked and turned to and from text. Pure:
// the store (stores/bibliography.svelte.ts) keeps them on the device and in the account.
import { DEFAULT_STATUSES, type Topic } from './bibliography';

export const BIB_KEY = 'tasks_bibliography';
export type BibFilter = { topics: string[]; statuses: string[]; sources: string[] };
export type BibRequest = { q: string; on: string; done?: string };
export type BibSettings = {
	topics: Topic[];
	focus: string;
	focusByUser: boolean;
	statuses: string[];
	watch: boolean;
	watchedOn: string;
	requests: BibRequest[];
	recent: string[];
	filter: BibFilter;
	removedTopics: string[];
	mailto: string;
};

const strs = (v: unknown, max = 200, len = 120) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, len)).filter(Boolean))].slice(0, max) : []);

export function cleanBib(v: unknown): BibSettings {
	const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
	const topics: Topic[] = Array.isArray(o.topics)
		? o.topics
				.filter((t): t is Record<string, unknown> => !!t && typeof t === 'object' && typeof (t as { name?: unknown }).name === 'string')
				.map((t) => ({ name: String(t.name).trim().slice(0, 80), keywords: strs(t.keywords, 40, 80), ...(typeof t.proposed === 'string' ? { proposed: t.proposed } : {}) }))
				.filter((t) => t.name)
		: [];
	const seen = new Set<string>();
	const f = (o.filter && typeof o.filter === 'object' ? o.filter : {}) as Record<string, unknown>;
	return {
		topics: topics.filter((t) => !seen.has(t.name.toLowerCase()) && seen.add(t.name.toLowerCase())),
		focus: typeof o.focus === 'string' ? o.focus.slice(0, 600) : '',
		focusByUser: o.focusByUser === true,
		statuses: strs(o.statuses, 20, 40).length ? strs(o.statuses, 20, 40) : [...DEFAULT_STATUSES],
		watch: o.watch !== false,
		watchedOn: typeof o.watchedOn === 'string' ? o.watchedOn : '',
		requests: Array.isArray(o.requests)
			? o.requests.filter((r): r is BibRequest => !!r && typeof (r as BibRequest).q === 'string').map((r) => ({ q: r.q.slice(0, 300), on: String(r.on ?? ''), ...(r.done ? { done: String(r.done) } : {}) })).slice(-50)
			: [],
		recent: strs(o.recent, 14, 200),
		filter: { topics: strs(f.topics), statuses: strs(f.statuses), sources: strs(f.sources) },
		removedTopics: strs(o.removedTopics),
		mailto: typeof o.mailto === 'string' ? o.mailto.slice(0, 120) : ''
	};
}

/** "Topic: keyword, keyword" lines <-> topics (the settings box). */
export function topicsToText(t: Topic[]): string {
	return t.map((x) => (x.keywords.length ? `${x.name}: ${x.keywords.join(', ')}` : x.name)).join('\n');
}
export function textToTopics(text: string, before: Topic[]): Topic[] {
	return text
		.split('\n')
		.map((l) => l.trim())
		.filter(Boolean)
		.map((l) => {
			const i = l.indexOf(':');
			const name = (i > 0 ? l.slice(0, i) : l).trim();
			const keywords = i > 0 ? l.slice(i + 1).split(',').map((k) => k.trim()).filter(Boolean) : [];
			const old = before.find((b) => b.name.toLowerCase() === name.toLowerCase());
			return { name, keywords, ...(old?.proposed && old.keywords.join() === keywords.join() ? { proposed: old.proposed } : {}) };
		});
}
