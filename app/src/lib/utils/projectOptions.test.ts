import { describe, it, expect } from 'vitest';
import { projectOptions, isFilterPseudoProject } from './projectOptions';
import type { VikunjaProject } from '../types';

const p = (id: number, title: string, parent = 0, position = id): VikunjaProject => ({ id, title, parent_project_id: parent || undefined, position }) as VikunjaProject;

describe('project options', () => {
	it('leaves out saved filters, keeps a project not sent yet', () => {
		expect(isFilterPseudoProject(-2)).toBe(true);
		expect(isFilterPseudoProject(-1_796_000_000_000_000)).toBe(false);
		const opts = projectOptions([p(1, 'Home'), p(-3, 'Groceries'), p(-2, 'All')]);
		expect(opts.map((o) => o.project.title)).toEqual(['Home']);
	});
	it('shows sub-projects under their parent, indented', () => {
		const opts = projectOptions([p(1, 'Work'), p(2, 'Client', 1), p(3, 'Call', 2), p(4, 'Home')]);
		expect(opts.map((o) => [o.project.title, o.depth])).toEqual([['Work', 0], ['Client', 1], ['Call', 2], ['Home', 0]]);
		expect(opts[1].label).toBe('  └ Client');
		expect(opts[2].label.startsWith('      └')).toBe(true);
	});
});
