import { describe, it, expect } from 'vitest';
import { parseUsage, weeks, kinds, kindName, dayRows, projectedWeek, hourGrid } from './usageData';

const enc = (o: unknown) => `<p>x</p><pre data-orga-json="usage/1">${btoa(JSON.stringify(o))}</pre>`;
const m = (iso: string) => Math.floor(Date.parse(iso) / 60000);

describe('usageData', () => {
	it('reads the block and ignores a damaged one', () => {
		expect(parseUsage(enc({ now: { week: 38 } }))?.now?.week).toBe(38);
		expect(parseUsage('<pre data-orga-json="usage/1">%%%</pre>')).toBeNull();
		expect(parseUsage(null)).toBeNull();
	});
	it('splits the readings into weeks at each reset', () => {
		const d = { readings: [[m('2026-12-08T10:00Z'), 5, 60, 0, 1], [m('2026-12-09T10:00Z'), 5, 72, 0, 1], [m('2026-12-10T14:00Z'), 5, 3, 0, 1], [m('2026-12-14T12:00Z'), 5, 38, 0, 1]] as [number, number, number, number, number][] };
		const w = weeks({ ...d, now: { week_resets_at: '2026-12-17T12:00:00Z' } }, Date.parse('2026-12-14T12:00Z'));
		expect(w.map((x) => x.used)).toEqual([72, 38]);
		expect(w[0].partial).toBe(true);
		expect(w[1].partial).toBe(true);
	});
	it('groups kinds without their job and sorts them', () => {
		expect(kindName('night review (night-shift)')).toBe('night review');
		const d = { days: { '2026-12-13': { automated: { 'night review (night-shift)': 20, 'self-maintenance (usage-window)': 1 }, manual: { 'Orga/Mac': 30 } } } };
		expect(kinds(d, ['2026-12-13']).map((k) => [k.kind, k.auto])).toEqual([['Orga/Mac', false], ['night review', true], ['self-maintenance', true]]);
	});
	it('gives one row a day, the estimate in % when the fit is known', () => {
		const d = { days: { '2026-12-14': { automated: { a: 10 }, manual: { b: 20 } } }, fit: { pctw_per_unit: 0.2 } };
		const r = dayRows(d, 3, new Date(2026, 11, 14));
		expect(r.map((x) => x.day)).toEqual(['2026-12-12', '2026-12-13', '2026-12-14']);
		expect(r[2].ownPct).toBeCloseTo(4);
		expect(hourGrid({ hours: { '2026-12-14T09': [1, 2] } }, 1, new Date(2026, 11, 14))[0].cells[9]).toBe(3);
	});
	it('projects the week at the reset from its pace', () => {
		const resets = Date.parse('2026-12-17T12:00Z');
		// half the week gone, 40 % used -> 80 %
		expect(projectedWeek({ now: { week: 40, week_resets_at: new Date(resets).toISOString() } }, resets - 3.5 * 86400e3)).toBe(80);
	});
});
