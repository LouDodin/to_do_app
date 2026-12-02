// Tasks grouped by project (3 Dec 2026, Lou: "see at a glance the tasks grouped by project, switch
// from grouped by due date to grouped by project, without being too much"): one group per project,
// in the menu's order (Perso, then Pro, sub-projects after their parent), the Inbox first; inside a
// group, the soonest due first, then the rest by title. No date headings inside. Pure, tested.
import type { VikunjaProject, VikunjaTask } from '../types';
import { projectOptions } from './projectOptions';
import { hasDate } from './dates';
import { inReview, isInboxProject } from './context';

export type ProjectGroup = { key: string; name: string; tasks: VikunjaTask[] };

const due = (t: VikunjaTask) => (hasDate(t.due_date) ? Date.parse(t.due_date!) : Infinity);

export function groupByProject(tasks: VikunjaTask[], projects: VikunjaProject[]): ProjectGroup[] {
	const byId = new Map(projects.map((p) => [p.id, p]));
	const name = (p: VikunjaProject) => {
		const parent = p.parent_project_id ? byId.get(p.parent_project_id) : undefined;
		return parent ? `${parent.title} / ${p.title}` : p.title;
	};
	const order = new Map(projectOptions(projects).map((o, i) => [o.project.id, i]));
	const groups = new Map<string, ProjectGroup & { rank: number }>();
	for (const t of new Map(tasks.map((x) => [x.id, x])).values()) {
		const inbox = inReview(t) || isInboxProject(t.project_id, byId);
		const p = byId.get(t.project_id);
		const key = inbox ? 'inbox' : p ? String(p.id) : 'none';
		if (!groups.has(key)) groups.set(key, { key, name: inbox ? 'Inbox' : p ? name(p) : 'No project', tasks: [], rank: inbox ? -1 : p ? (order.get(p.id) ?? 1e6) : 1e7 });
		groups.get(key)!.tasks.push(t);
	}
	return [...groups.values()]
		.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
		.map(({ key, name, tasks }) => ({ key, name, tasks: tasks.sort((a, b) => due(a) - due(b) || a.title.localeCompare(b.title)) }));
}
