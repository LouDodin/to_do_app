// The projects to choose from, as a tree (2 Dec 2026, Lou: "show the arborescence, sub-projects
// indented inside projects"; saved filters showed in the list). The same list and order as the left
// panel and the project picker: real projects only (no saved filter, archived project or Bin),
// Perso first, then Pro, sub-projects under their parent.
import type { VikunjaProject } from '../types';
import { treeOrder } from './projectOrder';
import { inferredContext } from './context';
import { isBinProject } from './bin';

/** A saved filter shows in Vikunja's project list as a project with a small negative id
 *  (-1 - filter id); a project made on this device and not sent yet has a very large negative one. */
export const isFilterPseudoProject = (id: number) => id < 0 && id > -1e9;

export type ProjectOption = { project: VikunjaProject; depth: number; label: string };

export function projectOptions(projects: VikunjaProject[]): ProjectOption[] {
	const byId = new Map(projects.map((p) => [p.id, p]));
	const real = projects.filter((p) => !isFilterPseudoProject(p.id) && p.id !== 0 && !p.is_archived && !isBinProject(p));
	return treeOrder(real, (p) => ({ Perso: 0, Pro: 1 })[inferredContext(p.id, byId) as 'Perso' | 'Pro'] ?? 2).map((o) => ({
		...o,
		// Spaces would be squeezed out of a list's line: non-breaking ones, and a corner.
		label: o.depth ? `${'    '.repeat(o.depth - 1)}  └ ${o.project.title}` : o.project.title
	}));
}
