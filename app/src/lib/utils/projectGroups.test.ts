import { describe, it, expect } from 'vitest';
import { groupByProject } from './projectGroups';
import type { VikunjaProject, VikunjaTask } from '../types';

const P = (id: number, title: string, parent = 0) => ({ id, title, parent_project_id: parent || undefined, position: id }) as VikunjaProject;
const T = (id: number, title: string, project_id: number, due?: string) =>
	({ id, title, project_id, due_date: due ?? '0001-01-01T00:00:00Z', labels: [{ id: 9, title: 'validated' }] }) as unknown as VikunjaTask;

describe('groupByProject', () => {
	const projects = [P(1, 'Inbox'), P(2, 'Home'), P(3, 'Garden', 2), P(4, 'Work')];
	it('one group per project, in the menu order, sub-projects named with their parent', () => {
		const g = groupByProject([T(1, 'b', 4), T(2, 'a', 3), T(3, 'c', 2)], projects);
		expect(g.map((x) => x.name)).toEqual(['Home', 'Home / Garden', 'Work']);
	});
	it('inside a group: the soonest due first, then by title, each task once', () => {
		const t = [T(1, 'zeta', 2), T(2, 'alpha', 2), T(3, 'later', 2, '2026-12-20T09:00:00Z'), T(4, 'soon', 2, '2026-12-04T09:00:00Z')];
		const g = groupByProject([...t, t[0]], projects);
		expect(g[0].tasks.map((x) => x.title)).toEqual(['soon', 'later', 'alpha', 'zeta']);
	});
	it('the Inbox first', () => {
		const g = groupByProject([T(1, 'x', 4), { ...T(2, 'y', 1), labels: [] } as VikunjaTask], projects);
		expect(g[0].name).toBe('Inbox');
	});
});
