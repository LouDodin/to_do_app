<script lang="ts">
	// What was done in Lou's Claude conversations of a day (Morning data, claude.work; 10 Dec 2026, Lou: it
	// counts in the day's done list). Home shows it all; Completed only what was done.
	import type { ClaudeWork } from '../utils/morningData';

	let { work, doneOnly = false, known }: { work: ClaudeWork[]; doneOnly?: boolean; known?: Map<number, unknown> } = $props();
</script>

<ul class="work">
	{#each work as w, i (i)}
		{#if !doneOnly || w.done.length}
			<li>
				<div class="head"><b>{w.title}</b>{#if w.area && w.area !== 'Other'}<span class="area">{w.area}</span>{/if}</div>
				{#if !doneOnly && w.summary}<p>{w.summary}</p>{/if}
				{#if w.done.length}<ul class="done">{#each w.done as t, j (j)}<li>{t}</li>{/each}</ul>{/if}
				{#if !doneOnly && w.decided.length}<h4>Decided</h4><ul>{#each w.decided as t, j (j)}<li>{t}</li>{/each}</ul>{/if}
				{#if !doneOnly && w.todo.length}<h4>Left to do</h4><ul>{#each w.todo as t, j (j)}<li>{#if t.task_id && known?.has(t.task_id)}<a href="/task/{t.task_id}">{t.text}</a>{:else}{t.text}{/if}</li>{/each}</ul>{/if}
			</li>
		{/if}
	{/each}
</ul>

<style>
	ul { margin: 0; padding-left: 1.2em; }
	.work { list-style: none; padding: 0; }
	.work > li { padding: 6px 0; overflow-wrap: anywhere; }
	.work > li + li { border-top: 1px solid var(--border); }
	.head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
	.area { color: var(--text-faint); font-size: var(--fs-xs); }
	p { margin: 2px 0 4px; color: var(--text-dim); font-size: var(--fs-sm); }
	h4 { margin: 4px 0 0; font-size: var(--fs-xs); font-weight: 600; color: var(--text-dim); }
	.work ul { font-size: var(--fs-sm); }
	.done { list-style: '✓  '; }
</style>
