<script lang="ts">
	// Weekly review, step 2 (3 Dec 2026, Lou: "add weekly recurring tasks in the review: groceries,
	// watering the plants, the weekly cleaning"): the tasks that come back every week, with their
	// day, and a line to add one. Each is a real task repeating weekly (Vikunja's repeat): it shows on
	// its day (start date that day), is due that evening, and comes back a week later once ticked.
	import { db } from '../db/schema';
	import { liveState } from '../db/live.svelte';
	import { createTask, ensureHiddenLabel } from '../actions/tasks';
	import { isInboxProject, VALIDATED_LABEL } from '../utils/context';
	import { reviewable } from '../utils/reviews';
	import { WEEK_SECONDS } from '../utils/recurrence';
	import { hasDate } from '../utils/dates';
	import { projectOptions } from '../utils/projectOptions';
	import { toastStore } from '../stores/toast.svelte';
	import TaskList from './TaskList.svelte';
	import type { VikunjaTask } from '../types';

	const tasks = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const projects = liveState(() => db.projects.toArray(), []);
	const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
	const weekdayOf = (t: VikunjaTask) => (hasDate(t.due_date) ? (new Date(t.due_date!).getDay() + 6) % 7 : 7);
	const routines = $derived(
		reviewable(tasks.value, projects.value)
			.filter((t) => !t.done && t.repeat_mode !== 1 && t.repeat_after === WEEK_SECONDS)
			.sort((a, b) => weekdayOf(a) - weekdayOf(b) || a.title.localeCompare(b.title))
	);
	const options = $derived(projectOptions(projects.value).filter((o) => !isInboxProject(o.project.id, new Map(projects.value.map((p) => [p.id, p])))));

	let title = $state('');
	let day = $state(5); // Saturday
	let project = $state<number | null>(null);
	// The project last used here, or a "Single tasks" one, or the first.
	$effect(() => {
		if (project !== null || !options.length) return;
		let saved = NaN;
		try {
			saved = Number(localStorage.getItem('routine_project'));
		} catch {
			/* none */
		}
		project = options.find((o) => o.project.id === saved)?.project.id ?? options.find((o) => /^single tasks\b/i.test(o.project.title.trim()) && /perso/i.test(o.project.title))?.project.id ?? options.find((o) => /^single tasks\b/i.test(o.project.title.trim()))?.project.id ?? options[0].project.id;
	});

	/** The next such weekday (today included), at a time. */
	function next(weekday: number, h: number) {
		const d = new Date();
		d.setDate(d.getDate() + ((weekday - ((d.getDay() + 6) % 7) + 7) % 7));
		d.setHours(h, 0, 0, 0);
		return d;
	}
	async function add(e: SubmitEvent) {
		e.preventDefault();
		const t = title.trim();
		if (!t || project === null) return;
		await createTask({
			title: t,
			project_id: project,
			start_date: next(day, 0).toISOString(),
			due_date: next(day, 18).toISOString(),
			label_ids: [await ensureHiddenLabel(VALIDATED_LABEL, '4caf50')],
			repeat_after: WEEK_SECONDS,
			repeat_mode: 0
		});
		try {
			localStorage.setItem('routine_project', String(project));
		} catch {
			/* not remembered */
		}
		toastStore.success(`Every ${DAYS[day]}: ${t}`);
		title = '';
	}
</script>

{#snippet every(t: VikunjaTask)}
	<span class="every">Every {weekdayOf(t) < 7 ? DAYS[weekdayOf(t)] : 'week'}</span>
{/snippet}

<TaskList tasks={routines} emptyLabel="" simple projectWidth="150px" sub={every} />
{#if !routines.length}<p class="empty-note">No weekly task yet</p>{/if}
<form class="add" onsubmit={add}>
	<input type="text" bind:value={title} enterkeyhint="done" placeholder="Add a weekly task… (groceries, the plants)" aria-label="A weekly task" />
	<select bind:value={day} aria-label="Day of the week">
		{#each DAYS as d, i (d)}<option value={i}>{d}</option>{/each}
	</select>
	<select bind:value={project} aria-label="Project">
		{#each options as o (o.project.id)}<option value={o.project.id}>{o.label}</option>{/each}
	</select>
	<button class="btn btn-primary" disabled={!title.trim()}>Add</button>
</form>

<style>
	.every {
		font-size: var(--fs-xs);
		color: var(--text-faint);
	}
	.add {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 10px;
	}
	.add input {
		flex: 1 1 220px;
		min-width: 0;
	}
	.add select {
		flex: 0 1 auto;
		min-width: 0;
		max-width: 100%;
	}
</style>
