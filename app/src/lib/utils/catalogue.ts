// Who made it, and when (5 Dec 2026, Lou: "complete automatically the authors of books etc.; don't
// complete with links or whatever"): a title is looked up in two free public catalogues, Wikidata
// (books, films, series, documentaries, podcasts, games) and Open Library (books), straight from
// the device. Only the title is sent. The answer gives the author (or director, creator) and the
// year, nothing else. The PC does the same each night for items not looked up yet
// (automations/library.py). `get` is injected so tests run without the network.
export type Found = { author?: string; year?: string };
type Get = (url: string) => Promise<unknown>;

const TYPES: Record<string, string[]> = {
	Film: ['Q11424', 'Q24869', 'Q202866', 'Q506240', 'Q1054574', 'Q130232', 'Q24862', 'Q17123180'],
	Documentary: ['Q93204', 'Q3383113', 'Q15416'],
	Series: ['Q5398426', 'Q581714', 'Q1259759', 'Q63952888', 'Q526877', 'Q21191270', 'Q117467246'],
	Book: ['Q7725634', 'Q571', 'Q47461344', 'Q8261', 'Q1667921', 'Q277759', 'Q49084', 'Q1004', 'Q725377', 'Q21198342', 'Q5185279', 'Q112983', 'Q35760'],
	Podcast: ['Q24634210', 'Q61855877'],
	Game: ['Q7889', 'Q131436', 'Q11410']
};
const MAKERS: Record<string, string[]> = { Book: ['P50'], Film: ['P57'], Documentary: ['P57'], Series: ['P170', 'P57'], Game: ['P178', 'P170'], Podcast: ['P371', 'P170'] };

type Claim = { mainsnak?: { datavalue?: { value?: unknown } } };
type Entity = { id?: string; claims?: Record<string, Claim[]>; labels?: Record<string, { value: string }> };
const ids = (e: Entity, p: string) =>
	(e.claims?.[p] ?? []).map((c) => (c.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id).filter((x): x is string => !!x);
const label = (e: Entity | undefined) => e?.labels?.en?.value ?? e?.labels?.fr?.value ?? Object.values(e?.labels ?? {})[0]?.value;
function year(e: Entity): string | undefined {
	for (const p of ['P577', 'P580', 'P571'])
		for (const c of e.claims?.[p] ?? []) {
			const t = (c.mainsnak?.datavalue?.value as { time?: string } | undefined)?.time;
			const m = typeof t === 'string' ? /^[+-](\d{4})/.exec(t) : null;
			if (m) return m[1];
		}
}
const W = 'https://www.wikidata.org/w/api.php?format=json&origin=*';

export async function wikidata(title: string, get: Get): Promise<Found | null> {
	const q = encodeURIComponent(title);
	let found: string[] = [];
	for (const lang of ['fr', 'en']) {
		const r = (await get(`${W}&action=wbsearchentities&search=${q}&language=${lang}&uselang=en&type=item&limit=6`)) as { search?: { id: string }[] };
		found = [...new Set((r.search ?? []).map((s) => s.id))];
		if (found.length) break;
	}
	if (!found.length) return null;
	const ents = ((await get(`${W}&action=wbgetentities&ids=${found.slice(0, 8).join('|')}&props=claims|labels&languages=en|fr`)) as { entities?: Record<string, Entity> }).entities ?? {};
	for (const id of found.slice(0, 8)) {
		const e = ents[id];
		if (!e) continue;
		const p31 = new Set(ids(e, 'P31'));
		const kind = Object.keys(TYPES).find((k) => TYPES[k].some((x) => p31.has(x)));
		if (!kind) continue;
		let makers: string[] = [];
		for (const p of MAKERS[kind] ?? []) if ((makers = ids(e, p)).length) break;
		const out: Found = {};
		const y = year(e);
		if (y) out.year = y;
		if (makers.length) {
			const names = ((await get(`${W}&action=wbgetentities&ids=${makers.slice(0, 3).join('|')}&props=labels&languages=en|fr`)) as { entities?: Record<string, Entity> }).entities ?? {};
			const a = makers.slice(0, 3).map((m) => label(names[m])).filter(Boolean).join(', ');
			if (a) out.author = a;
		}
		return out.author || out.year ? out : null;
	}
	return null;
}

export async function openLibrary(title: string, get: Get): Promise<Found | null> {
	const r = (await get(`https://openlibrary.org/search.json?limit=1&fields=author_name,first_publish_year&q=${encodeURIComponent(title)}`)) as { docs?: { author_name?: string[]; first_publish_year?: number }[] };
	const d = r.docs?.[0];
	if (!d) return null;
	const out: Found = {};
	if (d.author_name?.length) out.author = d.author_name.slice(0, 2).join(', ');
	if (d.first_publish_year) out.year = String(d.first_publish_year);
	return out.author || out.year ? out : null;
}

const fetchJson: Get = async (url) => {
	const ctl = new AbortController();
	const t = setTimeout(() => ctl.abort(), 12_000);
	try {
		const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
		if (!r.ok) throw new Error(String(r.status));
		return await r.json();
	} finally {
		clearTimeout(t);
	}
};

/** The author and year of a title, or null (not found, or no catalogue reachable). */
export async function lookUp(title: string, get: Get = fetchJson): Promise<Found | null> {
	const t = title.replace(/\s+/g, ' ').trim();
	if (!t) return null;
	for (const source of [wikidata, openLibrary]) {
		try {
			const f = await source(t, get);
			if (f) return f;
		} catch {
			/* that catalogue is out of reach: the next one */
		}
	}
	return null;
}
