<script lang="ts">
	// A new task typed in place, inside a project's section (29 Nov 2026, Lou Canava: "a + next to the
	// section's name adds a line there, the cursor in the task's name, as before; then the shortcuts,
	// l for labels…, rather than a window"). Enter adds it and selects its row (l, m, r, Enter… work
	// at once); Ctrl/⌘+Enter adds it and keeps the line for the next one; Escape closes.
	import { createTask, ensureHiddenLabel } from '../actions/tasks';
	import { VALIDATED_LABEL } from '../utils/context';
	import { toastStore } from '../stores/toast.svelte';

	let {
		projectId,
		sectionId = null,
		onCreated,
		onClose
	}: { projectId: number; sectionId?: number | null; onCreated: (id: number) => void; onClose: () => void } = $props();

	let title = $state('');
	let busy = $state(false);
	let input: HTMLInputElement | undefined = $state();
	$effect(() => input?.focus());

	async function add(keepOpen: boolean) {
		const t = title.trim();
		if (!t || busy) return;
		busy = true;
		try {
			const id = await createTask({
				title: t,
				project_id: projectId,
				section_id: sectionId,
				local_order: Date.now(),
				label_ids: [await ensureHiddenLabel(VALIDATED_LABEL, '4caf50')]
			});
			title = '';
			if (keepOpen) input?.focus();
			else {
				onClose();
				onCreated(id);
			}
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'Could not add the task');
		} finally {
			busy = false;
		}
	}
</script>

<div class="inline-add">
	<span class="circle" aria-hidden="true"></span>
	<input
		bind:this={input}
		bind:value={title}
		aria-label="New task"
		placeholder="Task name"
		onkeydown={(e) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				add(e.ctrlKey || e.metaKey);
			} else if (e.key === 'Escape') {
				e.preventDefault();
				onClose();
			}
		}}
		onblur={() => !title.trim() && !busy && onClose()}
	/>
</div>

<style>
	.inline-add {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 40px;
		padding: 0 8px 0 4px;
		border-bottom: 1px solid var(--border);
	}
	.circle {
		flex: none;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		border: 1.5px dashed var(--border-strong, var(--text-faint));
		margin-left: 2px;
	}
	input {
		flex: 1;
		min-width: 0;
		border: none;
		background: transparent;
		font: inherit;
		color: var(--text);
		padding: 8px 0;
		outline: none;
	}
</style>
