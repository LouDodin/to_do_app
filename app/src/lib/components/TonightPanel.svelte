<script lang="ts">
	// Tonight (9 Dec 2026, Lou: the evening "tasks of interest" for the Night shift), a step of the Tomorrow
	// page since Lou's "no separation between tasks and automations". Three things:
	//  - the tasks marked "for tonight" (from any task's menu, or added here from a search): the night works on
	//    them first, then takes the mark off and says what it did on the next Morning page;
	//  - a box for a wish or a question (a task in "Wishes & questions", answered in the night report);
	//  - what the night did last time with the tasks it was given.
	import { liveState } from '../db/live.svelte';
	import { db } from '../db/schema';
	import { isTonight, isTaskPending } from '../utils/context';
	import { isBinProject, isSystemProject } from '../utils/bin';
	import { isPaper } from '../actions/bibliography';
	import { setTaskTonight } from '../actions/tasks';
	import { addWish, macRequest, WISHES_PROJECT } from '../actions/night';
	import { MAC_REQUESTS_PROJECT } from '../utils/bin';
	import { morningDays } from '../stores/morning.svelte';
	import { toastStore } from '../stores/toast.svelte';
	import { matchText } from '../utils/selfFilter';
	import TaskList from './TaskList.svelte';
	import AwayCard from './AwayCard.svelte';
	import Icon from './Icon.svelte';
	import type { VikunjaTask, VikunjaProject } from '../types';

	const tasks = liveState(() => db.tasks.filter((t) => !t.done).toArray(), [] as VikunjaTask[]);
	const projects = liveState(() => db.projects.toArray(), [] as VikunjaProject[]);
	const byId = $derived(new Map(projects.value.map((p) => [p.id, p])));
	const usable = (t: VikunjaTask) => {
		const p = byId.get(t.project_id);
		return !(p && (isBinProject(p) || isSystemProject(p))) && !isPaper(t);
	};
	const marked = $derived(tasks.value.filter((t) => isTonight(t) && usable(t)));
	const wishesId = $derived(projects.value.find((p) => p.title.trim().toLowerCase() === WISHES_PROJECT.toLowerCase())?.id);
	const wishes = $derived(wishesId === undefined ? [] : tasks.value.filter((t) => t.project_id === wishesId && !/^away\b/i.test(t.title)));

	// Add a task to tonight by searching for it.
	let q = $state('');
	const found = $derived(
		q.trim().length < 2
			? []
			: tasks.value.filter((t) => usable(t) && !isTonight(t) && !isTaskPending(t) && matchText(t, q, byId.get(t.project_id)?.title ?? '')).slice(0, 8)
	);

	let wish = $state('');
	async function sendWish(e: Event) {
		e.preventDefault();
		if (!wish.trim()) return;
		await addWish(wish);
		wish = '';
		toastStore.success('Sent to the Night shift');
	}

	// Wake-up time (9 Dec 2026, Lou: the night works until shortly before it and has everything ready by then).
	// A request "Wake HH:MM" in the hidden project Mac requests, with "wake: HH:MM" and "Sent from Orga";
	// the newest one of the evening counts.
	const wakeReq = $derived(
		tasks.value.concat().filter((t) => byId.get(t.project_id)?.title === MAC_REQUESTS_PROJECT && /^wake\b/i.test(t.title.trim())).sort((a, b) => b.id - a.id)[0]
	);
	const doneWake = liveState(() => db.tasks.filter((t) => t.done && /^wake\b/i.test(t.title.trim()) && Date.now() - Date.parse(t.created ?? '') < 20 * 3600e3).toArray(), [] as VikunjaTask[]);
	const lastWake = $derived(wakeReq ?? doneWake.value.sort((a, b) => b.id - a.id)[0]);
	const plainText = (html = '') => html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '');
	const wakeAnswer = $derived(lastWake ? plainText(lastWake.description).split('\n').map((l) => l.trim()).filter((l) => /^mac:/i.test(l)).pop() ?? '' : '');
	let wake = $state((typeof localStorage !== 'undefined' && localStorage.getItem('orga_wake')) || '07:00');
	async function sendWake(e: Event) {
		e.preventDefault();
		if (!/^\d\d:\d\d$/.test(wake)) return;
		localStorage.setItem('orga_wake', wake);
		await macRequest(`Wake ${wake}`, `<p>wake: ${wake}</p><p>Sent from Orga on ${new Date().toLocaleString('en-GB')}.</p>`);
		toastStore.success(`The night has everything ready by ${wake}`);
	}

	const days = morningDays();
	const last = $derived(days.value.find((d) => d.data?.night?.handled?.length));
	const allById = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const titleOf = $derived(new Map(allById.value.map((t) => [t.id, t.title])));
</script>

<p class="lead">What the Night shift works on first tonight (from midnight until shortly before you wake up). It takes the mark off each task when it is done and tells you on tomorrow's Home page.</p>
	<form class="card wake" onsubmit={sendWake} aria-label="Wake-up time">
		<label>I plan to wake up at <input type="time" bind:value={wake} /></label>
		<button class="btn btn-primary small">Tell the night</button>
		{#if lastWake}<span class="meta">{wakeAnswer ? wakeAnswer.replace(/^mac:\s*/i, '') : `sent: ${lastWake.title.replace(/^wake\s*/i, '')}`}</span>{/if}
	</form>
	<div class="card" aria-label="Tasks for tonight">
		<h2>Tasks for tonight <span class="n">{marked.length}</span></h2>
		<TaskList tasks={marked} emptyLabel="No task yet. Mark one from its menu (For tonight) or find it below.">
			{#snippet extra(t)}
				<button class="btn small" onclick={() => setTaskTonight(t.id, false)} title="Not for tonight">Remove</button>
			{/snippet}
		</TaskList>
		<input class="find" type="search" bind:value={q} placeholder="Find a task to add…" aria-label="Find a task to add for tonight" />
		{#if found.length}
			<ul class="found">
				{#each found as t (t.id)}
					<li>
						<span>{t.title} <span class="meta">· {byId.get(t.project_id)?.title ?? ''}</span></span>
						<button class="btn btn-outline small" onclick={() => { void setTaskTonight(t.id, true); q = ''; }}>Add</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	<div class="card" aria-label="A wish or a question">
		<h2>A wish or a question</h2>
		<form onsubmit={sendWish} class="row">
			<input type="text" bind:value={wish} placeholder="Something to find out, prepare or build tonight" aria-label="A wish or a question for the night" />
			<button class="btn btn-primary" disabled={!wish.trim()}>Send</button>
		</form>
		{#if wishes.length}
			<h3>Open in {WISHES_PROJECT}</h3>
			<TaskList tasks={wishes} emptyLabel="" showProject={false} />
		{/if}
	</div>

	<AwayCard open />

	{#if last}
		<div class="card" aria-label="What the night did">
			<h2>What the night did ({last.task.title})</h2>
			<ul class="plain">
				{#each last.data?.night?.handled ?? [] as h (h.id)}
					<li><a href="/task/{h.id}">{titleOf.get(h.id) ?? `task ${h.id}`}</a>: {h.did}</li>
				{/each}
			</ul>
		</div>
	{/if}

<style>
	.wake { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
	.card { border: 1px solid var(--border); border-radius: var(--radius, 8px); padding: 12px 14px; margin-bottom: 14px; }
	h2 { display: flex; align-items: center; gap: 6px; font-size: 1.02rem; margin: 0 0 8px; }
	h3 { font-size: var(--fs-sm); color: var(--text-dim); margin: 12px 0 4px; }
	.n { margin-left: auto; font-weight: 400; color: var(--text-faint); font-size: var(--fs-sm); }
	.find { width: 100%; margin-top: 10px; }
	.found, .plain { list-style: none; padding: 0; margin: 6px 0 0; }
	.found li { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 4px 0; border-bottom: 1px solid var(--border); }
	.plain li { padding: 3px 0; overflow-wrap: anywhere; }
	.row { display: flex; gap: 8px; }
	.row input { flex: 1; min-width: 0; }
	.meta { color: var(--text-faint); font-size: var(--fs-sm); }
	.small { padding: 2px 10px; font-size: var(--fs-sm); }
	.lead { margin: 0 0 10px; color: var(--text-faint); font-size: var(--fs-sm); }
</style>
