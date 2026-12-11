<script lang="ts">
	import { shown } from '../lib/stores/features.svelte';
	// Home page (9 Dec 2026, Lou: "one morning page with feedback of night + to do of today"): the Morning
	// brief of the night (components/MorningBrief.svelte) with today's blocks inside it, right after what blocks.
	// The view (All / Pro / Perso) is chosen in the top bar (the Inbox is its own page,
	// /inbox, since 13 Nov 2026). It shows a filter box at the top, then
	// today's actionable tasks in blocks: Today, This week (the week's list), Red, Available. As soon as something is typed or
	// chosen in the filter box, the matching tasks of the view replace the blocks (25 Oct 2026);
	// the former list of "all the other tasks" is gone.
	import { liveState } from '../lib/db/live.svelte';
	import { getHomeBlocks } from '../lib/db/queries';
	import { areaFilter } from '../lib/stores/areaFilter.svelte';
	import TaskList from '../lib/components/TaskList.svelte';
	import SelfFilterBar from '../lib/components/SelfFilterBar.svelte';
	import { selfFilter } from '../lib/stores/selfFilter.svelte';
	import { pageSearch } from '../lib/stores/pageSearch.svelte';
	import { isActive, matchSelfFilter } from '../lib/utils/selfFilter';
	import { db } from '../lib/db/schema';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import NewTaskDialog from '../lib/components/NewTaskDialog.svelte';
	import Icon from '../lib/components/Icon.svelte';
	import MorningBrief from '../lib/components/MorningBrief.svelte';
	import AutoPlanDialog from '../lib/components/AutoPlanDialog.svelte';
	import AwayCard from '../lib/components/AwayCard.svelte';
	import { acceptReview, backToMe } from '../lib/actions/ai';
	import { toastStore } from '../lib/stores/toast.svelte';
	import { morningDays } from '../lib/stores/morning.svelte';
	import { planFor } from '../lib/utils/autoPlan';
	import { today as localToday } from '../lib/utils/projectMeta';
	import { addTaskLabel } from '../lib/actions/tasks';
	import { ensureLabel } from '../lib/actions/labels';
	import { clearMulti } from '../lib/stores/multiSelect.svelte';
	import { latestAiNote } from '../lib/utils/aiNote';

	// + next to each block (19 Nov 2026, Lou #566): a new task with that block's label.
	const BLOCK_LABEL: Record<string, string> = { Today: 'today', 'This week': 'week', Red: 'p1', Available: 'next-action' };
	let adding = $state<string | null>(null);
	let autoPlan = $state(false);

	// Drag a task between Today and This week (20 Nov 2026, Lou #581): it gets that block's label
	// and loses the other one (actions/tasks.ts: never both).
	let dropOn = $state<string | null>(null);
	const isTaskDrag = (e: DragEvent) => !!e.dataTransfer?.types.includes('application/x-task-id');
	function over(e: DragEvent, block: string) {
		if (!isTaskDrag(e)) return;
		e.preventDefault();
		dropOn = block;
	}
	async function drop(e: DragEvent, block: string) {
		dropOn = null;
		if (!isTaskDrag(e)) return;
		e.preventDefault();
		let ids: number[] = [];
		try {
			ids = JSON.parse(e.dataTransfer?.getData('application/x-task-ids') || '[]');
		} catch {
			ids = [];
		}
		if (!ids.length) ids = [Number(e.dataTransfer?.getData('application/x-task-id'))].filter((n) => n);
		const label = await ensureLabel(BLOCK_LABEL[block], block === 'Today' ? '000000' : '1e88e5');
		const inBlock = new Set((block === 'Today' ? blocks.value.today : blocks.value.week).map((t) => t.id));
		const moved = ids.filter((id) => !inBlock.has(id));
		for (const id of moved) await addTaskLabel(id, label);
		if (moved.length) clearMulti();
	}

	const blocks = liveState(
		() => {
			const view = areaFilter.area;
			// Ongoing tasks get their own block only when it is shown (Settings › Pages and features).
			return getHomeBlocks(view, shown('ongoing') && shown('home:ongoing')).then((b) => ({ ...b, view: view as string }));
		},
		{ ongoing: [], review: [], today: [], week: [], red: [], available: [], all: [], pool: [], unsorted: [], view: '' as string }
	);
	const projects = liveState(() => db.projects.toArray(), []);
	// Today = the day's list and what the Night shift planned for today (9 Dec 2026: one list of the day).
	const mornings = morningDays();
	const plannedIds = $derived.by(() => {
		const d = mornings.value[0]?.data;
		return d && d.day === localToday() ? [...(d.night?.planned ?? []), ...(d.away?.planned ?? [])] : [];
	});
	const todayList = $derived.by(() => {
		const have = new Set(blocks.value.today.map((t) => t.id));
		const extra = blocks.value.pool.filter((t) => !t.done && plannedIds.includes(t.id) && !have.has(t.id));
		return [...blocks.value.today, ...extra];
	});
	// The most pressing of today's tasks: the "Start here" when the night gave none.
	const firstTask = $derived(planFor([...blocks.value.ongoing, ...todayList], new Date(), 1e6, plannedIds)[0]?.t ?? todayList[0]);
	// Searched in the whole view (All, Perso or Pro), Today, Red and Available included.
	// 30 Nov 2026 (Lou: one search box): the words come from the top bar's box; labels, due date and
	// project from the Filter button.
	const criteria = $derived({ ...selfFilter.value, text: pageSearch.q });
	const filtering = $derived(isActive(criteria));
	const filtered = $derived(filtering ? blocks.value.pool.filter((t) => matchSelfFilter(t, criteria, projects.value)) : []);
	let filterOpen = $state(false);
	const barShown = $derived(filterOpen || isActive({ ...selfFilter.value, text: '' }));
	const openCount = $derived(filtered.filter((t) => !t.done).length);

	// Old links to the Inbox view (/?view=inbox) open the Inbox page (13 Nov 2026).
	onMount(() => {
		const q = new URLSearchParams(location.search).get('view')?.toLowerCase();
		if (q === 'inbox' || q === 'input') goto('/inbox', { replaceState: true });
	});

	// Today's open-task count in the browser tab title.
	const pageTitle = $derived(
		todayList.length > 0 ? `(${todayList.length}) Orga` : 'Orga'
	);
</script>

<svelte:head>
	<title>{pageTitle}</title>
</svelte:head>

{#snippet dayBlocks()}
			{#if blocks.value.review.length}
				<section aria-label="To review" style="--col-extra: 320px">
					<div class="block-head"><h2 class="section-title">To review</h2><span class="hint">done by Claude: check, then accept or take back</span></div>
					<TaskList tasks={blocks.value.review} emptyLabel="" simple completed="hide">
						{#snippet extra(t)}
							{@const note = latestAiNote(t.description)}
							<span class="rv">
								{#if note}<span class="rv-note" title={note}>{note}</span>{/if}
								<span class="rv-buttons">
									<button class="btn btn-outline small" onclick={() => acceptReview(t.id).then(() => toastStore.success('Accepted: done'))} title="It is right: mark it done">Accept</button>
									<button class="btn small" onclick={() => backToMe(t.id).then(() => toastStore.success('Back to you: open, without the AI labels'))} title="Not right or not finished: it stays open for you">Take back</button>
								</span>
							</span>
						{/snippet}
					</TaskList>
				</section>
			{/if}
			{#if blocks.value.ongoing.length && shown('home:ongoing') && shown('ongoing')}
				<section>
					<div class="block-head"><h2 class="section-title">Ongoing</h2></div>
					<TaskList tasks={blocks.value.ongoing} emptyLabel="" simple completed="hide" />
				</section>
			{/if}
			{#if shown('home:today')}<section class="drop" class:over={dropOn === 'Today'} data-block="today" role="group" aria-label="Today" ondragover={(e) => over(e, 'Today')} ondragleave={(e) => !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node) && (dropOn = null)} ondrop={(e) => drop(e, 'Today')}>
				<div class="block-head"><h2 class="section-title">Today</h2><button class="autoplan" onclick={() => (autoPlan = true)} title="Propose a list for today that fits your time">Plan my day</button><button class="plus" onclick={() => (adding = 'Today')} aria-label="New task in Today" title="New task here"><Icon name="plus" size={14} /></button></div>
				<TaskList tasks={todayList} emptyLabel="Nothing for today" simple completed="hide" />
			</section>{/if}

			{#if shown('home:week')}<section class="drop" class:over={dropOn === 'This week'} data-block="week" role="group" aria-label="This week" ondragover={(e) => over(e, 'This week')} ondragleave={(e) => !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node) && (dropOn = null)} ondrop={(e) => drop(e, 'This week')}>
				<div class="block-head"><h2 class="section-title">This week</h2><button class="plus" onclick={() => (adding = 'This week')} aria-label="New task in This week" title="New task here"><Icon name="plus" size={14} /></button></div>
				<TaskList tasks={blocks.value.week} emptyLabel="Nothing planned for the week" simple completed="hide" />
			</section>{/if}

{/snippet}

<div class="home page">
		<div class="finder">
			{#if barShown}
				<SelfFilterBar count={openCount} />
			{:else}
				<button class="filter-btn" onclick={() => (filterOpen = true)} title="Filter by labels, due date or project"><Icon name="filter" size={15} /> Filter</button>
			{/if}
		</div>
		{#if filtering}
			<section class="results" aria-label="Matching tasks">
				<TaskList tasks={filtered} emptyLabel="No task matches" simple completed="hide" />
			</section>
		{:else}
			{#if shown('home:morning')}
				<MorningBrief main={dayBlocks} first={firstTask} />
			{:else}
				{@render dayBlocks()}
			{/if}

			{#if shown('home:red')}<section>
				<div class="block-head"><h2 class="section-title">Red</h2><button class="plus" onclick={() => (adding = 'Red')} aria-label="New task in Red" title="New task here"><Icon name="plus" size={14} /></button></div>
				<TaskList tasks={blocks.value.red} emptyLabel="Nothing urgent" simple completed="hide" />
			</section>{/if}

			{#if shown('home:available')}<section>
				<div class="block-head"><h2 class="section-title">Available</h2><button class="plus" onclick={() => (adding = 'Available')} aria-label="New task in Available" title="New task here"><Icon name="plus" size={14} /></button></div>
				<TaskList tasks={blocks.value.available} emptyLabel="Nothing available" simple completed="hide" />
			</section>{/if}
			{#if shown('home:morning') && mornings.value.length}<AwayCard />{/if}
			{#if shown('home:morning')}<p class="prevlink"><a href="/morning">Previous mornings ›</a></p>{/if}
		{/if}
</div>

{#if autoPlan}<AutoPlanDialog when="today" onClose={() => (autoPlan = false)} />{/if}
{#if adding}
	<NewTaskDialog labelTitles={[BLOCK_LABEL[adding]]} onClose={() => (adding = null)} />
{/if}

<style>
	.hint { color: var(--text-faint); font-size: var(--fs-xs, 0.75rem); }
	.rv { display: inline-flex; flex-direction: column; align-items: flex-end; gap: 4px; }
	.rv-note {
		max-width: 100%;
		font-size: var(--fs-xs, 0.75rem);
		color: var(--text-dim);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.rv-buttons { display: inline-flex; gap: 6px; }
	.autoplan { margin-left: auto; font-size: var(--fs-xs, 0.75rem); padding: 2px 10px; border: 1px solid var(--border); border-radius: 999px; color: var(--text-dim); }
	.autoplan:hover { color: var(--text); background: var(--bg-hover); }
	.prevlink { margin: 18px 0 0; font-size: var(--fs-sm); color: var(--text-faint); }
	.block-head {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 6px;
	}
	.block-head .section-title {
		margin: 0;
	}
	.plus {
		width: 24px;
		height: 24px;
		display: grid;
		place-items: center;
		border-radius: 6px;
		color: var(--text-faint);
		opacity: 0;
		transition: opacity 0.12s;
	}
	section:hover .plus,
	.plus:focus-visible {
		opacity: 1;
	}
	.plus:hover {
		color: var(--text);
		background: var(--bg-hover);
	}
	@media (hover: none) {
		.plus {
			opacity: 0.7;
			width: 36px;
			height: 36px;
			margin: -6px 0;
		}
	}
	.home {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.finder {
		margin-top: 14px;
	}
	section.results {
		margin-top: 4px;
	}
	section {
		margin-top: 18px;
	}
	section.drop {
		border-radius: var(--radius);
		outline: 2px dashed transparent;
		outline-offset: 4px;
		transition: outline-color 0.1s;
	}
	section.drop.over {
		outline-color: var(--accent);
	}
	.filter-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 10px;
		border-radius: var(--radius);
		font-size: var(--fs-sm);
		color: var(--text-dim);
	}
	.filter-btn:hover {
		background: var(--bg-hover);
		color: var(--text);
	}
</style>
