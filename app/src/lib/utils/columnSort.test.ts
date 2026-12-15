import { describe, it, expect } from 'vitest';
import { sortRows, nextSort } from './columnSort';

describe('sorting by a column', () => {
	const rows = [{ t: 'b', y: '2010' }, { t: '', y: '' }, { t: 'A', y: '9' }, { t: 'c', y: '2024' }];
	it('sorts text and numbers naturally, empty cells last both ways', () => {
		expect(sortRows(rows, (r) => r.t, 'asc').map((r) => r.t)).toEqual(['A', 'b', 'c', '']);
		expect(sortRows(rows, (r) => r.t, 'desc').map((r) => r.t)).toEqual(['c', 'b', 'A', '']);
		expect(sortRows(rows, (r) => r.y, 'desc').map((r) => r.y)).toEqual(['2024', '2010', '9', '']);
		expect(sortRows([{ v: ['x', 'a'] }, { v: [] }, { v: ['b'] }], (r) => r.v, 'asc').map((r) => r.v.join())).toEqual(['b', 'x,a', '']);
	});
	it('first click, reversed, then the page order', () => {
		expect(nextSort(null, 'year', 'desc')).toEqual({ key: 'year', dir: 'desc' });
		expect(nextSort({ key: 'year', dir: 'desc' }, 'year', 'desc')).toEqual({ key: 'year', dir: 'asc' });
		expect(nextSort({ key: 'year', dir: 'asc' }, 'year', 'desc')).toBeNull();
		expect(nextSort({ key: 'year', dir: 'asc' }, 'title')).toEqual({ key: 'title', dir: 'asc' });
	});
});
