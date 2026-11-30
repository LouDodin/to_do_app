<script lang="ts">
	// Plan a task in one tap (30 Nov 2026): opened by swiping a task to the left on the phone.
	// Today, Tomorrow, This week, or a day (actions/plan.ts). Ctrl/⌘+Z (or the toast) undoes.
	import Modal from './Modal.svelte';
	import Icon from './Icon.svelte';
	import { planToday, planTomorrow, planWeek, planDay } from '../actions/plan';
	import { toastStore } from '../stores/toast.svelte';
	import { undo, recorded } from '../stores/history.svelte';
	import type { VikunjaTask } from '../types';

	let { task, onClose }: { task: VikunjaTask; onClose: () => void } = $props();
	let day = $state('');

	async function run(what: string, f: () => Promise<void>) {
		onClose();
		try {
			await recorded(`Plan: ${what}`, [task.id], f);
			toastStore.success(`Planned: ${what}`, { label: 'Undo', onClick: () => void undo() });
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'Could not plan it');
		}
	}
	const dayName = (v: string) => new Date(`${v}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
</script>

<Modal title="Plan “{task.title}”" {onClose}>
	<div class="plan">
		<button class="opt" onclick={() => run('today', () => planToday(task.id))}><Icon name="calendar" size={18} /><span>Today</span></button>
		<button class="opt" onclick={() => run('tomorrow', () => planTomorrow(task.id))}><Icon name="moon" size={18} /><span>Tomorrow</span></button>
		<button class="opt" onclick={() => run('this week', () => planWeek(task.id))}><Icon name="upcoming" size={18} /><span>This week</span></button>
		<label class="opt day">
			<Icon name="planner" size={18} /><span>A day</span>
			<input type="date" aria-label="Plan for a day" bind:value={day} onchange={() => day && run(dayName(day), () => planDay(task.id, new Date(`${day}T12:00:00`)))} />
		</label>
	</div>
</Modal>

<style>
	.plan {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
		padding: 4px 0 8px;
	}
	.opt {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 52px;
		padding: 0 14px;
		border: 1px solid var(--border);
		border-radius: 12px;
		background: var(--bg);
		font-size: 16px;
		color: var(--text);
		text-align: left;
	}
	.opt:active {
		background: var(--bg-hover);
	}
	.day {
		position: relative;
		cursor: pointer;
	}
	.day input {
		position: absolute;
		inset: 0;
		opacity: 0;
		width: 100%;
		height: 100%;
	}
</style>
