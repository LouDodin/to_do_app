<script lang="ts">
	// The Library's lists (5 Dec 2026): types, themes, statuses. Add a value; × takes one off, and
	// every item that had it goes back to empty (asked first, with how many items).
	import Modal from './Modal.svelte';
	import { libraryLists, KINDS, addListValue, removeListValue, moveListValue, type ListKind } from '../stores/libraryLists.svelte';
	import { clearLibraryValue, isLibrary } from '../actions/library';
	import { askConfirm } from '../stores/confirm.svelte';
	import { toastStore } from '../stores/toast.svelte';
	import { db } from '../db/schema';
	import { parseTaskDescription } from '../utils/taskMeta';

	let { onClose }: { onClose: () => void } = $props();
	let drafts = $state<Record<ListKind, string>>({ types: '', themes: '', statuses: '' });

	async function add(kind: ListKind, e: SubmitEvent) {
		e.preventDefault();
		if (await addListValue(kind, drafts[kind])) drafts[kind] = '';
	}
	async function remove(kind: ListKind, one: string, value: string) {
		const n = (await db.tasks.toArray()).filter((t) => {
			if (!isLibrary(t)) return false;
			const m = parseTaskDescription(t.description).meta.library ?? {};
			return kind === 'types' ? m.type === value : kind === 'statuses' ? m.status === value : (m.themes ?? []).includes(value);
		}).length;
		if (n && !(await askConfirm({ title: `Remove the ${one}`, text: `Remove "${value}"? ${n} item${n > 1 ? 's' : ''} with it will have no ${one}.`, ok: 'Remove', danger: true }))) return;
		await removeListValue(kind, value);
		const done = await clearLibraryValue(kind, value);
		toastStore.success(done ? `"${value}" removed, from ${done} item${done > 1 ? 's' : ''} too` : `"${value}" removed`);
	}
</script>

<Modal title="The Library's lists" wide {onClose}>
	<div class="cols">
		{#each KINDS as { kind, name, one } (kind)}
			<section aria-label={name}>
				<h3 class="section-title">{name}</h3>
				<ul>
					{#each libraryLists.lists[kind] as v, i (v)}
						<li>
							<span class="v">{v}</span>
							<button class="mini" aria-label="Move {v} up" title="Up" disabled={i === 0} onclick={() => moveListValue(kind, v, -1)}>↑</button>
							<button class="mini" aria-label="Remove {v}" title="Remove" onclick={() => remove(kind, one, v)}>×</button>
						</li>
					{/each}
					{#if !libraryLists.lists[kind].length}<li class="none">None yet</li>{/if}
				</ul>
				<form onsubmit={(e) => add(kind, e)}>
					<input type="text" bind:value={drafts[kind]} placeholder="Add a {one}…" aria-label="Add a {one}" />
				</form>
			</section>
		{/each}
	</div>
</Modal>

<style>
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 18px;
	}
	ul {
		list-style: none;
		margin: 0 0 8px;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 3px 0;
		border-bottom: 1px solid var(--border);
	}
	.v {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		font-size: var(--fs-sm);
	}
	.mini {
		width: 24px;
		height: 24px;
		border-radius: var(--radius);
		color: var(--text-dim);
		flex-shrink: 0;
	}
	.mini:hover:not(:disabled) {
		background: var(--bg-elevated);
		color: var(--text);
	}
	.mini:disabled {
		opacity: 0.3;
	}
	.none {
		color: var(--text-faint);
		font-size: var(--fs-sm);
	}
	input {
		width: 100%;
		box-sizing: border-box;
	}
</style>
