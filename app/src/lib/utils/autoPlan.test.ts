import { describe, it, expect } from 'vitest';
import { planFor, minutesOf } from './autoPlan';
import type { VikunjaTask } from '../types';

const L = (title: string) => ({ id: title.length, title, hex_color: '000000' });
const T = (id: number, o: Partial<VikunjaTask> = {}): VikunjaTask => ({ id, title: `t${id}`, done: false, project_id: 1, labels: [], ...o });
const day = new Date('2026-12-10T12:00:00');

describe('automatic day planning', () => {
	it('reads durations from labels', () => {
		expect(minutesOf(T(1, { labels: [L('<30')] }))).toBe(23);
		expect(minutesOf(T(1, { labels: [L('>60')] }))).toBe(90);
		expect(minutesOf(T(1, { labels: [L('1h-2h')] }))).toBe(90);
		expect(minutesOf(T(1))).toBe(30);
	});

	it('puts what is due first, keeps it beyond the time, fills the rest by priority', () => {
		const tasks = [
			T(1, { labels: [L('next-action')] }),
			T(2, { due_date: '2026-12-09T23:59:00' }), // overdue
			T(3, { labels: [L('p1'), L('>60')] }),
			T(4, { due_date: '2026-12-10T18:00:00', labels: [L('>60')] }),
			T(5), // nothing says it is for now
			T(6, { start_date: '2026-12-12T09:00:00', labels: [L('p1')] }) // starts later
		];
		const plan = planFor(tasks, day, 120, [1]);
		expect(plan.map((p) => p.t.id)).toEqual([2, 4, 1, 3]);
		expect(plan.filter((p) => p.fits).map((p) => p.t.id)).toEqual([2, 4]);
		expect(plan[2].why).toContain('planned by the night');
	});
});
