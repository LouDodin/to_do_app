<script lang="ts">
	// Plan my day / Plan tomorrow (9 Dec 2026, Lou: "automate the planification of tasks"). Proposes a list
	// for the day that fits the time you have (utils/autoPlan.ts): what is overdue or due that day always,
	// then what the night planned, red, ongoing, the week's list, next actions. Untick what you do not want;
	// Plan puts the rest on the day's list (the "today" label; for tomorrow, from tomorrow 09:00).
	import Modal from './Modal.svelte';
	import { liveState } from '../db/live.svelte';
	import { db } from '../db/schema';
	import { plannable } from '../utils/reviews';
	import { planFor, fmtMinutes, type PlanItem } from '../utils/autoPlan';
	import { planToday, planTomorrow } from '../actions/plan';
	import { morningDays } from '../stores/morning.svelte';
	import { areaFilter } from '../stores/areaFilter.svelte';
	import { inView } from '../utils/context';
	import { toastStore } from '../stores/toast.svelte';
	import { recorded, undo } from '../stores/history.svelte';
	import type { VikunjaProject, VikunjaTask } from '../types';

	let { when = 'today', onClose }: { when?: 'today' | 'tomorrow'; onClose: () => void } = $props();

	const KEY = 'orga_plan_budget';
	let hours = $state(Number(typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : '') || 5);
	$effect(() => {
		try {
			localStorage.setItem(KEY, String(hours));
		} catch {
			/* kept for this visit */
		}
	});

	const tasks = liveState(() => db.tasks.filter((t) => !t.done).toArray(), [] as VikunjaTask[]);
	const projects = liveState(() => db.projects.toArray(), [] as VikunjaProject[]);
	const days = morningDays();
	const day = $derived(when === 'today' ? new Date() : new Date(Date.now() + 86_400_000));
	const byId = $derived(new Map(projects.value.map((p) => [p.id, p])));
	const pool = $derived(plannable(tasks.value, projects.value).filter((t) => areaFilter.area === 'all' || inView(t, byId, areaFilter.area)));
	const items = $derived<PlanItem[]>(planFor(pool, day, hours * 60, when === 'today' ? (days.value[0]?.data?.night?.planned ?? []) : []));
	let off = $state<Set<number>>(new Set());
	let on = $state<Set<number>>(new Set());
	const picked = (it: PlanItem) => (it.fits ? !off.has(it.t.id) : on.has(it.t.id));
	function toggle(it: PlanItem) {
		const s = new Set(it.fits ? off : on);
		if (s.has(it.t.id)) s.delete(it.t.id);
		else s.add(it.t.id);
		if (it.fits) off = s;
		else on = s;
	}
	const chosen = $derived(items.filter(picked));
	const total = $derived(chosen.reduce((s, i) => s + i.minutes, 0));
	const isToday = (t: VikunjaTask) => (t.labels ?? []).some((l) => l.title.trim().toLowerCase() === 'today');
	let busy = $state(false);

	async function apply() {
		busy = true;
		const ids = chosen.filter((i) => when === 'tomorrow' || !isToday(i.t)).map((i) => i.t.id);
		try {
			await recorded(when === 'today' ? 'Plan my day' : 'Plan tomorrow', ids, async () => {
				for (const id of ids) await (when === 'today' ? planToday(id) : planTomorrow(id));
			});
			toastStore.success(`${chosen.length} task${chosen.length > 1 ? 's' : ''} planned (${fmtMinutes(total)})`, { label: 'Undo', onClick: () => void undo() });
			onClose();
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'Could not plan');
		} finally {
			busy = false;
		}
	}
	const projectName = (t: VikunjaTask) => byId.get(t.project_id)?.title ?? '';
</script>

<Modal title={when === 'today' ? 'Plan my day' : 'Plan tomorrow'} wide {onClose}>
	<div class="ap">
		<div class="budget">
			<span>Time for tasks {when === 'today' ? 'today' : 'tomorrow'}</span>
			{#each [2, 3, 4, 5, 6, 8] as h (h)}
				<button class="chip" class:active={hours === h} aria-pressed={hours === h} onclick={() => ((hours = h), (off = new Set()), (on = new Set()))}>{h} h</button>
			{/each}
		</div>
		{#if !items.length}
			<p class="meta">Nothing is due, red, ongoing, on the week's list or a next action. Use Tomorrow or the Weekly review to choose.</p>
		{:else}
			<ul class="list">
				{#each items as it (it.t.id)}
					<li class:out={!it.fits}>
						<label>
							<input type="checkbox" checked={picked(it)} disabled={it.must} onchange={() => toggle(it)} />
							<span class="title">{it.t.title}</span>
							<span class="min">{fmtMinutes(it.minutes)}</span>
						</label>
						<div class="why">{it.why.join(' · ')}{projectName(it.t) ? ` · ${projectName(it.t)}` : ''}{!it.fits ? ' · does not fit' : ''}</div>
					</li>
				{/each}
			</ul>
		{/if}
		<div class="foot">
			<span class:over={total > hours * 60}>{chosen.length} task{chosen.length === 1 ? '' : 's'} · {fmtMinutes(total)} of {hours} h</span>
			<button class="btn" onclick={onClose}>Cancel</button>
			<button class="btn btn-primary" disabled={busy || !chosen.length} onclick={apply}>Plan</button>
		</div>
		<p class="meta">Durations come from the labels &lt;15, &lt;30, &lt;60, &gt;60 (30 min when there is none). Overdue and due {when === 'today' ? 'today' : 'tomorrow'} always stay.</p>
	</div>
</Modal>

<style>
	.ap { display: flex; flex-direction: column; gap: 10px; width: 100%; }
	.budget { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: var(--fs-sm); color: var(--text-dim); }
	.chip { padding: 2px 10px; border-radius: 999px; border: 1px solid var(--border); font-size: var(--fs-sm); }
	.chip.active { background: var(--text); color: var(--bg, #fff); border-color: var(--text); }
	.list { list-style: none; padding: 0; margin: 0; max-height: 55vh; overflow: auto; }
	.list li { padding: 6px 0; border-bottom: 1px solid var(--border); }
	.list li.out { opacity: 0.6; }
	label { display: flex; align-items: baseline; gap: 8px; cursor: pointer; }
	.title { flex: 1; min-width: 0; overflow-wrap: anywhere; }
	.min { color: var(--text-faint); font-size: var(--fs-sm); white-space: nowrap; }
	.why { margin-left: 24px; color: var(--text-faint); font-size: var(--fs-xs, 0.75rem); }
	.foot { display: flex; align-items: center; gap: 8px; justify-content: flex-end; }
	.foot span { margin-right: auto; font-size: var(--fs-sm); color: var(--text-dim); }
	.foot .over { color: #e07000; }
	.meta { color: var(--text-faint); font-size: var(--fs-xs, 0.75rem); margin: 0; }
</style>
