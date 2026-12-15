import { describe, it, expect } from 'vitest';
import { words, topicsOf, rank, goodEnough, articleOfTheDay, toBibtex, citeKey, fromWork, abstractText, searchOpenAlex, sameArticle, claudeChoices, pdfNeeded, CLAUDE_STATES, type Paper } from './bibliography';
import { parseTaskDescription, buildTaskDescription } from './taskMeta';
import { cleanBib, textToTopics, topicsToText } from './bibSettings';

const P = (id: number, title: string, m: Paper['m'] = {}, notes = ''): Paper => ({ id, title, m, notes, done: false });
const db = [
	P(1, 'Rapid diversification of coevolving marine Synechococcus and a virus', { authors: 'Marston, Martha; Pierciey, Francis', year: '2012', journal: 'PNAS', status: 'Read', doi: '10.1073/pnas.1200132109', key: 'Marston2012' }),
	P(2, 'A thermal trade-off between viral production and degradation drives virus–phytoplankton population dynamics', { authors: 'Demory, David; Weitz, Joshua', year: '2021', status: 'To read', abstract: 'Temperature shapes the infection of Micromonas by prasinoviruses.' }),
	P(3, 'Bayesian inference of ODE models with Stan', { year: '2019', status: 'To read', tags: ['parameter estimation'] }),
	P(4, 'Costs of resistance in phytoplankton hosts', { year: '2020', status: 'Suggested', abstract: 'Resistance to viruses carries a growth cost.' })
];

describe('words', () => {
	it('stems and drops small words', () => {
		expect(words('The viruses infected hosts')).toEqual(['virus', 'infect', 'host']);
		expect(words('Évolution thermique')).toEqual(['evolution', 'thermique']);
	});
});

describe('topics', () => {
	const topics = [
		{ name: 'Coevolution', keywords: ['arms race', 'coevolving'] },
		{ name: 'Temperature', keywords: ['thermal'] },
		{ name: 'Inference', keywords: ['Bayesian', 'parameter estimation'] }
	];
	it('from keywords in the title, abstract or tags, plus the user’s own', () => {
		expect(topicsOf(db[0], topics)).toEqual(['Coevolution']);
		expect(topicsOf(db[1], topics)).toEqual(['Temperature']);
		expect(topicsOf(db[2], topics)).toEqual(['Inference']);
		expect(topicsOf({ ...db[3], m: { ...db[3].m, topics: ['Mine'] } }, topics)).toEqual(['Mine']);
	});
	it('a keyword of several words matches only as a phrase', () => {
		expect(topicsOf(P(9, 'A race of arms', {}), topics)).toEqual([]);
	});
});

describe('ranking', () => {
	it('the best article for a question first', () => {
		const r = rank('thermal virus production', db);
		expect(r[0].p.id).toBe(2);
		expect(goodEnough(r[0], 'thermal virus production')).toBe(true);
	});
	it('nothing good: says so', () => {
		const r = rank('single-cell RNA sequencing of diatoms', db);
		expect(goodEnough(r[0], 'single-cell RNA sequencing of diatoms')).toBe(false);
	});
	it('the article of the day is unread, stable for the day, and skips recent ones', () => {
		const a = articleOfTheDay(db, 'virus temperature resistance cost', [], '2026-12-07');
		expect(a).not.toBeNull();
		expect(a!.p.m.status).not.toBe('Read');
		expect(articleOfTheDay(db, 'virus temperature resistance cost', [], '2026-12-07')!.p.id).toBe(a!.p.id);
		const b = articleOfTheDay(db, 'virus temperature resistance cost', [], '2026-12-07', [a!.p.m.id ?? String(a!.p.id)]);
		expect(b!.p.id).not.toBe(a!.p.id);
	});
	it('no focus, no topics: nothing', () => {
		expect(articleOfTheDay(db, '', [], '2026-12-07')).toBeNull();
	});
});

describe('BibTeX', () => {
	it('keeps the known key, makes the others, escapes', () => {
		const b = toBibtex([db[0], db[1], P(5, 'R&D of 100% things', { authors: 'Yau, Sheree', year: '2020' })]);
		expect(b).toContain('@article{Marston2012,');
		expect(b).toContain('author = {Marston, Martha and Pierciey, Francis}');
		expect(b).toContain('@article{Demory2021Thermal,');
		expect(b).toContain('title = {{R\\&D of 100\\% things}}');
		expect(b).toContain('doi = {10.1073/pnas.1200132109}');
	});
	it('two keys never clash', () => {
		const taken = new Set(['Demory2021Thermal']);
		expect(citeKey(db[1], taken)).toBe('Demory2021Thermala');
	});
});

describe('OpenAlex', () => {
	const work = {
		id: 'https://openalex.org/W1',
		doi: 'https://doi.org/10.1038/X.1',
		title: 'Virus <i>evolution</i>',
		publication_year: 2025,
		type: 'article',
		authorships: [{ author: { display_name: 'Sheree Yau' } }],
		primary_location: { source: { display_name: 'ISME J' }, landing_page_url: 'https://x.org' },
		biblio: { volume: '3', first_page: '10', last_page: '20' },
		abstract_inverted_index: { Hosts: [0], resist: [1], viruses: [2] }
	};
	it('reads a work', () => {
		const f = fromWork(work, '2026-12-07', 'Watch')!;
		expect(f.title).toBe('Virus evolution');
		expect(f.m).toMatchObject({ id: 'doi:10.1038/x.1', doi: '10.1038/x.1', authors: 'Yau, Sheree', year: '2025', journal: 'ISME J', pages: '10-20', abstract: 'Hosts resist viruses', found: '2026-12-07', status: 'Suggested' });
		expect(abstractText(null)).toBe('');
	});
	it('sends only the words, to OpenAlex', async () => {
		const asked: string[] = [];
		const r = await searchOpenAlex('virus temperature', async (u) => (asked.push(u), { results: [work] }), { today: '2026-12-07', source: 'Search', since: '2026-10-01' });
		expect(r).toHaveLength(1);
		expect(asked[0].startsWith('https://api.openalex.org/works?')).toBe(true);
		expect(asked[0]).toContain('from_publication_date%3A2026-10-01');
	});
	it('same article by DOI or title', () => {
		expect(sameArticle({ title: 'a', m: { doi: '10.1/A' } }, { title: 'b', m: { doi: '10.1/a' } })).toBe(true);
		expect(sameArticle({ title: 'The Virus!', m: {} }, { title: 'the virus', m: {} })).toBe(true);
	});
});

describe('the [paper] line', () => {
	it('is hidden and kept with the other lines', () => {
		const d = buildTaskDescription({ waiting: { what: 'Bob', on: null }, library: null, paper: { id: 'doi:1', status: 'Read', topics: ['A', 'A', ''] } }, 'my notes');
		const { meta, rest } = parseTaskDescription(d);
		expect(rest).toBe('my notes');
		expect(meta.waiting?.what).toBe('Bob');
		expect(meta.paper).toEqual({ id: 'doi:1', status: 'Read', topics: ['A'] });
	});
	it('reads the line the Mac writes (first, before the others)', () => {
		const { meta, rest } = parseTaskDescription('[paper] {"id":"x","authors":"A; B"}\n[waiting-for] Bob\nnotes');
		expect(meta.paper?.authors).toBe('A; B');
		expect(meta.waiting?.what).toBe('Bob');
		expect(rest).toBe('notes');
	});
});

describe('settings', () => {
	it('topics as text and back', () => {
		const t = textToTopics('Coevolution: arms race, resistance\nTemperature\n', []);
		expect(t).toEqual([{ name: 'Coevolution', keywords: ['arms race', 'resistance'] }, { name: 'Temperature', keywords: [] }]);
		expect(topicsToText(t)).toBe('Coevolution: arms race, resistance\nTemperature');
	});
	it('a damaged value gives the defaults', () => {
		const s = cleanBib({ topics: [{ name: 'A' }, { name: 'a' }, 3], statuses: 'x' });
		expect(s.topics).toEqual([{ name: 'A', keywords: [] }]);
		expect(s.statuses[0]).toBe('Suggested');
		expect(s.watch).toBe(true);
	});
});

describe('paper pipeline fields (15 Dec 2026)', () => {
	it('offers the user only his own Claude values, plus the current one set by the Mac', () => {
		expect(claudeChoices()).toEqual(['', 'To prepare', 'Reviewed by Lou']);
		expect(claudeChoices('Prepared by Claude')).toEqual(['', 'To prepare', 'Reviewed by Lou', 'Prepared by Claude']);
		expect(claudeChoices('To prepare')).toEqual(['', 'To prepare', 'Reviewed by Lou']);
		expect(CLAUDE_STATES).toContain('Reviewed · Anki updated');
	});
	it('shows PDF needed only while there is no file', () => {
		expect(pdfNeeded({ pdf: 'Needed' })).toBe(true);
		expect(pdfNeeded({ pdf: 'needed', file: 'papers/X.pdf' })).toBe(false);
		expect(pdfNeeded({})).toBe(false);
	});
	it('keeps the Claude and PDF fields in the hidden [paper] line', () => {
		const d = buildTaskDescription({ waiting: null, library: null, paper: { id: 'doi:x', claude: 'To prepare', claude_date: '2026-12-15', pdf: 'Needed' } }, 'notes');
		const back = parseTaskDescription(d).meta.paper;
		expect(back?.claude).toBe('To prepare');
		expect(back?.claude_date).toBe('2026-12-15');
		expect(back?.pdf).toBe('Needed');
	});
});
