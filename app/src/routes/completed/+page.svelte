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
	const days = $derived(byDay(searching ? done : done.slice(0, limit), when));
</script>

<svelte:head>
	<title>Completed — Orga</title>
</svelte:head>

<div class="page">
	<header class="page-head"><h1>Completed</h1></header>
	{#each days as d, i (d.name)}
		<section class="day" aria-label={d.name}>
			<h2 class="section-title">{d.name}</h2>
			<TaskList tasks={d.items} completed="show" emptyLabel="" columnHeads={i === 0} />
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
	.more {
		margin-top: 8px;
	}
</style>
