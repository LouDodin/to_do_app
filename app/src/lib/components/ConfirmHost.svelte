<script lang="ts">
	// Shows askConfirm()'s question (stores/confirm.svelte.ts).
	import Modal from './Modal.svelte';
	import { confirmStore } from '../stores/confirm.svelte';
	const c = $derived(confirmStore.current);
	function focusOk(node: HTMLElement) {
		const t = setTimeout(() => node.focus(), 0);
		return { destroy: () => clearTimeout(t) };
	}
</script>

{#if c}
	<Modal title={c.title ?? 'Are you sure?'} onClose={() => confirmStore.answer(false)}>
		<p class="text">{c.text}</p>
		<div class="actions">
			<button class="btn" onclick={() => confirmStore.answer(false)}>Cancel</button>
			<button class="btn btn-primary" class:danger={c.danger} use:focusOk onclick={() => confirmStore.answer(true)}>{c.ok ?? 'OK'}</button>
		</div>
	</Modal>
{/if}

<style>
	.text {
		white-space: pre-line;
		margin: 0 0 18px;
		line-height: 1.45;
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		flex-wrap: wrap;
		gap: 8px;
	}
	.danger {
		background: var(--danger);
		border-color: var(--danger);
	}
</style>
