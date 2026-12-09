<script lang="ts">
	// Automations, the full table (linked from the Home page's Morning brief and the Weekly review; not in the menu
	// since 9 Dec 2026: tasks and automations live on the same pages).
	import AutomationsTable from '$lib/components/AutomationsTable.svelte';
	import Icon from '$lib/components/Icon.svelte';
</script>

<svelte:head>
	<title>Automations — Orga</title>
</svelte:head>

<section class="auto">
	<h1><Icon name="gauge" size={22} /> Automations</h1>
	<AutomationsTable />
</section>

<style>
	.auto { max-width: 980px; margin: 0 auto; padding: 16px 20px 40px; }
	h1 { display: flex; align-items: center; gap: 8px; font-size: 1.5rem; margin: 4px 0 2px; }
</style>
