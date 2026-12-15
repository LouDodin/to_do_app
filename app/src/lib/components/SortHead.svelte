<script lang="ts">
	// A column heading that sorts the table (utils/columnSort.ts).
	import type { ColumnSort } from '../utils/columnSort';
	let { label, key, sort, onSort }: { label: string; key: string; sort: ColumnSort; onSort: (key: string) => void } = $props();
	const on = $derived(sort?.key === key);
</script>

<span role="columnheader" aria-sort={on ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
	<button class="sorth" class:on onclick={() => onSort(key)} title="Sort by {label.toLowerCase()} (again to reverse)">{label}<span class="arrow">{on ? (sort?.dir === 'asc' ? '↑' : '↓') : '↕'}</span></button>
</span>

<style>
	.sorth { display: inline-flex; align-items: center; gap: 3px; padding: 0; border: none; background: none; font: inherit; color: inherit; cursor: pointer; white-space: nowrap; }
	.sorth:hover, .sorth.on { color: var(--text); }
	.arrow { font-size: 0.9em; opacity: 0.35; }
	.sorth:hover .arrow { opacity: 0.7; }
	.on .arrow { opacity: 1; }
</style>
