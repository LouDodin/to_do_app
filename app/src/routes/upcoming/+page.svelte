<script lang="ts">
	// Upcoming is the Planner's List view since 30 Nov 2026 (Lou): old links and shortcuts land there.
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	onMount(() => void goto('/planner?view=list', { replaceState: true }));
</script>
