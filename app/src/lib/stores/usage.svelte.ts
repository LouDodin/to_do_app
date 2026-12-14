// Claude usage (14 Dec 2026): the task "Claude usage" of the hidden project "Mac data", written by the Mac every
// 15 minutes, read with utils/usageData.ts. Call usageFeed() while a component starts (it is a live query).
import { liveState } from '../db/live.svelte';
import { db } from '../db/schema';
import { MAC_DATA_PROJECT } from '../utils/bin';
import { parseUsage, type UsageData } from '../utils/usageData';

export const USAGE_TASK = 'Claude usage';

export function usageFeed() {
	return liveState(async () => {
		const p = await db.projects.filter((x) => x.title === MAC_DATA_PROJECT && !x.parent_project_id).first();
		if (!p) return null as UsageData | null;
		const t = (await db.tasks.where('project_id').equals(p.id).toArray()).filter((x) => x.title === USAGE_TASK).sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''))[0];
		return t ? parseUsage(t.description) : null;
	}, null as UsageData | null);
}
