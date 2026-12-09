<script lang="ts">
	// The Morning archive (9 Dec 2026): since Lou's "one morning page with feedback of night + to do of today",
	// the brief lives on the Home page (components/MorningBrief.svelte). This page keeps the newest brief on
	// its own and the previous days, for looking back; it is no longer in the menu (Home › Previous mornings).
	import { renderDescription } from '$lib/utils/markdown';
	import { morningDays } from '$lib/stores/morning.svelte';
	import MorningBrief from '$lib/components/MorningBrief.svelte';

	const days = morningDays();
	let openOld = $state<number | null>(null);
</script>

<svelte:head>
	<title>Previous mornings — Orga</title>
</svelte:head>

<section class="morning">
	<h1>Mornings</h1>
	<MorningBrief archive />
	{#if days.value.length > 1}
		<h2 class="prev">Previous days</h2>
		<ul class="old">
			{#each days.value.slice(1, 30) as o (o.task.id)}
				<li>
					<button class="link" onclick={() => (openOld = openOld === o.task.id ? null : o.task.id)}>{o.task.title}</button>
					{#if openOld === o.task.id}<div class="oldpage">{@html renderDescription(o.html)}</div>{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.morning { max-width: 820px; margin: 0 auto; padding: 16px 20px 40px; }
	h1 { font-size: 1.5rem; margin: 4px 0 10px; }
	.prev { font-size: 1.02rem; margin: 28px 0 8px; }
	.old { list-style: none; padding: 0; }
	.oldpage { font-size: 0.92em; border-left: 3px solid var(--border, #ddd); padding-left: 10px; }
	.oldpage :global(ul) { padding-left: 1.2em; }
	.link { background: none; border: none; padding: 4px 0; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; }
</style>
