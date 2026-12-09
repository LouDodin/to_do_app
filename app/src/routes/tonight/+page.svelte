<script lang="ts">
	// Tonight is a step of the Tomorrow page since 9 Dec 2026: old links land there.
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	onMount(() => goto('/today-review#tonight', { replaceState: true }));
</script>
