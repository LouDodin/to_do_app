<script lang="ts">
	// Morning (8 Dec 2026, Lou: "a Morning page that indicates the things I should check today").
	// Built by the Mac every morning at 06:00 (its local time): the Mac's chain writes one task a day in the
	// project "Morning" (title "Morning — Tue 9 Dec", description = the page: what to check today, e-mails,
	// files it could not place, article of the day, yesterday in the PhD, feedback of every automation).
	// This page shows the newest one, and the previous days underneath. Nothing to tick: the Mac closes
	// yesterday's page itself.
	import { liveState } from '../../lib/db/live.svelte';
	import { db } from '../../lib/db/schema';
	import { renderDescription } from '../../lib/utils/markdown';
	import Icon from '../../lib/components/Icon.svelte';

	const projects = liveState(() => db.projects.toArray(), []);
	const tasks = liveState(() => db.tasks.toArray(), []);
	const morningId = $derived(projects.value.find((p) => p.title === 'Morning')?.id);
	const days = $derived(
		morningId === undefined
			? []
			: tasks.value
					.filter((t) => t.project_id === morningId)
					.sort((a, b) => (b.created ?? '').localeCompare(a.created ?? '') || b.id - a.id)
	);
	const today = $derived(days[0]);
	let openOld = $state<number | null>(null);
</script>

<svelte:head>
	<title>Morning — Orga</title>
</svelte:head>

<section class="morning">
	<h1><Icon name="sun" size={22} /> {today ? today.title : 'Morning'}</h1>
	{#if morningId === undefined}
		<p class="muted">No Morning page yet: the Mac builds it every day at 06:00 (and when it wakes, if it was asleep).</p>
	{:else if !today}
		<p class="muted">Nothing yet today.</p>
	{:else}
		<div class="page">{@html renderDescription(today.description)}</div>
		{#if days.length > 1}
			<h2>Previous days</h2>
			<ul class="old">
				{#each days.slice(1, 15) as d (d.id)}
					<li>
						<button class="link" onclick={() => (openOld = openOld === d.id ? null : d.id)}>{d.title}</button>
						{#if openOld === d.id}<div class="page small">{@html renderDescription(d.description)}</div>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</section>

<style>
	.morning { max-width: 820px; margin: 0 auto; padding: 16px 20px 40px; }
	h1 { display: flex; align-items: center; gap: 8px; font-size: 1.5rem; margin: 4px 0 14px; }
	h2 { font-size: 1.05rem; margin: 28px 0 8px; }
	.page :global(ul) { padding-left: 1.2em; }
	.page :global(li) { margin: 3px 0; }
	.page :global(p) { margin: 10px 0 4px; }
	.small { font-size: 0.92em; opacity: 0.9; border-left: 3px solid var(--border, #ddd); padding-left: 10px; }
	.old { list-style: none; padding: 0; }
	.link { background: none; border: none; padding: 4px 0; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; }
	.muted { opacity: 0.7; }
</style>
