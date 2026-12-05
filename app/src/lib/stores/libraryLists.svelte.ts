// The Library's own lists (5 Dec 2026, Lou): the types, the themes and the statuses an item can
// have, kept in the account (frontend_settings.tasks_library_lists) so every device has the same.
// Add or remove a value at any time; removing one empties it on every item that had it.
import { api } from '../api/client';
import { setFrontendSetting } from '../api/userSettings';
import { isConfigured } from '../api/config';
import { LIBRARY_TYPES, LIBRARY_STATUSES } from '../utils/taskMeta';

export type ListKind = 'types' | 'themes' | 'statuses';
export type LibraryLists = Record<ListKind, string[]>;
const KEY = 'tasks_library_lists';
export const KINDS: { kind: ListKind; name: string; one: string }[] = [
	{ kind: 'types', name: 'Types', one: 'type' },
	{ kind: 'themes', name: 'Themes', one: 'theme' },
	{ kind: 'statuses', name: 'Statuses', one: 'status' }
];
const defaults = (): LibraryLists => ({ types: [...LIBRARY_TYPES], themes: [], statuses: [...LIBRARY_STATUSES] });

/** A stored value, checked: strings only, trimmed, no duplicates (whatever the capitals). */
export function cleanLists(v: unknown): LibraryLists {
	const d = defaults();
	if (!v || typeof v !== 'object') return d;
	const out = {} as LibraryLists;
	for (const k of ['types', 'themes', 'statuses'] as ListKind[]) {
		const x = (v as Record<string, unknown>)[k];
		if (!Array.isArray(x)) {
			out[k] = d[k];
			continue;
		}
		const seen = new Set<string>();
		out[k] = x
			.filter((y): y is string => typeof y === 'string')
			.map((y) => y.trim().slice(0, 60))
			.filter((y) => y && !seen.has(y.toLowerCase()) && seen.add(y.toLowerCase()))
			.slice(0, 80);
	}
	return out;
}

function readLocal(): LibraryLists {
	try {
		const s = localStorage.getItem(KEY);
		return s ? cleanLists(JSON.parse(s)) : defaults();
	} catch {
		return defaults();
	}
}
function writeLocal(l: LibraryLists) {
	try {
		localStorage.setItem(KEY, JSON.stringify(l));
	} catch {
		/* kept for this visit */
	}
}

export const libraryLists = $state({ lists: readLocal() });

export async function loadLibraryLists(): Promise<void> {
	if (!isConfigured()) return;
	try {
		const user = await api.get<{ settings?: { frontend_settings?: Record<string, unknown> } }>('/api/v1/user');
		const remote = user.settings?.frontend_settings?.[KEY];
		if (remote !== undefined) {
			libraryLists.lists = cleanLists(remote);
			writeLocal(libraryLists.lists);
		}
	} catch {
		/* offline: the device's copy */
	}
}

async function save(next: LibraryLists) {
	libraryLists.lists = cleanLists(next);
	writeLocal(libraryLists.lists);
	await setFrontendSetting(KEY, libraryLists.lists).catch(() => undefined);
}

/** Adds a value at the end of a list (nothing if it is already there). Returns its spelling in the list. */
export async function addListValue(kind: ListKind, value: string): Promise<string | null> {
	const v = value.trim().slice(0, 60);
	if (!v) return null;
	const there = libraryLists.lists[kind].find((x) => x.toLowerCase() === v.toLowerCase());
	if (there) return there;
	await save({ ...libraryLists.lists, [kind]: [...libraryLists.lists[kind], v] });
	return v;
}

/** Takes a value off a list (the items that had it are emptied by the caller: actions/library.ts). */
export async function removeListValue(kind: ListKind, value: string): Promise<void> {
	await save({ ...libraryLists.lists, [kind]: libraryLists.lists[kind].filter((x) => x !== value) });
}

/** Moves a value up or down its list. */
export async function moveListValue(kind: ListKind, value: string, by: -1 | 1): Promise<void> {
	const l = [...libraryLists.lists[kind]];
	const i = l.indexOf(value);
	const j = i + by;
	if (i < 0 || j < 0 || j >= l.length) return;
	[l[i], l[j]] = [l[j], l[i]];
	await save({ ...libraryLists.lists, [kind]: l });
}
