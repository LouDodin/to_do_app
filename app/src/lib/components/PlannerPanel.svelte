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
	import { reviewable, inInboxView, candidates, excludedProjectIds, plannable } from '../utils/reviews';
	import { isSingleTasksProject } from '../db/queries';
	import { isTaskPending, inView, isOngoing, visibleLabels } from '../utils/context';
	import { shown } from '../stores/features.svelte';
	import { matchText } from '../utils/selfFilter';
	import { pageSearch } from '../stores/pageSearch.svelte';
	import { inArea } from '../stores/areaFilter.svelte';
	import type { VikunjaTask, VikunjaProject, VikunjaLabel } from '../types';
	import { completeTask } from '../actions/tasks';
	import { undo } from '../stores/history.svelte';
	import { toastStore } from '../stores/toast.svelte';
	import { sortLabels } from '../utils/labelSort';
	import { groupByProject } from '../utils/projectGroups';
	import { hasDate } from '../utils/dates';
	import GroupBySwitch from './GroupBySwitch.svelte';

	let { placing = $bindable(null), inGrid, wide = false }: { placing: number | null; inGrid: Set<number>; wide?: boolean } = $props();

	const tasks = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const projects = liveState(() => db.projects.toArray(), [] as VikunjaProject[]);
	const filters = liveState(() => db.filters.toArray(), []);
	const byId = $derived(new Map(projects.value.map((p) => [p.id, p])));
	const now = new Date();
	// 3 Dec 2026 (Lou): a label to show only its tasks, remembered on each device.
	let labelOnly = $state<string>((() => {
		try {
			return localStorage.getItem('planner_label') ?? '';
		} catch {
			return '';
		}
	})());
	$effect(() => {
		try {
			localStorage.setItem('planner_label', labelOnly);
		} catch {
			/* not remembered */
		}
	});
	let group = $state<'due' | 'project'>('due');
	// Only what can be planned: no Inbox, shopping, pending project or task (3 Dec 2026).
	const open = $derived(plannable(tasks.value, projects.value).filter((t) => !t.done && inArea(t, byId) && matchText(t, pageSearch.q, byId.get(t.project_id)?.title ?? '')));
	const labelChoices = $derived.by(() => {
		const m = new Map<number, VikunjaLabel>();
		for (const t of open) for (const l of visibleLabels(t.labels)) m.set(l.id, l);
		return sortLabels([...m.values()]);
	});
	const shownTasks = $derived(labelOnly ? open.filter((t) => (t.labels ?? []).some((l) => String(l.id) === labelOnly)) : open);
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
	// By project (3 Dec 2026): every task of the panel, one group per project; a group opens by
	// itself when it holds something late, for today or due within two days.
	const urgent = $derived.by(() => {
		const soon = Date.now() + 2 * 86_400_000;
		return new Set([...u.overdue, ...todayItems, ...shownTasks.filter((t) => hasDate(t.due_date) && Date.parse(t.due_date!) < soon)].map((t) => t.id));
	});
	const projectGroups = $derived(group === 'project' ? groupByProject([...u.overdue, ...todayItems, ...u.toPlan, ...later.flatMap((d) => d.items), ...ongoing, ...consider.flatMap((g) => g.tasks), ...others.flatMap(([, l]) => l)], projects.value) : []);
	// A group opened or folded by hand stays so while the tasks change (3 Dec 2026: a task moved
	// in the grid re-drew the panel and folded the group back).
	let byHand = $state<Record<string, boolean>>({});
	const keep = (k: string, auto: boolean) => byHand[k] ?? auto;
	function byClick(k: string, e: MouseEvent) {
		e.preventDefault(); // the page decides, so a re-draw cannot undo it
		byHand[k] = !((e.currentTarget as HTMLElement).parentElement as HTMLDetailsElement).open;
	}
	function done(t: VikunjaTask) {
		void completeTask(t.id, true);
		toastStore.success(`"${t.title}" done`, { label: 'Undo', onClick: () => void undo() });
	}
</script>

{#snippet item(t: VikunjaTask)}
	<!-- svelte-ignore a11y_no_static_element_interactions (keyboard: the tick and the planner's own keys) -->
	<div
		class="item"
		class:placing={placing === t.id}
		draggable="true"
		role="button"
		tabindex="0"
		aria-label={t.title}
		ondragstart={(e) => {
			e.dataTransfer?.setData('application/x-task-id', String(t.id));
			if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copyMove';
		}}
		onclick={(e) => !(e.target as HTMLElement).closest('.tick') && (placing = placing === t.id ? null : t.id)}
		onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && !(e.target as HTMLElement).closest('.tick') && (e.preventDefault(), (placing = placing === t.id ? null : t.id))}
		title={inGrid.has(t.id) ? `${t.title}: already in the planner, drop it again for one more slot` : t.title}
	>
		<!-- 3 Dec 2026 (Lou): tick a task as done from the Planner too. -->
		<button class="tick" aria-label="Complete {t.title}" title="Done" onclick={() => done(t)}></button>
		<span class="body"
			><span class="tl">{#if inGrid.has(t.id)}<span class="in" aria-label="in the planner"></span>{/if}{t.title}</span>{#if wide}{@const ls = visibleLabels(t.labels)}{#if (group === 'due' && path(t.project_id)) || ls.length}<span class="meta"
						>{#if group === 'due' && path(t.project_id)}<span class="proj">{path(t.project_id)}</span>{/if}{#each ls as l (l.id)}<span class="lab">{l.title}</span>{/each}</span
					>{/if}{/if}</span
		>
	</div>
{/snippet}

<div class="panel" aria-label="Tasks to plan">
	<div class="tools">
		<GroupBySwitch key="planner" bind:value={group} />
		{#if labelChoices.length || labelOnly}
			<select class="lsel" aria-label="Only the tasks with a label" bind:value={labelOnly} class:set={!!labelOnly}>
				<option value="">Every label</option>
				{#each labelChoices as l (l.id)}<option value={String(l.id)}>{l.title}</option>{/each}
			</select>
		{/if}
	</div>
	{#if group === 'project'}
		{#each projectGroups as g (g.key)}
			<details open={keep('p:' + g.key, searching || !!labelOnly || g.tasks.some((t) => urgent.has(t.id)))}>
				<summary onclick={(e) => byClick('p:' + g.key, e)}>{g.name} <span class="n">{g.tasks.length}</span></summary>
				{#each g.tasks as t (t.id)}{@render item(t)}{/each}
			</details>
		{/each}
		{#if !projectGroups.length}<p class="empty">{searching || labelOnly ? 'Nothing matches' : 'No open task'}</p>{/if}
	{:else}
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
			<details open={keep('c:' + g.name, searching || !!labelOnly || !['Due later', 'Recently added'].includes(g.name))}>
				<summary onclick={(e) => byClick('c:' + g.name, e)}>{g.name} <span class="n">{g.tasks.length}</span></summary>
				{#each g.tasks as t (t.id)}{@render item(t)}{/each}
			</details>
		{/each}
	{/if}
	{#if others.length}
		<h2 class="others">Not planned</h2>
		{#each others as [name, list] (name)}
			<details open={keep('o:' + name, searching || !!labelOnly || name === 'Inbox')}>
				<summary onclick={(e) => byClick('o:' + name, e)}>{name} <span class="n">{list.length}</span></summary>
				{#each list as t (t.id)}{@render item(t)}{/each}
			</details>
		{/each}
	{/if}
	{#if !u.overdue.length && !u.toPlan.length && !days.length && !others.length && !consider.length && !ongoing.length}<p class="empty">{searching || labelOnly ? 'Nothing matches' : 'No open task'}</p>{/if}
	{/if}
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
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 0 0 10px;
	}
	.lsel {
		height: 28px;
		max-width: 100%;
		min-width: 0;
		flex: 1 1 110px;
		font-size: var(--fs-xs);
		color: var(--text-dim);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		padding: 0 6px;
	}
	.lsel.set {
		color: var(--text);
		border-color: var(--accent);
	}
	.item {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		width: 100%;
		box-sizing: border-box;
		text-align: left;
		padding: 5px 8px;
		margin-bottom: 4px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		font-size: var(--fs-sm);
		cursor: grab;
		overflow: hidden;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		flex: 1;
	}
	.tick {
		width: 15px;
		height: 15px;
		margin-top: 1px;
		flex-shrink: 0;
		border-radius: 50%;
		border: 1.5px solid var(--border-strong);
		background: var(--bg);
		cursor: pointer;
	}
	.tick:hover {
		border-color: var(--accent);
		background: color-mix(in srgb, var(--accent) 15%, transparent);
	}
	.tl,
	.meta {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* Pulled wider: the project, then the labels, small and grey (3 Dec 2026, Lou: "less visible,
	   smaller and greyed, so we have the information without it taking all our attention"); emoji
	   lose their colours too. */
	.meta {
		display: flex;
		gap: 2px 8px;
		flex-wrap: wrap;
		white-space: normal;
		font-size: var(--fs-2xs, 11px);
		color: var(--text-faint);
		filter: grayscale(1);
		opacity: 0.85;
	}
	.lab::before {
		content: '#';
		margin-right: 1px;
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
