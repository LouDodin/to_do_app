<script lang="ts">
	// Completed (30 Nov 2026, Lou Canava: "a place to see every completed task, in case one was
	// ticked by mistake long ago"): every completed task, the latest first, by the day it was
	// completed. Untick one to reopen it. The search box at the top filters it; All / Pro / Perso too.
	// Tasks in the Bin are not here (they are in the Bin).
	import { liveState } from '$lib/db/live.svelte';
	import { db } from '$lib/db/schema';
	import { inView, isAbandoned } from '$lib/utils/context';
	import { areaFilter } from '$lib/stores/areaFilter.svelte';
	import { pageSearch } from '$lib/stores/pageSearch.svelte';
	import { isBinProject, isSystemProject } from '$lib/utils/bin';
	import { hasDate } from '$lib/utils/dates';
	import TaskList from '$lib/components/TaskList.svelte';
	import ClaudeWork from '$lib/components/ClaudeWork.svelte';
	import { morningDays } from '$lib/stores/morning.svelte';
	import { workInView, doneCount, type ClaudeWork as Work } from '$lib/utils/morningData';
	import { byDay } from '$lib/utils/dayGroups';
	import type { VikunjaTask, VikunjaProject } from '$lib/types';

	const tasks = liveState(() => db.tasks.filter((t) => !!t.done).toArray(), [] as VikunjaTask[]);
	const projects = liveState(() => db.projects.toArray(), [] as VikunjaProject[]);
	const byId = $derived(new Map(projects.value.map((p) => [p.id, p])));
	const when = (t: VikunjaTask) => (hasDate(t.done_at) ? t.done_at! : (t.updated ?? ''));
	const done = $derived(
		tasks.value
			.filter((t) => !isAbandoned(t) && !(byId.get(t.project_id) && isBinProject(byId.get(t.project_id)!)) && !isSystemProject(byId.get(t.project_id)) && inView(t, byId, areaFilter.area))
			.sort((a, b) => when(b).localeCompare(when(a)))
	);
	let limit = $state(200);
	// Searching looks through all of them; otherwise the latest first, more on demand.
	const searching = $derived(!!pageSearch.q.trim());
	// What was done with Claude counts too (10 Dec 2026, Lou), after the tasks of its day.
	type Row = { at: string; task?: VikunjaTask; work?: Work[] };
	const mornings = morningDays();
	const rows = $derived.by(() => {
		const shownTasks = searching ? done : done.slice(0, limit);
		const out: Row[] = shownTasks.map((task) => ({ at: when(task), task }));
		const more = !searching && done.length > limit;
		const oldest = more ? Date.parse(when(shownTasks.at(-1)!)) : 0;
		const q = pageSearch.q.trim().toLowerCase();
		const seen = new Set<string>();
		for (const m of mornings.value) {
			const day = m.data?.yesterday?.day;
			if (!day || seen.has(day)) continue;
			seen.add(day);
			const at = `${day}T00:00:00`;
			const work = workInView(m.data?.claude?.work, areaFilter.area).filter((w) => w.done.length && (!q || [w.title, ...w.done].some((t) => t.toLowerCase().includes(q))));
			if (work.length && Date.parse(at) >= oldest) out.push({ at, work });
		}
		return out.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
	});
	const days = $derived(byDay(rows, (r) => r.at).map((d) => ({ name: d.name, items: d.items.flatMap((r) => r.task ?? []), work: d.items.flatMap((r) => r.work ?? []) })));
</script>

<svelte:head>
	<title>Completed — Orga</title>
</svelte:head>

<div class="page">
	<header class="page-head"><h1>Completed</h1></header>
	{#each days as d, i (d.name)}
		<section class="day" aria-label={d.name}>
			<h2 class="section-title">{d.name}</h2>
			{#if d.items.length}<TaskList tasks={d.items} completed="show" emptyLabel="" columnHeads={i === 0} />{/if}
			{#if d.work.length}
				<h3 class="with">With Claude <span>{doneCount(d.work)}</span></h3>
				<ClaudeWork work={d.work} doneOnly />
			{/if}
		</section>
	{/each}
	{#if !days.length}<p class="empty-note">{searching ? 'No completed task matches the search' : 'No completed task'}</p>{/if}
	{#if !searching && done.length > limit}
		<button class="btn more" onclick={() => (limit += 200)}>Show more ({done.length - limit} older)</button>
	{/if}
</div>

<style>
	.day {
		margin-bottom: 22px;
	}
	.with { margin: 10px 0 2px; font-size: var(--fs-sm); color: var(--text-dim); }
	.with span { font-weight: 400; color: var(--text-faint); }
	.more {
		margin-top: 8px;
	}
</style>
