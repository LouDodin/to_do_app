<script lang="ts">
	// Waiting for (30 Nov 2026, Lou: "instead of moving tasks into a Waiting for project"): every
	// task marked Waiting for, wherever it lives: to chase first (its follow-up day has come), then
	// the later follow-ups by day, then those with no day. A click on who / the day changes them.
	// 1 Dec 2026 (Lou): the rows are the app's usual task rows, so the title, dates, project and
	// labels change right here, as on every page; tasks still in the Inbox are listed too.
	import { liveState } from '$lib/db/live.svelte';
	import { db } from '$lib/db/schema';
	import { inView } from '$lib/utils/context';
	import { areaFilter } from '$lib/stores/areaFilter.svelte';
	import { pageSearch } from '$lib/stores/pageSearch.svelte';
	import { matchText } from '$lib/utils/selfFilter';
	import { isBinProject } from '$lib/utils/bin';
	import TaskList from '$lib/components/TaskList.svelte';
	import { isWaiting } from '$lib/actions/waiting';
	import { taskMeta } from '$lib/utils/taskMeta';
	import { today } from '$lib/utils/projectMeta';
	import WaitingDialog from '$lib/components/WaitingDialog.svelte';
	import NewTaskDialog from '$lib/components/NewTaskDialog.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import type { VikunjaTask, VikunjaProject } from '$lib/types';

	const tasks = liveState(() => db.tasks.filter((t) => !t.done).toArray(), [] as VikunjaTask[]);
	const projects = liveState(() => db.projects.toArray(), [] as VikunjaProject[]);
	const byId = $derived(new Map(projects.value.map((p) => [p.id, p])));
	const items = $derived(
		tasks.value
			.filter((t) => isWaiting(t) && !(byId.get(t.project_id) && (isBinProject(byId.get(t.project_id)!) || byId.get(t.project_id)!.is_archived)) && (areaFilter.area === 'all' || inView(t, byId, areaFilter.area)) && matchText(t, pageSearch.q, byId.get(t.project_id)?.title ?? ''))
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
	// A new task from here is waiting for something from the start (1 Dec 2026, Lou).
	let adding = $state(false);
</script>

<svelte:head>
	<title>Waiting for — Tasks</title>
</svelte:head>

<div class="page">
	<header class="top">
		<h1>Waiting for</h1>
		<button class="btn btn-primary add" onclick={() => (adding = true)}><Icon name="plus" size={14} /> New</button>
	</header>
	{#each groups as g (g.name)}
		<section aria-label={g.name}>
			<h2 class:late={g.name === 'To chase'}>{g.name} <span class="n">{g.list.length}</span></h2>
			<TaskList tasks={g.list.map((x) => x.t)} emptyLabel="">
				{#snippet sub(t)}
					{@const w = taskMeta(t).waiting ?? { what: '', on: null }}
					<span class="wait">
						<span class="faint">Waiting for</span>
						<button class="who" onclick={() => (editing = t.id)} title="Who or what">{w.what || 'who or what?'}</button>
						<button class="on" class:late={!!w.on && w.on <= day} onclick={() => (editing = t.id)} title="Follow-up day">{w.on ? `follow up ${fmt(w.on)}` : 'add a follow-up day'}</button>
					</span>
				{/snippet}
			</TaskList>
		</section>
	{/each}
	{#if !groups.length}<p class="empty">{pageSearch.q.trim() ? 'Nothing matches the search' : 'Nothing waiting'}</p>{/if}
</div>
{#if adding}<NewTaskDialog waiting onClose={() => (adding = false)} />{/if}
{#if editing !== null}<WaitingDialog ids={[editing]} onClose={() => (editing = null)} />{/if}

<style>
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 18px;
	}
	.add {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	h1 {
		font-size: var(--fs-xl);
		margin: 0;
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
	.wait {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		min-width: 0;
		font-size: var(--fs-sm);
	}
	.faint {
		color: var(--text-faint);
	}
	.who {
		min-width: 0;
		overflow-wrap: anywhere;
		font-size: var(--fs-sm);
		color: var(--text);
		text-align: left;
	}
	.who:hover {
		color: var(--text);
	}
	.on {
		flex: none;
		font-size: var(--fs-sm);
		padding: 1px 9px;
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
</style>
