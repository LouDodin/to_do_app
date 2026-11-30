import { describe, it, expect } from 'vitest';
import { occurrences, ruleFrom, moveRuleAll, tidy, readPlanner, emptyPlanner, hasSlot } from './plannerSlots';
import type { VikunjaTask } from '../types';

const T = (id: number, o: Partial<VikunjaTask> = {}) => ({ id, title: `t${id}`, done: false, project_id: 1, labels: [], ...o }) as VikunjaTask;
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m); // December 2026: Mon 7, Mon 14
const week = (d: number) => [at(d, 0), at(d + 7, 0)] as const;

describe('planner slots (30 Nov 2026)', () => {
	it('a planned task is one slot; extra slots add to it', () => {
		const t = T(1, { start_date: at(8, 9).toISOString(), end_date: at(8, 10).toISOString() });
		const data = { ...emptyPlanner(), slots: { '1': [{ id: 'a', s: at(10, 14).toISOString(), e: at(10, 15).toISOString() }] } };
		const o = occurrences([t], data, ...week(7));
		expect(o.map((x) => [x.kind, x.start.getDate()])).toEqual([['main', 8], ['extra', 10]]);
		expect(hasSlot(T(2), data)).toBe(false);
		expect(hasSlot(t, emptyPlanner())).toBe(true);
	});
	it('a weekly rule: every Monday and Wednesday, a week changed, a week skipped, until a day', () => {
		const t = T(3, { start_date: at(7, 18).toISOString(), end_date: at(7, 19).toISOString() });
		const r = ruleFrom(at(7, 18), at(7, 19), [0, 2], undefined, true); // made from the task's own slot
		expect(r).toMatchObject({ days: [0, 2], start: '18:00', min: 60, from: '2026-12-07', main: true });
		expect(ruleFrom(at(9, 18), at(9, 19)).from).toBe('2026-12-07'); // from the Monday of its week
		const data = { ...emptyPlanner(), rules: { '3': { ...r, skip: { '2026-12-09': true as const }, moved: { '2026-12-14': { s: at(15, 8).toISOString(), e: at(15, 9).toISOString() } } } } };
		expect(occurrences([t], data, ...week(7)).map((x) => [x.kind, x.start.getDate(), x.start.getHours()])).toEqual([['rule', 7, 18]]);
		// The Monday of the next week was moved to Tuesday 8:00 for that week only.
		expect(occurrences([t], data, ...week(14)).map((x) => [x.start.getDate(), x.start.getHours()])).toEqual([[15, 8], [16, 18]]);
		const until = { ...data, rules: { '3': { ...data.rules['3'], until: '2026-12-14' } } };
		expect(occurrences([t], until, ...week(14)).map((x) => x.start.getDate())).toEqual([15]);
		expect(occurrences([T(3, { done: true })], data, ...week(14))).toEqual([]);
		// A repeat made from an extra slot leaves the task's own slot in the grid.
		const other = { ...data, rules: { '3': { ...data.rules['3'], main: undefined } } };
		expect(occurrences([t], other, ...week(7)).map((x) => x.kind)).toEqual(['main', 'rule']);
	});
	it('ticked slots are kept by key', () => {
		const t = T(4);
		const r = ruleFrom(at(7, 18), at(7, 19));
		const data = { ...emptyPlanner(), rules: { '4': r }, done: { '4:r:2026-12-07': '2026-12-07' } };
		expect(occurrences([t], data, ...week(7))[0].done).toBe(true);
		expect(occurrences([t], data, ...week(14))[0].done).toBe(false);
	});
	it('changing every week: time, length and weekday follow', () => {
		const r = ruleFrom(at(7, 18), at(7, 19), [0, 2]);
		expect(moveRuleAll(r, '2026-12-07', at(8, 17, 30), at(8, 19))).toMatchObject({ days: [1, 2], start: '17:30', min: 90 });
	});
	it('old ticks go; stored data is checked', () => {
		const d = tidy({ ...emptyPlanner(), done: { a: '2026-01-01', b: '2026-11-29' } }, new Date(2026, 10, 30));
		expect(Object.keys(d.done)).toEqual(['b']);
		expect(readPlanner({ slots: { 1: [{ id: 'a', s: 'x', e: 'y' }] }, rules: { 2: { days: [9, 1], start: '9:00', min: 60, from: '2026-12-01' } }, done: 5 })).toEqual(emptyPlanner());
		expect(readPlanner({ rules: { 2: { days: [9, 1], start: '09:00', min: 5, from: '2026-12-01' } } }).rules['2']).toMatchObject({ days: [1], min: 15 });
	});
});
