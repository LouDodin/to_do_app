<script lang="ts">
	import { shown as featureShown } from '../../lib/stores/features.svelte';
	// 9 Dec 2026: step 4, Tonight (components/TonightPanel.svelte), and a second button on each task to give it to
	// the Night shift (hidden label ctx:tonight).
	// Tomorrow's priorities: each evening, choose what really needs doing tomorrow. A task chosen
	// for tomorrow gets the `today` label (it shows in Today on the home page).
	// Redone 13 Nov 2026 (Lou: as few sections as possible, only what is ahead, no figures), and
	// on 14 Nov "Planned for today, not done" became the first group of To consider, and Clean the
	// Inbox came first:
	//   0. Clean the Inbox: a link to it with what waits there; ticked once it is empty.
	//   1. Your list for tomorrow: what was chosen for tomorrow (★ takes it off).
	//   2. To consider: planned for today and not done (★ = still on the list for tomorrow), due by
	//      tomorrow, the week's list, next actions, due soon, due later, recently added
	//      (utils/reviews.ts), each with ☆.
	import { liveState } from '../../lib/db/live.svelte';
	import { inArea } from '../../lib/stores/areaFilter.svelte';
	import { getLabelIdByTitle, isSingleTasksProject } from '../../lib/db/queries';
	import { addTaskLabel, removeTaskLabel, setTaskTonight } from '../../lib/actions/tasks';
	import { isTonight } from '../../lib/utils/context';
	import TonightPanel from '../../lib/components/TonightPanel.svelte';
	import AutoPlanDialog from '../../lib/components/AutoPlanDialog.svelte';
	import { db } from '../../lib/db/schema';
	import { tomorrowReview, weeklyReview, candidates as findCandidates, excludedProjectIds, plannedNotDone, ongoingTasks } from '../../lib/utils/reviews';
	import TaskList from '../../lib/components/TaskList.svelte';
	import GroupBySwitch from '../../lib/components/GroupBySwitch.svelte';
	import { groupByProject } from '../../lib/utils/projectGroups';
	import ReviewStep from '../../lib/components/ReviewStep.svelte';
	import type { VikunjaTask } from '../../lib/types';
	import { dayPlans, refreshDayPlan, noteChosenForTomorrow } from '../../lib/stores/dayPlan.svelte';
	import { dayKey } from '../../lib/utils/dayPlan';
	import { onMount } from 'svelte';
	import Icon from '../../lib/components/Icon.svelte';
	import { inboxTicked, toggleInboxTick } from '../../lib/stores/inboxTick.svelte';

	onMount(() => void refreshDayPlan());
	let autoPlan = $state(false);
	// Tonight (9 Dec 2026): the tasks given to the Night shift, in the evening review, for the account the
	// Mac and the night write to (it has the project "Morning").
	const morningProject = liveState(() => db.projects.filter((p) => p.title === 'Morning' && !p.is_archived).count(), 0);
	const hasMorning = $derived(morningProject.value > 0);

	const tasks = liveState(() => db.tasks.toArray(), []);
	const projects = liveState(() => db.projects.toArray(), []);
	// The projects the saved filter "Tomorrow" leaves out are left out here too.
	const filters = liveState(() => db.filters.toArray(), []);
	const todayLabelId = liveState(() => getLabelIdByTitle('today'), undefined);

	// All / Pro / Perso applies here too (3 Dec 2026); the Inbox line counts every task.
	const areaTasks = $derived.by(() => {
		const byId = new Map(projects.value.map((p) => [p.id, p]));
		return tasks.value.filter((t) => inArea(t, byId));
	});
	const r = $derived(tomorrowReview(areaTasks, projects.value));
	const inbox = $derived(weeklyReview(tasks.value, projects.value).inbox);
	const inboxDone = $derived(inboxTicked('tomorrow', inbox.length === 0));
	const hasToday = (t: VikunjaTask) => (t.labels ?? []).some((l) => l.title.toLowerCase() === 'today');

	// On today's list at some point today (utils/dayPlan.ts), still to do.
	// Ongoing first, and only there (20 Nov 2026, Lou #582).
	const ongoingAll = $derived(featureShown('ongoing') ? ongoingTasks(areaTasks, projects.value) : []);
	const leftover = $derived(plannedNotDone(areaTasks, projects.value, new Set(dayPlans.plans[dayKey(new Date())] ?? [])).filter((t) => !ongoingAll.includes(t)));
	const leftoverIds = $derived(new Set(leftover.map((t) => t.id)));
	// 1. Chosen for tomorrow, apart from the tasks planned for today and not done.
	const chosen = $derived(r.chosen.filter((t) => !leftoverIds.has(t.id)));
	// 2. Everything else worth a look, in groups.
	const shown = $derived(new Set([...r.chosen, ...leftover].map((t) => t.id)));
	const groups = $derived.by(() => {
		// Ongoing first (20 Nov 2026, Lou #582).
		const ongoing = ongoingAll.filter((t) => !shown.has(t.id));
		const dueSoon = r.dueSoon.filter((t) => !shown.has(t.id) && !ongoing.includes(t));
		const skip = new Set([...shown, ...ongoing.map((t) => t.id), ...dueSoon.map((t) => t.id)]);
		const rest = findCandidates(areaTasks, projects.value, {
			skip,
			excluded: excludedProjectIds(filters.value.find((f) => f.title.toLowerCase() === 'tomorrow')?.filters?.filter),
			singleProjects: new Set(projects.value.filter((p) => isSingleTasksProject(p)).map((p) => p.id))
		}).map((g) => [g.group === 'Due soon' ? 'Due in the next two weeks' : g.group, g.tasks] as [string, VikunjaTask[]]);
		return [
			...(ongoing.length ? [['Ongoing', ongoing] as [string, VikunjaTask[]]] : []),
			...(leftover.length ? [['Planned for today, not done', leftover] as [string, VikunjaTask[]]] : []),
			...(dueSoon.length ? [['Due by tomorrow', dueSoon] as [string, VikunjaTask[]]] : []),
			...rest
		];
	});
	let folded = $state<string[]>(['Due later', 'Recently added']);
	// 3 Dec 2026 (Lou): the same tasks by project instead, the soonest due first in each, no date
	// headings; all open (a click on a name folds it).
	let groupBy = $state<'due' | 'project'>('due');
	const shownGroups = $derived(
		groupBy === 'project' ? groupByProject(groups.flatMap(([, l]) => l), projects.value).map((g) => [g.name, g.tasks] as [string, VikunjaTask[]]) : groups
	);
	let foldedProjects = $state<string[]>([]);
	const toggleGroup = (g: string) => {
		if (groupBy === 'project') foldedProjects = foldedProjects.includes(g) ? foldedProjects.filter((x) => x !== g) : [...foldedProjects, g];
		else folded = folded.includes(g) ? folded.filter((x) => x !== g) : [...folded, g];
	};

	const tomorrowName = $derived.by(() => {
		const d = new Date();
		d.setDate(d.getDate() + 1);
		return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
	});
	// More than this on one day's list: a gentle word, as a long list rarely gets finished.
	const MANY = 7;

	async function choose(id: number) {
		await noteChosenForTomorrow(id);
		if (todayLabelId.value) await addTaskLabel(id, todayLabelId.value);
	}
	async function unchoose(id: number) {
		if (todayLabelId.value) await removeTaskLabel(id, todayLabelId.value);
	}
</script>

<svelte:head>
	<title>Tomorrow — Orga</title>
</svelte:head>

<!-- 15 Nov 2026: a moon (the menu's Tomorrow) instead of the star. -->
{#snippet star(t: VikunjaTask)}
	{#if hasToday(t)}
		<button class="choose on" onclick={() => unchoose(t.id)} title="Take it off tomorrow's list" aria-label="Take it off tomorrow's list" aria-pressed="true"><Icon name="moon" size={15} /></button>
	{:else}
		<button class="choose" onclick={() => choose(t.id)} title="Add it to tomorrow's list" aria-label="Add it to tomorrow's list" aria-pressed="false"><Icon name="moon" size={15} /></button>
	{/if}
	{#if hasMorning}<button class="choose" class:on={isTonight(t)} onclick={() => setTaskTonight(t.id, !isTonight(t))} title={isTonight(t) ? 'Not for tonight' : 'For tonight: the Night shift works on it first'} aria-label="For tonight" aria-pressed={isTonight(t)}><Icon name="stars" size={15} /></button>{/if}
{/snippet}

<div class="review page">
	<header class="page-head">
		<div><h1>Tomorrow</h1><p class="page-sub">{tomorrowName}</p></div>
	</header>

	{#if !todayLabelId.value}
		<p class="note">Create a “today” label first (menu › Labels).</p>
	{/if}

	<ReviewStep n={1} id="inbox" title="Clean the Inbox" ticked={inboxDone} onTick={() => toggleInboxTick('tomorrow', inbox.length === 0)} period="for today">
		<!-- 14 Nov 2026: the box ticks itself when the Inbox is empty, and by hand (kept until the app
		     is reloaded); only Open goes to the Inbox. -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (the box is the keyboard control) -->
		<div class="inrow" class:done={inboxDone} onclick={(e) => !(e.target as HTMLElement).closest('a, button') && toggleInboxTick('tomorrow', inbox.length === 0)}>
			<button class="box" role="checkbox" aria-checked={inboxDone} aria-label="Inbox" title="Ticks itself once the Inbox is empty; click to tick it yourself" onclick={() => toggleInboxTick('tomorrow', inbox.length === 0)}>{inboxDone ? '✓' : ''}</button>
			<span class="rlabel">Inbox</span>
			{#if inbox.length}<span class="rhint">{inbox.slice(0, 3).map((t) => t.title).join(' · ')}</span><a class="open" href="/inbox">Open ›</a>{:else}<span class="rhint">Empty</span>{/if}
		</div>
	</ReviewStep>

	<ReviewStep n={2} id="chosen" title="Your list for tomorrow" open>
		<div class="autorow"><button class="btn btn-outline" onclick={() => (autoPlan = true)}>Plan tomorrow automatically</button><span class="faint">a list that fits your time, from what is due, red, ongoing and the week's list</span></div>
		{#if r.chosen.length > MANY}
			<p class="note">A lot for one day.</p>
		{/if}
		<TaskList tasks={chosen} emptyLabel={leftover.length ? 'Nothing else yet' : 'Nothing chosen yet'} simple projectWidth="150px" lead={star} />
	</ReviewStep>

	<ReviewStep n={3} id="consider" title="To consider" open>
		<div class="gbar"><GroupBySwitch key="tomorrow" bind:value={groupBy} /></div>
		{#each shownGroups as [name, list], gi (name)}
			{@const isFolded = (groupBy === 'due' ? folded : foldedProjects).includes(name)}
			<button class="group" onclick={() => toggleGroup(name)} aria-expanded={!isFolded}><span class="gchev" class:open={!isFolded}>›</span> {name}{#if groupBy === 'project'} <span class="gn">{list.length}</span>{/if}</button>
			{#if !(groupBy === 'due' ? folded : foldedProjects).includes(name)}
				<!-- By project: the project is the heading, so no Project column, and the column names once. -->
				<div data-group={name}><TaskList tasks={list} emptyLabel="" simple projectWidth="150px" lead={star} columnHeads={groupBy === 'due' || gi === 0} /></div>
			{/if}
		{:else}
			<p class="empty-note">Nothing else</p>
		{/each}
	</ReviewStep>

	{#if hasMorning}
		<div id="tonight"><ReviewStep n={4} id="tonight" title="Tonight: what the night works on" open>
			<TonightPanel />
		</ReviewStep></div>
	{/if}
</div>
{#if autoPlan}<AutoPlanDialog when="tomorrow" onClose={() => (autoPlan = false)} />{/if}

<style>
	.autorow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 10px; }
	.autorow .faint { color: var(--text-faint); font-size: var(--fs-sm); }
	.gbar {
		display: flex;
		justify-content: flex-end;
		margin: -4px 0 6px;
	}
	.gn {
		color: var(--text-faint);
		font-size: var(--fs-xs);
		font-weight: 400;
	}
	.review {
		max-width: 1040px;
	}
	.note {
		font-size: var(--fs-sm);
		color: var(--text-dim);
		background: color-mix(in srgb, #f59e0b 12%, transparent);
		border-radius: var(--radius);
		padding: 8px 12px;
		margin: 0 0 12px;
	}
	.inrow {
		display: flex;
		cursor: pointer;
		align-items: center;
		gap: 12px;
		min-height: 40px;
		padding: 4px 8px;
		margin: 0 -8px;
		border-radius: var(--radius);
		color: var(--text);
		text-decoration: none;
	}
	/* Greyed on hover, like the other ticks (14 Nov 2026). */
	.inrow:hover {
		background: var(--bg-hover);
	}
	.open {
		flex: none;
		margin-left: auto;
		padding: 4px 10px;
		border-radius: var(--radius);
		border: 1px solid var(--border);
		font-size: var(--fs-sm);
		color: var(--text);
		text-decoration: none;
	}
	.open {
		background: var(--bg);
	}
	.open:hover {
		border-color: var(--border-strong, var(--text-faint));
	}
	.box {
		flex: none;
		width: 20px;
		height: 20px;
		border: 1.5px solid var(--border-strong, var(--text-faint));
		border-radius: 5px;
		display: grid;
		place-items: center;
		font-size: 13px;
		font-weight: 700;
		color: var(--accent-contrast, #fff);
	}
	.inrow.done .box {
		background: var(--accent);
		border-color: var(--accent);
	}
	.inrow.done .rlabel {
		color: var(--text-dim);
		text-decoration: line-through;
	}
	.rhint {
		flex: 1;
		min-width: 0;
		color: var(--text-faint);
		font-size: var(--fs-sm);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.group {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: var(--fs-xs);
		font-weight: 600;
		color: var(--text-dim);
		margin: 12px 0 2px;
		padding: 2px 0;
	}
	.group:first-child {
		margin-top: 0;
	}
	.gchev {
		display: inline-block;
		transition: transform 0.12s;
	}
	.gchev.open {
		transform: rotate(90deg);
	}
</style>
