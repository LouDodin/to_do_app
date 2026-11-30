<script lang="ts">
	// Waiting for (30 Nov 2026, Lou: "instead of moving tasks into a Waiting for project"): every
	// task marked Waiting for, wherever it lives: to chase first (its follow-up day has come), then
	// the later follow-ups by day, then those with no day. A click on the line changes it.
	import { liveState } from '$lib/db/live.svelte';
	import { db } from '$lib/db/schema';
	import { inView } from '$lib/utils/context';
	import { areaFilter } from '$lib/stores/areaFilter.svelte';
	import { pageSearch } from '$lib/stores/pageSearch.svelte';
	import { matchText } from '$lib/utils/selfFilter';
	import { reviewable } from '$lib/utils/reviews';
	import { isWaiting } from '$lib/actions/waiting';
	import { completeTask } from '$lib/actions/tasks';
	import { taskMeta } from '$lib/utils/taskMeta';
	import { today } from '$lib/utils/projectMeta';
	import WaitingDialog from '$lib/components/WaitingDialog.svelte';
	import type { VikunjaTask, VikunjaProject } from '$lib/types';

	const tasks = liveState(() => db.tasks.filter((t) => !t.done).toArray(), [] as VikunjaTask[]);
	const projects = liveState(() => db.projects.toArray(), [] as VikunjaProject[]);
	const byId = $derived(new Map(projects.value.map((p) => [p.id, p])));
	const items = $derived(
		reviewable(tasks.value, projects.value)
			.filter((t) => isWaiting(t) && inView(t, byId, areaFilter.area) && matchText(t, pageSearch.q, byId.get(t.project_id)?.title ?? ''))
			.map((t) => ({ t, w: taskMeta(t).waiting ?? { what: '', on: null } }))
	);
	const day = today();
	const groups = $derived([
		{ name: 'To chase', list: items.filter((x) => x.w.on && x.w.on <= day).sort((a, b) => a.w.on!.localeCompare(b.w.on!)) },
		{ name: 'Follow up later', list: items.filter((x) => x.w.on && x.w.on > day).sort((a, b) => a.w.on!.localeCompare(b.w.on!)) },
		{ name: 'No follow-up day', list: items.filter((x) => !x.w.on) }
	].filter((g) => g.list.length));
	const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
	let editing = $state<number | null>(null);
</script>

<svelte:head>
	<title>Waiting for — Tasks</title>
</svelte:head>

<div class="page">
	<h1>Waiting for</h1>
	{#each groups as g (g.name)}
		<section aria-label={g.name}>
			<h2 class:late={g.name === 'To chase'}>{g.name} <span class="n">{g.list.length}</span></h2>
			{#each g.list as { t, w } (t.id)}
				<div class="row">
					<button class="circle" aria-label="Complete {t.title}" onclick={() => completeTask(t.id, true)}></button>
					<div class="text">
						<a class="title" href="/task/{t.id}">{t.title}</a>
						<button class="who" onclick={() => (editing = t.id)} title="Change">{w.what || 'Who or what?'}</button>
					</div>
					<span class="proj">{byId.get(t.project_id)?.title ?? ''}</span>
					<button class="on" class:late={!!w.on && w.on <= day} onclick={() => (editing = t.id)}>{w.on ? fmt(w.on) : 'Add a day'}</button>
				</div>
			{/each}
		</section>
	{/each}
	{#if !groups.length}<p class="empty">{pageSearch.q.trim() ? 'Nothing matches the search' : 'Nothing waiting'}</p>{/if}
</div>
{#if editing !== null}<WaitingDialog ids={[editing]} onClose={() => (editing = null)} />{/if}

<style>
	h1 {
		font-size: var(--fs-xl);
		margin: 0 0 18px;
		letter-spacing: -0.01em;
	}
	section {
		margin-bottom: 24px;
	}
	h2 {
		font-size: var(--fs-sm);
		font-weight: 600;
		color: var(--text-dim);
		margin: 0 0 6px;
	}
	h2.late {
		color: #e07000;
	}
	.n {
		color: var(--text-faint);
		font-weight: 400;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 9px 4px;
		border-bottom: 1px solid var(--border);
	}
	.circle {
		flex: none;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		border: 1.5px solid var(--border-strong);
	}
	.circle:hover {
		border-color: var(--accent);
	}
	.text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.title {
		color: var(--text);
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.title:hover {
		text-decoration: underline;
	}
	.who {
		text-align: left;
		font-size: var(--fs-sm);
		color: var(--text-dim);
		overflow-wrap: anywhere;
	}
	.proj {
		flex: none;
		max-width: 180px;
		font-size: var(--fs-sm);
		color: var(--text-faint);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.on {
		flex: none;
		font-size: var(--fs-sm);
		padding: 3px 10px;
		border-radius: 999px;
		border: 1px solid var(--border);
		color: var(--text-dim);
		white-space: nowrap;
	}
	.on.late {
		border-color: #e07000;
		color: #e07000;
	}
	.empty {
		color: var(--text-faint);
	}
	@media (max-width: 760px) {
		.proj {
			display: none;
		}
	}
</style>
