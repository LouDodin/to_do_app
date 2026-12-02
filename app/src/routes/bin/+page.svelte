<script lang="ts">
	// The Bin (2 Dec 2026, Lou: "presented the same way as the Completed page"): deleted tasks, the
	// latest first, by the day they were deleted, under the same headings and column names; the
	// search box at the top filters it. Each task: Restore (back to the Inbox) or Delete for good.
	// Kept 30 days.
	import { db } from '$lib/db/schema';
	import { liveState } from '$lib/db/live.svelte';
	import { restoreFromBin, eraseFromBin } from '$lib/actions/bin';
	import { daysLeftInBin } from '$lib/utils/bin';
	import { toastStore } from '$lib/stores/toast.svelte';
	import { askConfirm } from '$lib/stores/confirm.svelte';
	import { pageSearch } from '$lib/stores/pageSearch.svelte';
	import { matchText } from '$lib/utils/selfFilter';
	import { isAbandoned, visibleLabels } from '$lib/utils/context';
	import { byDay } from '$lib/utils/dayGroups';
	import LabelChip from '$lib/components/LabelChip.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import type { VikunjaTask } from '$lib/types';

	const items = liveState(async () => (await db.bin.toArray()).sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '')), [] as VikunjaTask[]);
	const searching = $derived(!!pageSearch.q.trim());
	const shown = $derived(items.value.filter((t) => matchText(t, pageSearch.q)));
	let limit = $state(200);
	const days = $derived(byDay(searching ? shown : shown.slice(0, limit), (t) => t.updated ?? ''));

	async function restore(t: VikunjaTask) {
		await restoreFromBin(t.id);
		toastStore.success(`"${t.title}" is back in the Inbox`);
	}
	async function erase(t: VikunjaTask) {
		if (await askConfirm({ title: 'Delete for good', text: `Delete "${t.title}" for good? This cannot be undone.`, ok: 'Delete', danger: true })) await eraseFromBin(t.id);
	}
	async function empty() {
		if (!(await askConfirm({ title: 'Empty the Bin', text: `Delete all ${items.value.length} tasks in the Bin for good? This cannot be undone.`, ok: 'Empty the Bin', danger: true }))) return;
		for (const t of items.value) await eraseFromBin(t.id);
	}
</script>

<svelte:head>
	<title>Bin — Tasks</title>
</svelte:head>

<div class="page">
	<header class="page-head">
		<h1>Bin</h1>
		{#if items.value.length}<button class="btn" onclick={empty}>Empty the Bin</button>{/if}
	</header>
	{#each days as d, i (d.name)}
		<section class="day" aria-label={d.name}>
			<h2 class="section-title">{d.name}</h2>
			<div class="list">
				{#if i === 0}<div class="head" aria-hidden="true"><span class="lead"></span><span class="c-task">Task</span><span class="c-left">Kept</span><span class="c-act"></span></div>{/if}
				{#each d.items as t (t.id)}
					{@const ls = visibleLabels(t.labels)}
					<div class="row">
						<span class="lead" aria-hidden="true"><Icon name="trash" size={14} /></span>
						<div class="main">
							<span class="title">{t.title}</span>
							{#if ls.length || isAbandoned(t) || t.done}
								<span class="labels">
									{#if isAbandoned(t)}<span class="note">Abandoned</span>{:else if t.done}<span class="note">Was completed</span>{/if}
									{#each ls as l (l.id)}<LabelChip label={l} />{/each}
								</span>
							{/if}
						</div>
						<span class="c-left" title="Deleted for good after 30 days">{daysLeftInBin(t.updated)} days left</span>
						<span class="c-act">
							<button class="btn small" onclick={() => restore(t)}>Restore</button>
							<button class="btn small quiet" onclick={() => erase(t)} aria-label="Delete {t.title} for good">Delete</button>
						</span>
					</div>
				{/each}
			</div>
		</section>
	{/each}
	{#if !days.length}<p class="empty-note">{searching ? 'Nothing in the Bin matches the search' : 'The Bin is empty'}</p>{/if}
	{#if !searching && shown.length > limit}
		<button class="btn more" onclick={() => (limit += 200)}>Show more ({shown.length - limit} older)</button>
	{/if}
</div>

<style>
	/* The same look as a task list (TaskList, TaskRow): sticky column names, 40 px rows. */
	.day {
		margin-bottom: 22px;
	}
	.list {
		display: flex;
		flex-direction: column;
		container: binlist / inline-size;
	}
	.head {
		display: flex;
		gap: 12px;
		padding: 6px 8px 4px;
		margin: 0 -8px;
		font-size: var(--fs-xs);
		font-weight: 500;
		color: var(--text-dim);
		position: sticky;
		top: 0;
		z-index: 4;
		background: var(--bg);
		border-bottom: 1px solid var(--border);
	}
	.head .c-task {
		flex: 1;
	}
	/* Where a task list has its tick: the titles line up with the Completed page's. */
	.lead {
		width: 22px;
		flex-shrink: 0;
		display: inline-flex;
		justify-content: center;
		color: var(--text-faint);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 40px;
		padding: 4px 8px;
		margin: 0 -8px;
		border-bottom: 1px solid var(--border);
	}
	.row:hover {
		background: var(--bg-elevated);
	}
	.main {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px 10px;
	}
	.title {
		font-size: var(--fs-md);
		line-height: 1.35;
		color: var(--text-dim);
		overflow-wrap: anywhere;
	}
	.labels {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px;
		align-items: center;
	}
	.note {
		font-size: var(--fs-xs);
		color: var(--text-faint);
	}
	.c-left {
		width: 90px;
		flex-shrink: 0;
		font-size: var(--fs-sm);
		color: var(--text-faint);
	}
	.c-act {
		width: 150px;
		flex-shrink: 0;
		display: flex;
		justify-content: flex-end;
		gap: 6px;
	}
	.quiet {
		color: var(--text-dim);
	}
	.more {
		margin-top: 8px;
	}
	/* Narrow (a phone, a small window): the title on its own line, the rest beneath. */
	@container binlist (max-width: 560px) {
		.head {
			display: none;
		}
		.row {
			flex-wrap: wrap;
			row-gap: 4px;
			padding-top: 8px;
			padding-bottom: 8px;
		}
		.main {
			flex-basis: calc(100% - 34px);
		}
		.c-left {
			padding-left: 34px;
		}
		.c-left {
			width: auto;
			flex: 1;
		}
		.c-act {
			width: auto;
		}
	}
</style>
