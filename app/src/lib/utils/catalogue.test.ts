import { describe, it, expect } from 'vitest';
import { lookUp } from './catalogue';

const snak = (id: string) => ({ mainsnak: { datavalue: { value: { id } } } });
function fake(map: Record<string, unknown>) {
	const asked: string[] = [];
	const get = async (url: string) => {
		asked.push(url);
		for (const [k, v] of Object.entries(map)) if (url.includes(k)) return v;
		return {};
	};
	return { get, asked };
}

describe('catalogue look-up', () => {
	it('a book: its author and year, nothing else', async () => {
		const { get, asked } = fake({
			wbsearchentities: { search: [{ id: 'Q1' }] },
			'ids=Q1&': { entities: { Q1: { id: 'Q1', claims: { P31: [snak('Q7725634')], P50: [snak('Q9')], P577: [{ mainsnak: { datavalue: { value: { time: '+1949-06-08T00:00:00Z' } } } }] } } } },
			'ids=Q9&': { entities: { Q9: { labels: { en: { value: 'George Orwell' } } } } }
		});
		expect(await lookUp('1984', get)).toEqual({ author: 'George Orwell', year: '1949' });
		expect(asked.every((u) => u.startsWith('https://www.wikidata.org/') || u.startsWith('https://openlibrary.org/'))).toBe(true);
	});
	it('a film: its director', async () => {
		const { get } = fake({
			wbsearchentities: { search: [{ id: 'Q2' }] },
			'ids=Q2&': { entities: { Q2: { id: 'Q2', claims: { P31: [snak('Q11424')], P57: [snak('Q8')] } } } },
			'ids=Q8&': { entities: { Q8: { labels: { fr: { value: 'Agnès Varda' } } } } }
		});
		expect(await lookUp('Cléo de 5 à 7', get)).toEqual({ author: 'Agnès Varda' });
	});
	it('falls back to Open Library, and to nothing', async () => {
		const { get } = fake({ 'openlibrary.org': { docs: [{ author_name: ['Ursula K. Le Guin'], first_publish_year: 1969 }] } });
		expect(await lookUp('The Left Hand of Darkness', get)).toEqual({ author: 'Ursula K. Le Guin', year: '1969' });
		expect(await lookUp('zzz', async () => ({}))).toBeNull();
		expect(await lookUp('x', async () => { throw new Error('offline'); })).toBeNull();
	});
});
