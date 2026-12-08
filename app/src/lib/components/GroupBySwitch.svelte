<script lang="ts">
	import { untrack } from 'svelte';
	// Two small words: group the tasks by due date or by project (3 Dec 2026). Remembered on each
	// device, for each place that has it (`key`).
	let { value = $bindable('due'), key }: { value?: 'due' | 'project'; key: string } = $props();
	const store = untrack(() => `group_${key}`); // one place, fixed for the switch's life
	try {
		const v = localStorage.getItem(store);
		if (v === 'due' || v === 'project') value = v;
	} catch {
		/* not remembered */
	}
	function pick(v: 'due' | 'project') {
		value = v;
		try {
			localStorage.setItem(store, v);
		} catch {
			/* not remembered */
		}
	}
</script>

<div class="gb" role="radiogroup" aria-label="Group the tasks">
	<button class:on={value === 'due'} role="radio" aria-checked={value === 'due'} onclick={() => pick('due')}>By date</button>
	<button class:on={value === 'project'} role="radio" aria-checked={value === 'project'} onclick={() => pick('project')}>By project</button>
</div>

<style>
	.gb {
		display: inline-flex;
		gap: 2px;
		padding: 2px;
		border-radius: var(--radius);
		background: var(--bg-elevated);
		flex-shrink: 0;
	}
	button {
		height: 24px;
		padding: 0 8px;
		border-radius: calc(var(--radius) - 2px);
		font-size: var(--fs-xs);
		color: var(--text-dim);
		white-space: nowrap;
	}
	button.on {
		background: var(--bg);
		color: var(--text);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.08);
	}
</style>
