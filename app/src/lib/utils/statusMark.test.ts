import { describe, it, expect } from 'vitest';
import { tasksToMark, oldFlagFixes } from './statusMark';
import type { VikunjaProject, VikunjaTask } from '../types';

const proj = (id: number, title: string, extra: Partial<VikunjaProject> = {}): VikunjaProject => ({ id, title, ...extra });
const task = (id: number, project_id: number, extra: Partial<VikunjaTask> = {}): VikunjaTask => ({ id, title: `t${id}`, done: false, project_id, ...extra });
const label = (id: number, title: string) => ({ id, title, hex_color: '000000' });

const projects = [proj(1, 'Inbox'), proj(2, 'Pro'), proj(3, 'Bin'), proj(4, 'Archived', { is_archived: true })];

describe('tasksToMark', () => {
	it('keeps only open, real-id tasks outside the Inbox, the Bin and archived projects', () => {
		const tasks = [
			task(10, 2), // kept: open, in a normal project, no review/validated label
			task(11, 1), // dropped: Inbox
			task(12, 3), // dropped: Bin
			task(13, 4), // dropped: archived project
			task(14, 2, { done: true }), // dropped: done
			task(-1, 2), // dropped: not a real (server) id yet
			task(15, 2, { labels: [label(1, 'ctx:review')] }), // dropped: already carries the old marker
			task(16, 2, { labels: [label(2, 'ctx:validated')] }) // dropped: already validated
		];
		expect(tasksToMark(tasks, projects).map((t) => t.id)).toEqual([10]);
	});
});

describe('oldFlagFixes', () => {
	it('adds the old review flag to live tasks outside the Inbox with neither label', () => {
		const tasks = [task(10, 2), task(11, 1) /* Inbox: excluded */, task(12, 2, { done: true }) /* done: excluded */];
		const { add } = oldFlagFixes(tasks, projects);
		expect(add.map((t) => t.id)).toEqual([10]);
	});
	it('removes the old flag from tasks that carry both the old and new label', () => {
		const tasks = [task(20, 2, { labels: [label(1, 'ctx:validated'), label(2, 'ctx:review')] }), task(21, 2, { labels: [label(2, 'ctx:review')] })];
		const { remove } = oldFlagFixes(tasks, projects);
		expect(remove.map((t) => t.id)).toEqual([20]);
	});
	it('ignores tasks in the Bin or an archived project, and tasks with no real id yet', () => {
		const tasks = [task(30, 3, { labels: [label(1, 'ctx:validated'), label(2, 'ctx:review')] }), task(31, 4), task(-5, 2)];
		const { add, remove } = oldFlagFixes(tasks, projects);
		expect(add).toEqual([]);
		expect(remove).toEqual([]);
	});
});
