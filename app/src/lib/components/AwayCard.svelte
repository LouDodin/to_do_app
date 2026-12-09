<script lang="ts">
	// I'm away (9 Dec 2026, Lou: "a place in Orga to launch the away shift and set its parameters"). The Mac
	// works on its own while Lou is away from it (night/bin/away.py, night/AWAY_SHIFT.md). Contract agreed
	// with the away-shift and budget threads:
	//  - an open task titled "Away HH:MM-HH:MM", in the hidden project "Mac requests" (utils/bin.ts), starts it; its description holds "max: 30%" (of the 5-hour
	//    limit) and "max-week: 10%" (of the week), both from the level at launch; no line = the Mac's default;
	//  - the Mac answers within 5 minutes in the description ("Mac: away shift planned …", or "Mac: I could
	//    not read this …" and leaves the task open), and marks it done;
	//  - the tasks to work on carry ctx:away (removed once handled); "Away off" stops a shift early.
	import { liveState } from '../db/live.svelte';
	import { db } from '../db/schema';
	import { isAway, isTaskPending } from '../utils/context';
	import { isBinProject, isSystemProject, MAC_REQUESTS_PROJECT } from '../utils/bin';
	import { isPaper } from '../actions/bibliography';
	import { setTaskAway, completeTask } from '../actions/tasks';
	import { macRequest } from '../actions/night';
	import { toastStore } from '../stores/toast.svelte';
	import { matchText } from '../utils/selfFilter';
	import type { VikunjaTask, VikunjaProject } from '../types';

	let { open = false }: { open?: boolean } = $props();

	const all = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const projects = liveState(() => db.projects.toArray(), [] as VikunjaProject[]);
	const byId = $derived(new Map(projects.value.map((p) => [p.id, p])));
	const usable = (t: VikunjaTask) => {
		const p = byId.get(t.project_id);
		return !t.done && !(p && (isBinProject(p) || isSystemProject(p))) && !isPaper(t);
	};
	const isRequest = (t: VikunjaTask) => byId.get(t.project_id)?.title === MAC_REQUESTS_PROJECT && /^away\b/i.test(t.title.trim());
	const marked = $derived(all.value.filter((t) => isAway(t) && usable(t)));
	// The last request and what the Mac answered.
	const last = $derived(all.value.filter(isRequest).sort((a, b) => b.id - a.id)[0]);
	const plain = (html = '') => html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
	const answer = $derived(last ? plain(last.description).split('\n').map((l) => l.trim()).filter((l) => /^mac:/i.test(l)).pop() ?? '' : '');
	const recent = $derived(!!last && Date.now() - Date.parse(last.created ?? '') < 24 * 3600e3);

	const pad = (n: number) => String(n).padStart(2, '0');
	const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
	const soon = new Date(Math.ceil(Date.now() / 900_000) * 900_000);
	let from = $state(hhmm(soon));
	let to = $state(hhmm(new Date(soon.getTime() + 3 * 3600_000)));
	function lasting(h: number) {
		const s = new Date(Math.ceil(Date.now() / 300_000) * 300_000);
		from = hhmm(s);
		to = hhmm(new Date(s.getTime() + h * 3600_000));
	}
	// The night shift has the Mac from 23:45 to 05:15: the Mac cuts an away window there.
	const mins = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
	const nightCut = $derived.by(() => {
		if (!from || !to) return false;
		const a = mins(from), b = mins(to) <= mins(from) ? mins(to) + 1440 : mins(to);
		const hits = (x: number, y: number) => a < y && b > x;
		return hits(23 * 60 + 45, 29 * 60 + 15) || hits(-15, 5 * 60 + 15);
	});
	let max = $state<number | ''>('');
	let maxWeek = $state<number | ''>('');
	let busy = $state(false);

	async function launch(e: Event) {
		e.preventDefault();
		if (!from || !to) return;
		busy = true;
		try {
			const lines = [max !== '' ? `max: ${max}%` : '', maxWeek !== '' ? `max-week: ${maxWeek}%` : '', marked.length ? `tasks: ${marked.map((t) => t.id).join(',')}` : ''].filter(Boolean);
			const desc = [...lines.map((l) => `<p>${l}</p>`), `<p>Sent from Orga on ${new Date().toLocaleString('en-GB')}${marked.length ? `, with ${marked.length} task${marked.length > 1 ? 's' : ''} marked for it` : ''}.</p>`].join('');
			await macRequest(`Away ${from}-${to}`, desc);
			toastStore.success(`Sent: the Mac works on its own from ${from} to ${to} (it confirms here within 5 minutes)`);
		} finally {
			busy = false;
		}
	}
	async function stop() {
		await macRequest('Away off', `<p>Sent from Orga on ${new Date().toLocaleString('en-GB')}.</p>`);
		toastStore.success('Sent: the Mac stops its away shift within 5 minutes');
	}

	// Automatic away shifts (the Mac starts one by itself when it has credit to spare, budget.py): paused while
	// an open "Auto away off" request is in Mac requests.
	const autoOff = $derived(all.value.find((t) => !t.done && byId.get(t.project_id)?.title === MAC_REQUESTS_PROJECT && /^auto away off\b/i.test(t.title.trim())));
	async function toggleAuto() {
		if (autoOff) {
			await completeTask(autoOff.id);
			toastStore.success('Automatic away shifts back on');
		} else {
			await macRequest('Auto away off', `<p>Sent from Orga on ${new Date().toLocaleString('en-GB')}.</p>`);
			toastStore.success('Automatic away shifts paused');
		}
	}

	let q = $state('');
	const found = $derived(q.trim().length < 2 ? [] : all.value.filter((t) => usable(t) && !isAway(t) && !isTaskPending(t) && !isRequest(t) && matchText(t, q, byId.get(t.project_id)?.title ?? '')).slice(0, 8));
</script>

<details class="card away" {open}>
	<summary><h2>I'm away from the Mac</h2>{#if recent && answer}<span class="state">{answer.replace(/^mac:\s*/i, '')}</span>{:else if recent && last && !last.done}<span class="state">waiting for the Mac…</span>{/if}</summary>
	<p class="lead">The Mac then works on its own, like at night: first the tasks below, then your tasks for tonight and its backlog. Its report comes on Home.</p>
	<form onsubmit={launch}>
		<div class="row">
			<label>from <input type="time" bind:value={from} /></label>
			<label>to <input type="time" bind:value={to} /></label>
			{#each [1, 2, 3, 4] as h (h)}<button type="button" class="chip" onclick={() => lasting(h)}>{h} h</button>{/each}
		</div>
		{#if nightCut}<p class="warn">The night shift has the Mac from 23:45 to 05:15: the away shift stops at 23:45 (or starts at 05:15).</p>{/if}
		<div class="row">
			<label title="Of the 5-hour limit, counted from now. Empty: the Mac's default.">at most <input type="number" min="1" max="100" bind:value={max} placeholder="–" />% of the 5-hour limit</label>
			<label title="Of the weekly limit, counted from now. Empty: the Mac's default.">and <input type="number" min="1" max="100" bind:value={maxWeek} placeholder="–" />% of the week</label>
		</div>
		<h3>Tasks to work on {#if marked.length}<span class="n">{marked.length}</span>{/if}</h3>
		{#if marked.length}
			<ul class="plain">
				{#each marked as t (t.id)}
					<li><a href="/task/{t.id}">{t.title}</a> <span class="meta">· {byId.get(t.project_id)?.title ?? ''}</span> <button type="button" class="btn small" onclick={() => setTaskAway(t.id, false)}>Remove</button></li>
				{/each}
			</ul>
		{/if}
		<input class="find" type="search" bind:value={q} placeholder="Find a task for the away shift…" aria-label="Find a task for the away shift" />
		{#if found.length}
			<ul class="plain">
				{#each found as t (t.id)}
					<li><span>{t.title} <span class="meta">· {byId.get(t.project_id)?.title ?? ''}</span></span> <button type="button" class="btn btn-outline small" onclick={() => { void setTaskAway(t.id, true); q = ''; }}>Add</button></li>
				{/each}
			</ul>
		{/if}
		<label class="auto"><input type="checkbox" checked={!autoOff} onchange={toggleAuto} /> Automatic away shifts: the Mac starts one by itself when it has credit to spare</label>
		<div class="row end">
			<button type="button" class="btn" onclick={stop}>Stop the away shift</button>
			<button class="btn btn-primary" disabled={busy}>Tell the Mac</button>
		</div>
	</form>
</details>

<style>
	.away { border: 1px solid var(--border); border-radius: var(--radius, 8px); padding: 12px 14px; margin: 12px 0 14px; }
	summary { display: flex; align-items: baseline; gap: 10px; cursor: pointer; list-style: none; }
	summary::-webkit-details-marker { display: none; }
	summary h2 { margin: 0; font-size: 1.02rem; }
	.state { color: var(--text-dim); font-size: var(--fs-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
	.auto { display: flex; gap: 8px; align-items: center; font-size: var(--fs-sm); color: var(--text-dim); margin-top: 10px; }
	.warn { color: #e07000; font-size: var(--fs-sm); margin: 2px 0; }
	.lead { color: var(--text-dim); font-size: var(--fs-sm); margin: 8px 0; }
	.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 6px 0; font-size: var(--fs-sm); }
	.row.end { justify-content: flex-end; margin-top: 10px; }
	input[type='number'] { width: 4em; }
	.chip { padding: 2px 10px; border-radius: 999px; border: 1px solid var(--border); font-size: var(--fs-sm); }
	h3 { font-size: var(--fs-sm); margin: 10px 0 4px; color: var(--text-dim); }
	.n { color: var(--text-faint); }
	.plain { list-style: none; padding: 0; margin: 0; }
	.plain li { padding: 3px 0; font-size: var(--fs-sm); }
	.meta { color: var(--text-faint); }
	.find { width: 100%; margin-top: 6px; }
</style>
