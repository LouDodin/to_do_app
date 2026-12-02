<script lang="ts">
	// Waiting for (30 Nov 2026, Lou): who or what the task waits for, and a day to follow it up
	// (optional). That day it gets the "to-chase" label: Today on the home page. Opened by w (a task
	// selected, or on its page), the Waiting for switch, or the phone's task menu.
	import Modal from './Modal.svelte';
	import { db } from '../db/schema';
	import { setWaiting, isWaiting } from '../actions/waiting';
	import { taskMeta } from '../utils/taskMeta';
	import { toastStore } from '../stores/toast.svelte';
	import { onMount } from 'svelte';

	let { ids, onClose }: { ids: number[]; onClose: () => void } = $props();
	let what = $state('');
	let on = $state('');
	let already = $state(false);
	let title = $state('');
	let whatEl: HTMLInputElement | undefined = $state();
	onMount(async () => {
		const t = await db.tasks.get(ids[0]);
		if (t) {
			title = ids.length > 1 ? `${ids.length} tasks` : t.title;
			already = isWaiting(t);
			const w = taskMeta(t).waiting;
			what = w?.what ?? '';
			on = w?.on ?? '';
		}
		whatEl?.focus();
	});
	const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	const inDays = (n: number) => {
		const d = new Date();
		d.setDate(d.getDate() + n);
		return ymd(d);
	};
	async function save() {
		for (const id of ids) await setWaiting(id, { what, on: on || null });
		toastStore.success(on ? `Waiting for: follow up ${new Date(`${on}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'Waiting for');
		onClose();
	}
	async function stop() {
		for (const id of ids) await setWaiting(id, null);
		toastStore.success('No longer waiting');
		onClose();
	}
</script>

<Modal title="Waiting for{title ? ` · ${title}` : ''}" {onClose}>
	<form
		class="wait"
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		<label>
			<span>Who or what</span>
			<input bind:this={whatEl} type="text" bind:value={what} placeholder="Bob, the signed quote" maxlength="200" />
		</label>
		<div class="on">
			<span>Follow up on</span>
			<div class="quick">
				<button type="button" class="opt" class:on={on === inDays(2)} onclick={() => (on = inDays(2))}>In 2 days</button>
				<button type="button" class="opt" class:on={on === inDays(7)} onclick={() => (on = inDays(7))}>In a week</button>
				<button type="button" class="opt" class:on={on === inDays(14)} onclick={() => (on = inDays(14))}>In 2 weeks</button>
				<input type="date" bind:value={on} aria-label="Follow-up day" />
				{#if on}<button type="button" class="link" onclick={() => (on = '')}>No date</button>{/if}
			</div>
		</div>
		<div class="actions">
			{#if already}<button type="button" class="btn" onclick={stop}>No longer waiting</button>{/if}
			<span class="grow"></span>
			<button type="button" class="btn" onclick={onClose}>Cancel</button>
			<button type="submit" class="btn btn-primary">Save</button>
		</div>
	</form>
</Modal>

<style>
	.wait {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	label,
	.on {
		display: flex;
		flex-direction: column;
		gap: 6px;
		font-size: var(--fs-sm);
		color: var(--text-dim);
	}
	input[type='text'],
	input[type='date'] {
		font: inherit;
		font-size: var(--fs-md, 15px);
		color: var(--text);
		padding: 7px 10px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
	}
	.quick {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		align-items: center;
	}
	.quick input[type='date'] {
		flex: 1 1 150px;
	}
	.opt {
		font-size: var(--fs-sm);
		padding: 4px 10px;
		border-radius: 999px;
		border: 1px solid var(--border);
		color: var(--text-dim);
	}
	.opt.on {
		background: var(--text);
		border-color: var(--text);
		color: var(--bg);
	}
	.link {
		color: var(--text-dim);
		text-decoration: underline;
		font-size: var(--fs-sm);
	}
	.actions {
		display: flex;
		gap: 8px;
		align-items: center;
		flex-wrap: wrap;
	}
	.grow {
		flex: 1;
	}
</style>
