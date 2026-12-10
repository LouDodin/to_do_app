import { describe, it, expect } from 'vitest';
import { cleanBib, topicsToText, textToTopics } from './bibSettings';
import { DEFAULT_STATUSES } from './bibliography';

describe('cleanBib', () => {
	it('fills in sensible defaults from nothing', () => {
		const s = cleanBib(undefined);
		expect(s.topics).toEqual([]);
		expect(s.focus).toBe('');
		expect(s.statuses).toEqual(DEFAULT_STATUSES);
		expect(s.watch).toBe(true);
		expect(s.filter).toEqual({ topics: [], statuses: [], sources: [] });
	});
	it('drops topics with no name, and de-duplicates by name case-insensitively', () => {
		const s = cleanBib({ topics: [{ name: 'Phages', keywords: ['lysis'] }, { name: 'phages', keywords: ['other'] }, { name: '  ' }, { keywords: ['x'] }, 'junk'] });
		expect(s.topics).toEqual([{ name: 'Phages', keywords: ['lysis'] }]);
	});
	it('keeps a topic\'s "proposed" field only when it is a string', () => {
		const s = cleanBib({ topics: [{ name: 'A', keywords: [], proposed: 'why' }, { name: 'B', keywords: [], proposed: 3 }] });
		expect(s.topics[0]).toEqual({ name: 'A', keywords: [], proposed: 'why' });
		expect(s.topics[1]).toEqual({ name: 'B', keywords: [] });
	});
	it('falls back to the default statuses when none are given or all are junk', () => {
		expect(cleanBib({ statuses: [] }).statuses).toEqual(DEFAULT_STATUSES);
		expect(cleanBib({ statuses: [1, null, ''] }).statuses).toEqual(DEFAULT_STATUSES);
		expect(cleanBib({ statuses: ['Draft'] }).statuses).toEqual(['Draft']);
	});
	it('treats watch as on unless explicitly false', () => {
		expect(cleanBib({}).watch).toBe(true);
		expect(cleanBib({ watch: false }).watch).toBe(false);
		expect(cleanBib({ watch: 'nope' }).watch).toBe(true);
	});
	it('keeps only well-shaped requests, most recent 50', () => {
		const requests = Array.from({ length: 55 }, (_, i) => ({ q: `q${i}`, on: '2026-12-01' }));
		const s = cleanBib({ requests: [...requests, { on: '2026-12-01' } /* no q: dropped */] });
		expect(s.requests.length).toBe(50);
		expect(s.requests[0].q).toBe('q5');
		expect(s.requests.at(-1)!.q).toBe('q54');
	});
	it('is not fooled by a non-object input', () => {
		expect(cleanBib('junk').topics).toEqual([]);
		expect(cleanBib(null).statuses).toEqual(DEFAULT_STATUSES);
	});
});

describe('topicsToText / textToTopics', () => {
	it('round-trips topics with and without keywords', () => {
		const topics = [{ name: 'Phages', keywords: ['lysis', 'host range'] }, { name: 'Bare topic', keywords: [] }];
		const text = topicsToText(topics);
		expect(text).toBe('Phages: lysis, host range\nBare topic');
		expect(textToTopics(text, [])).toEqual(topics);
	});
	it('ignores blank lines and trims whitespace', () => {
		expect(textToTopics('  Phages : lysis ,  host range  \n\n  Bare  \n', [])).toEqual([
			{ name: 'Phages', keywords: ['lysis', 'host range'] },
			{ name: 'Bare', keywords: [] }
		]);
	});
	it('keeps a topic\'s "proposed" note only when its keywords did not change', () => {
		const before = [{ name: 'Phages', keywords: ['lysis'], proposed: 'from the night watch' }];
		expect(textToTopics('Phages: lysis', before)[0]).toEqual({ name: 'Phages', keywords: ['lysis'], proposed: 'from the night watch' });
		expect(textToTopics('Phages: lysis, new', before)[0]).toEqual({ name: 'Phages', keywords: ['lysis', 'new'] });
	});
});
