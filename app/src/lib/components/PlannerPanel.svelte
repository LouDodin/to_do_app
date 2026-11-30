<script lang="ts">
	// Beside the Planner's Day and Week (30 Nov 2026, Lou Canava: "the tasks on the left are only a
	// selection; put the List there so I can drag straight into the calendar"): the List (overdue,
	// to schedule, each day ahead) and then every other open task, by project. Drag one onto a time
	// (computer), or tap it then tap the time (phone). A task already in the grid gets one more slot.
	// 30 Nov 2026 (evening, Lou Canava): Tomorrow's groups too (To consider: due soon, next actions…),
	// and when the panel is pulled wider, each task's project and labels.
	import { liveState } from '../db/live.svelte';
	import { db } from '../db/schema';
	import { upcoming } from '../utils/upcoming';
	import { reviewable, inInboxView, candidates, excludedProjectIds } from '../utils/reviews';
	import { isSingleTasksProject } from '../db/queries';
	import { isTaskPending, inView, isOngoing, visibleLabels } from '../utils/context';
	import { shown } from '../stores/features.svelte';
	import { matchText } from '../utils/selfFilter';
	import { pageSearch } from '../stores/pageSearch.svelte';
	import { areaFilter } from '../stores/areaFilter.svelte';
	import type { VikunjaTask, VikunjaProject } from '../types';

	let { placing = $bindable(null), inGrid, wide = false }: { placing: number | null; inGrid: Set<number>; wide?: boolean } = $props();

	const tasks = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const projects = liveState(() => db.projects.toArray(), [] as VikunjaProject[]);
	const filters = liveState(() => db.filters.toArray(), []);
	const byId = $derived(new Map(projects.value.map((p) => [p.id, p])));
	const now = new Date();
	const shownTasks = $derived(
		tasks.value.filter((t) => !t.done && inView(t, byId, areaFilter.area) && matchText(t, pageSearch.q, byId.get(t.project_id)?.title ?? ''))
	);
	const u = $derived(upcoming(shownTasks, projects.value, now, 14));
	const dayName = (d: Date, i: number) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
	const has = (t: VikunjaTask, l: string) => (t.labels ?? []).some((x) => x.title.trim().toLowerCase() === l);
	// Today: today's list (label "today") and what starts or is due today.
	const days = $derived(
		u.days
			.map((d, i) => {
				const items = [...d.planned, ...d.due.filter((t) => !d.planned.includes(t))];
				if (i === 0) for (const t of shownTasks) if (has(t, 'today') && !isTaskPending(t) && !items.includes(t) && !u.overdue.includes(t)) items.push(t);
				return { name: dayName(d.date, i), items };
			})
			.filter((d) => d.items.length)
	);
	const todayItems = $derived(days.find((d) => d.name === 'Today')?.items ?? []);
	const later = $derived(days.filter((d) => d.name !== 'Today'));
	const before = $derived(new Set([...u.overdue, ...u.toPlan, ...days.flatMap((d) => d.items)].map((t) => t.id)));
	const ongoing = $derived(shown('ongoing') ? shownTasks.filter((t) => isOngoing(t) && !isTaskPending(t) && !before.has(t.id)) : []);
	const listedFirst = $derived(new Set([...before, ...ongoing.map((t) => t.id)]));
	// Tomorrow's groups (the same as its page, the same projects left out).
	const consider = $derived(
		candidates(shownTasks, projects.value, {
			skip: listedFirst,
			excluded: excludedProjectIds(filters.value.find((f) => f.title.toLowerCase() === 'tomorrow')?.filters?.filter),
			singleProjects: new Set(projects.value.filter((p) => isSingleTasksProject(p)).map((p) => p.id))
		})
			.filter((g) => g.tasks.length)
			.map((g) => ({ name: g.group === 'Due soon' ? 'Due in the next two weeks' : g.group, tasks: g.tasks }))
	);
	const listed = $derived(new Set([...listedFirst, ...consider.flatMap((g) => g.tasks.map((t) => t.id))]));
	const path = (id: number): string => {
		const p = byId.get(id);
		if (!p) return '';
		const parent = p.parent_project_id ? byId.get(p.parent_project_id) : undefined;
		return parent ? `${parent.title} / ${p.title}` : p.title;
	};
	// Every other open task, grouped by project (the Inbox first).
	const others = $derived.by(() => {
		const open = reviewable(shownTasks, projects.value).filter((t) => !isTaskPending(t) && !listed.has(t.id));
		const groups = new Map<string, VikunjaTask[]>();
		for (const t of open) {
			const g = inInboxView(t, byId) ? 'Inbox' : path(t.project_id) || 'No project';
			groups.set(g, [...(groups.get(g) ?? []), t]);
		}
		return [...groups.entries()].sort(([a], [b]) => (a === 'Inbox' ? -1 : b === 'Inbox' ? 1 : a.localeCompare(b)));
	});
	const searching = $derived(!!pageSearch.q.trim());
</script>

{#snippet item(t: VikunjaTask)}
	<button
		class="item"
		class:placing={placing === t.id}
		draggable="true"
		ondragstart={(e) => {
			e.dataTransfer?.setData('application/x-task-id', String(t.id));
			if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copyMove';
		}}
		onclick={() => (placing = placing === t.id ? null : t.id)}
		title={inGrid.has(t.id) ? `${t.title}: already in the planner, drop it again for one more slot` : t.title}
		><span class="tl">{#if inGrid.has(t.id)}<span class="in" aria-label="in the planner"></span>{/if}{t.title}</span>{#if wide}{@const ls = visibleLabels(t.labels)}{#if path(t.project_id) || ls.length}<span class="meta"
					>{#if path(t.project_id)}<span class="proj">{path(t.project_id)}</span>{/if}{#each ls as l (l.id)}<span class="lab" style:--c="#{l.hex_color}">{l.title}</span>{/each}</span
				>{/if}{/if}</button
	>
{/snippet}

<div class="panel" aria-label="Tasks to plan">
	{#if u.overdue.length}<h2 class="late">Overdue</h2>{#each u.overdue as t (t.id)}{@render item(t)}{/each}{/if}
	{#if todayItems.length}<h2>Today</h2>{#each todayItems as t (t.id)}{@render item(t)}{/each}{/if}
	{#if u.toPlan.length}<h2>To schedule</h2>{#each u.toPlan as t (t.id)}{@render item(t)}{/each}{/if}
	{#each later as d (d.name)}
		<h2>{d.name}</h2>
		{#each d.items as t (t.id)}{@render item(t)}{/each}
	{/each}
	{#if ongoing.length}<h2>Ongoing</h2>{#each ongoing as t (t.id)}{@render item(t)}{/each}{/if}
	{#if consider.length}
		<h2 class="others">To consider</h2>
		{#each consider as g (g.name)}
			<details open={searching || !['Due later', 'Recently added'].includes(g.name)}>
				<summary>{g.name} <span class="n">{g.tasks.length}</span></summary>
				{#each g.tasks as t (t.id)}{@render item(t)}{/each}
			</details>
		{/each}
	{/if}
	{#if others.length}
		<h2 class="others">Not planned</h2>
		{#each others as [name, list] (name)}
			<details open={searching || name === 'Inbox'}>
				<summary>{name} <span class="n">{list.length}</span></summary>
				{#each list as t (t.id)}{@render item(t)}{/each}
			</details>
		{/each}
	{/if}
	{#if !u.overdue.length && !u.toPlan.length && !days.length && !others.length}<p class="empty">{searching ? 'Nothing matches the search' : 'No open task'}</p>{/if}
</div>

<style>
	.panel {
		display: flex;
		flex-direction: column;
	}
	h2 {
		font-size: var(--fs-xs);
		font-weight: 600;
		color: var(--text-dim);
		margin: 12px 0 4px;
	}
	h2:first-child {
		margin-top: 2px;
	}
	h2.late {
		color: var(--danger);
	}
	h2.others {
		margin-top: 18px;
		padding-top: 10px;
		border-top: 1px solid var(--border);
	}
	details {
		margin-bottom: 2px;
	}
	summary {
		font-size: var(--fs-sm);
		color: var(--text-dim);
		padding: 4px 0;
		cursor: pointer;
		list-style-position: inside;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.n {
		color: var(--text-faint);
		font-size: var(--fs-xs);
	}
	.item {
		display: flex;
		flex-direction: column;
		gap: 2px;
		width: 100%;
		text-align: left;
		padding: 5px 8px;
		margin-bottom: 4px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		font-size: var(--fs-sm);
		cursor: grab;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tl,
	.meta {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* Pulled wider: the project, then the labels, as small coloured words. */
	.meta {
		display: flex;
		gap: 4px 8px;
		flex-wrap: wrap;
		white-space: normal;
		font-size: var(--fs-xs);
		color: var(--text-dim);
	}
	.lab {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.lab::before {
		content: '';
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--c);
	}
	.item:hover {
		border-color: var(--border-strong);
	}
	.item.placing {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 25%, transparent);
	}
	/* Already in the grid: a small filled dot. */
	.in {
		display: inline-block;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
		margin: 0 6px 1px 0;
		vertical-align: middle;
	}
	.empty {
		font-size: var(--fs-sm);
		color: var(--text-faint);
	}
</style>
