<script lang="ts">
	import { pageSearch } from '$lib/stores/pageSearch.svelte';
	import { matchText } from '$lib/utils/selfFilter';
	// The Planner (29 Nov 2026, Lou Canava's idea, Lou's go-ahead): a day or a week as a time grid.
	// Drag a task onto a time (computer; on the phone: tap it, then tap the time): it is planned
	// there, from its start date to its end date (one hour at first). Drag a block to move it, its
	// lower edge to make it longer or shorter; × takes it off the grid (its start date stays). A task
	// planned for today gets the "today" label, later this week "week".
	// Meetings come from the account's calendar links (Settings › Pages and features), read by the PC
	// every 15 minutes, shown greyed, read only. "Meetings in the planner" can be switched off there.
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import UpcomingList from '$lib/components/UpcomingList.svelte';
	import { liveState } from '$lib/db/live.svelte';
	import { db } from '$lib/db/schema';
	import { updateTask, addTaskLabel } from '$lib/actions/tasks';
	import { ensureLabel } from '$lib/actions/labels';
	import { hasDate } from '$lib/utils/dates';
	import { isOngoing, inView } from '$lib/utils/context';
	import { areaFilter } from '$lib/stores/areaFilter.svelte';
	import { getToken } from '$lib/api/config';
	import { viewport } from '$lib/stores/viewport.svelte';
	import { shown } from '$lib/stores/features.svelte';
	import { toastStore } from '$lib/stores/toast.svelte';
	import type { VikunjaTask } from '$lib/types';

	const HOUR = 48; // px per hour
	const SNAP = 15; // minutes
	const FIRST = 6; // the grid shows 6:00 to 23:00
	const LAST = 23;

	type Meeting = { start: string; end: string; title: string; allDay: boolean };

	// Day and Week: the hour grid; List: every day ahead, the ex-Upcoming page (30 Nov 2026).
	type Mode = 'day' | 'week' | 'list';
	let mode = $state<Mode>('week');
	let anchor = $state(startOfDay(new Date()));
	let meetings = $state<Meeting[]>([]);
	let meetingsInfo = $state<{ updated?: string; failed?: number[] }>({});
	let placing = $state<number | null>(null); // phone: the task waiting for a tap on a time
	let now = $state(new Date());

	onMount(() => {
		try {
			const m = localStorage.getItem('planner_mode');
			mode = m === 'day' || m === 'week' || m === 'list' ? m : viewport.phone ? 'day' : 'week';
		} catch {
			mode = viewport.phone ? 'day' : 'week';
		}
		void loadMeetings();
		const t = setInterval(() => (now = new Date()), 60_000);
		const m = setInterval(() => void loadMeetings(), 5 * 60_000);
		// Start the view at 8:00.
		requestAnimationFrame(() => gridEl?.scrollTo({ top: (8 - FIRST) * HOUR - 12 }));
		return () => {
			clearInterval(t);
			clearInterval(m);
		};
	});
	// ?view=list (g c, old Upcoming links) opens a view, then the address is tidied.
	$effect(() => {
		const v = page.url.searchParams.get('view');
		if (v === 'day' || v === 'week' || v === 'list') {
			untrack(() => setMode(v));
			void goto('/planner', { replaceState: true, keepFocus: true, noScroll: true });
		}
	});
	function setMode(m: Mode) {
		const wasList = mode === 'list';
		mode = m;
		if (wasList && m !== 'list') requestAnimationFrame(() => gridEl?.scrollTo({ top: (8 - FIRST) * HOUR - 12 }));
		try {
			localStorage.setItem('planner_mode', m);
		} catch {
			/* kept for this visit */
		}
	}

	async function loadMeetings() {
		if (!shown('meetings')) return (meetings = []);
		try {
			const r = await fetch('/calendar-events', { cache: 'no-store', headers: { Authorization: `Bearer ${getToken() ?? ''}` } });
			if (!r.ok) return;
			const j = await r.json();
			meetings = Array.isArray(j.events) ? j.events : [];
			meetingsInfo = { updated: j.updated, failed: j.failed };
		} catch {
			/* offline: none shown */
		}
	}

	function startOfDay(d: Date) {
		const x = new Date(d);
		x.setHours(0, 0, 0, 0);
		return x;
	}
	function addDays(d: Date, n: number) {
		const x = new Date(d);
		x.setDate(x.getDate() + n);
		return x;
	}
	const days = $derived.by(() => {
		if (mode === 'day') return [anchor];
		const monday = addDays(anchor, -((anchor.getDay() + 6) % 7));
		return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
	});
	const rangeStart = $derived(days[0]);
	const rangeEnd = $derived(addDays(days[days.length - 1], 1));
	const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
	const title = $derived(
		mode === 'day'
			? anchor.toLocaleDateString('en-GB', viewport.phone ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'long', day: 'numeric', month: 'long' })
			: `${days[0].toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
	);

	const tasks = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const projects = liveState(() => db.projects.toArray(), []);
	const projById = $derived(new Map(projects.value.map((p) => [p.id, p])));
	const isPlanned = (t: VikunjaTask) => hasDate(t.start_date) && hasDate(t.end_date) && Date.parse(t.end_date!) > Date.parse(t.start_date!);
	const planned = $derived(
		tasks.value.filter((t) => isPlanned(t) && Date.parse(t.end_date!) > rangeStart.getTime() && Date.parse(t.start_date!) < rangeEnd.getTime())
	);
	const has = (t: VikunjaTask, l: string) => (t.labels ?? []).some((x) => x.title.trim().toLowerCase() === l);
	// To plan: the open tasks on today's or the week's list, and the ongoing ones, not yet on the grid.
	const toPlan = $derived.by(() => {
		// The same tasks as the home page: the All / Pro / Perso choice applies (30 Nov 2026 review).
		const open = tasks.value.filter((t) => !t.done && !isPlanned(t) && inView(t, projById, areaFilter.area) && matchText(t, pageSearch.q, projById.get(t.project_id)?.title ?? ''));
		return [
			['Today', open.filter((t) => has(t, 'today'))],
			['This week', open.filter((t) => has(t, 'week') && !has(t, 'today'))],
			['Ongoing', shown('ongoing') ? open.filter((t) => isOngoing(t) && !has(t, 'today') && !has(t, 'week')) : []]
		].filter(([, l]) => (l as VikunjaTask[]).length) as [string, VikunjaTask[]][];
	});

	type Block = { key: string; top: number; height: number; col: number; cols: number; task?: VikunjaTask; meeting?: Meeting; start: Date; end: Date };
	function layout(day: Date): Block[] {
		const d0 = day.getTime();
		const d1 = addDays(day, 1).getTime();
		const items: Block[] = [];
		const push = (key: string, s: number, e: number, extra: Partial<Block>) => {
			const a = Math.max(s, d0), b = Math.min(e, d1);
			if (b <= a) return;
			const top = ((a - d0) / 3_600_000 - FIRST) * HOUR;
			items.push({ key, top, height: Math.max(((b - a) / 3_600_000) * HOUR, 18), col: 0, cols: 1, start: new Date(s), end: new Date(e), ...extra });
		};
		for (const m of meetings) if (!m.allDay) push(`m${m.start}${m.title}`, Date.parse(m.start), Date.parse(m.end), { meeting: m });
		for (const t of planned) push(`t${t.id}`, Date.parse(t.start_date!), Date.parse(t.end_date!), { task: t });
		items.sort((a, b) => a.top - b.top || b.height - a.height);
		// Side by side when they overlap.
		let group: Block[] = [];
		let groupEnd = -Infinity;
		const flush = () => {
			const cols: number[] = [];
			for (const it of group) {
				let c = cols.findIndex((end) => end <= it.top + 0.5);
				if (c < 0) c = cols.length;
				cols[c] = it.top + it.height;
				it.col = c;
			}
			for (const it of group) it.cols = cols.length;
			group = [];
		};
		for (const it of items) {
			if (it.top >= groupEnd) flush(), (groupEnd = -Infinity);
			group.push(it);
			groupEnd = Math.max(groupEnd, it.top + it.height);
		}
		flush();
		return items;
	}
	const allDay = (day: Date) => meetings.filter((m) => m.allDay && m.start <= ymd(day) && m.end > ymd(day));
	const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	const hhmm = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

	// ---- planning
	let gridEl: HTMLElement | undefined = $state();
	function timeAt(e: { clientY: number }, col: HTMLElement, day: Date): Date {
		const y = e.clientY - col.getBoundingClientRect().top;
		const mins = Math.round(((y / HOUR) * 60 + FIRST * 60) / SNAP) * SNAP;
		const d = new Date(day);
		d.setHours(0, Math.max(0, Math.min(24 * 60 - SNAP, mins)), 0, 0);
		return d;
	}
	async function plan(id: number, start: Date, minutes?: number) {
		const t = await db.tasks.get(id);
		if (!t) return;
		const length = minutes ?? (isPlanned(t) ? (Date.parse(t.end_date!) - Date.parse(t.start_date!)) / 60_000 : 60);
		const end = new Date(start.getTime() + length * 60_000);
		await updateTask(id, { start_date: start.toISOString(), end_date: end.toISOString() });
		// Planned for today: on today's list; later this week: on the week's (never both, see actions).
		const today = startOfDay(new Date());
		const sunday = addDays(today, 7 - ((today.getDay() + 6) % 7));
		if (sameDay(start, today) && !has(t, 'today')) await addTaskLabel(id, await ensureLabel('today', '000000'));
		else if (start > today && start < sunday && !has(t, 'today') && !has(t, 'week')) await addTaskLabel(id, await ensureLabel('week', '1e88e5'));
	}
	async function unplan(id: number) {
		await updateTask(id, { end_date: null });
		toastStore.success('Off the planner (Ctrl/⌘+Z to undo)');
	}

	// Drag from "To plan" (or any task list) onto a day.
	let dropDay = $state<string | null>(null);
	function over(e: DragEvent, day: Date) {
		if (!e.dataTransfer?.types.includes('application/x-task-id')) return;
		e.preventDefault();
		dropDay = ymd(day);
	}
	async function drop(e: DragEvent, day: Date) {
		dropDay = null;
		const id = Number(e.dataTransfer?.getData('application/x-task-id'));
		if (!id) return;
		e.preventDefault();
		await plan(id, timeAt(e, e.currentTarget as HTMLElement, day));
	}
	// Phone (or a click): choose a task, then a time.
	async function tapColumn(e: MouseEvent, day: Date) {
		if (placing === null) return;
		const id = placing;
		placing = null;
		await plan(id, timeAt(e, e.currentTarget as HTMLElement, day));
	}

	// Move or resize a block with the pointer (mouse or finger).
	let drag = $state<{ id: number; kind: 'move' | 'size'; y0: number; x0: number; start: Date; end: Date; moved: boolean } | null>(null);
	let ghost = $state<{ id: number; start: Date; end: Date } | null>(null);
	function pointerDown(e: PointerEvent, b: Block, kind: 'move' | 'size') {
		if (!b.task || e.button > 0) return;
		e.stopPropagation();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		drag = { id: b.task.id, kind, y0: e.clientY, x0: e.clientX, start: new Date(Date.parse(b.task.start_date!)), end: new Date(Date.parse(b.task.end_date!)), moved: false };
	}
	function pointerMove(e: PointerEvent) {
		if (!drag) return;
		const dy = e.clientY - drag.y0;
		if (!drag.moved && Math.abs(dy) < 4 && Math.abs(e.clientX - drag.x0) < 4) return;
		drag.moved = true;
		const dm = Math.round(((dy / HOUR) * 60) / SNAP) * SNAP;
		if (drag.kind === 'size') {
			const end = new Date(Math.max(drag.start.getTime() + SNAP * 60_000, drag.end.getTime() + dm * 60_000));
			ghost = { id: drag.id, start: drag.start, end };
			return;
		}
		// Another day: the column under the pointer.
		let dayShift = 0;
		const cols = [...document.querySelectorAll<HTMLElement>('.planner .col')];
		const under = cols.findIndex((c) => {
			const r = c.getBoundingClientRect();
			return e.clientX >= r.left && e.clientX < r.right;
		});
		const from = days.findIndex((d) => sameDay(d, drag!.start));
		if (under >= 0 && from >= 0) dayShift = under - from;
		const shift = (dm + dayShift * 24 * 60) * 60_000;
		ghost = { id: drag.id, start: new Date(drag.start.getTime() + shift), end: new Date(drag.end.getTime() + shift) };
	}
	async function pointerUp() {
		const d = drag;
		drag = null;
		const g = ghost;
		ghost = null;
		if (!d) return;
		if (!d.moved) return goto(`/task/${d.id}`);
		if (g) {
			if (d.kind === 'size') await updateTask(d.id, { end_date: g.end.toISOString() });
			else await plan(d.id, g.start, (g.end.getTime() - g.start.getTime()) / 60_000);
		}
	}
	const view = (b: Block) => (ghost && b.task && ghost.id === b.task.id ? { ...b, ...geometry(ghost.start, ghost.end, b) } : b);
	function geometry(s: Date, e: Date, b: Block) {
		const d0 = startOfDay(s).getTime();
		return { top: ((s.getTime() - d0) / 3_600_000 - FIRST) * HOUR, height: Math.max(((e.getTime() - s.getTime()) / 3_600_000) * HOUR, 18), start: s, end: e, col: 0, cols: b.cols > 1 ? b.cols : 1 };
	}
	const ghostDay = $derived(ghost ? ymd(ghost.start) : null);
</script>

<svelte:head>
	<title>Planner — Tasks</title>
</svelte:head>

<svelte:window onpointermove={pointerMove} onpointerup={pointerUp} />

<div class="planner page" class:phone={viewport.phone}>
	<header class="top">
		<h1>Planner</h1>
		{#if mode !== 'list'}
			<div class="nav">
				<button class="btn small" onclick={() => (anchor = startOfDay(new Date()))}>Today</button>
				<button class="btn-icon" aria-label="Previous" onclick={() => (anchor = addDays(anchor, mode === 'day' ? -1 : -7))}>‹</button>
				<button class="btn-icon" aria-label="Next" onclick={() => (anchor = addDays(anchor, mode === 'day' ? 1 : 7))}>›</button>
				<span class="range">{title}</span>
			</div>
		{/if}
		<div class="seg" role="radiogroup" aria-label="View">
			<button role="radio" aria-checked={mode === 'day'} class:on={mode === 'day'} onclick={() => setMode('day')}>Day</button>
			<button role="radio" aria-checked={mode === 'week'} class:on={mode === 'week'} onclick={() => setMode('week')}>Week</button>
			<button role="radio" aria-checked={mode === 'list'} class:on={mode === 'list'} onclick={() => setMode('list')}>List</button>
		</div>
	</header>

	{#if mode === 'list'}
		<div class="list-wrap"><UpcomingList /></div>
	{:else}
	<div class="body">
		<aside class="toplan" aria-label="To plan">
			{#each toPlan as [name, list] (name)}
				<h2>{name}</h2>
				{#each list as t (t.id)}
					<button
						class="item"
						class:placing={placing === t.id}
						draggable="true"
						ondragstart={(e) => {
							e.dataTransfer?.setData('application/x-task-id', String(t.id));
							if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
						}}
						onclick={() => (placing = placing === t.id ? null : t.id)}
						title="Drag it onto a time, or click it then click a time">{t.title}</button
					>
				{/each}
			{:else}
				<p class="empty">Nothing on today's or the week's list.</p>
			{/each}
			{#if placing !== null}<p class="hint">Now tap a time.</p>{/if}
			{#if shown('meetings') && meetingsInfo.failed?.length}<p class="hint">A calendar link could not be read (Settings).</p>{/if}
		</aside>

		<div class="grid-wrap">
			<div class="heads" style:--n={days.length}>
				<span class="gutter"></span>
				{#each days as d (d.toISOString())}
					<div class="dhead" class:today={sameDay(d, now)}>
						<span class="dname">{d.toLocaleDateString('en-GB', { weekday: 'short' })}</span>
						<span class="dnum">{d.getDate()}</span>
						{#each allDay(d) as m (m.title + m.start)}<span class="allday" title={m.title}>{m.title}</span>{/each}
					</div>
				{/each}
			</div>
			<div class="grid" bind:this={gridEl} style:--n={days.length}>
				<div class="hours">
					{#each Array.from({ length: LAST - FIRST }, (_, i) => i + FIRST) as h (h)}
						<span style:top="{(h - FIRST) * HOUR}px">{String(h).padStart(2, '0')}:00</span>
					{/each}
				</div>
				{#each days as d (d.toISOString())}
					<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (a task is placed from the To plan list by keyboard too: Enter opens it) -->
					<div
						class="col"
						class:drop={dropDay === ymd(d)}
						class:pick={placing !== null}
						style:height="{(LAST - FIRST) * HOUR}px"
						data-day={ymd(d)}
						ondragover={(e) => over(e, d)}
						ondragleave={() => (dropDay = null)}
						ondrop={(e) => drop(e, d)}
						onclick={(e) => tapColumn(e, d)}
					>
						{#each Array.from({ length: LAST - FIRST }, (_, i) => i) as i (i)}<span class="line" style:top="{i * HOUR}px"></span>{/each}
						{#if sameDay(d, now)}<span class="now" style:top="{((now.getHours() + now.getMinutes() / 60) - FIRST) * HOUR}px"></span>{/if}
						{#each layout(d).filter((b) => !(ghost && b.task?.id === ghost.id && ghostDay !== ymd(d))) as b0 (b0.key)}
							{@const b = view(b0)}
							{#if b.meeting}
								<div class="block meeting" style:top="{b.top}px" style:height="{b.height}px" style:left="calc({(b.col / b.cols) * 100}% + 2px)" style:width="calc({100 / b.cols}% - 4px)" title="{b.meeting.title} · {hhmm(b.start)}–{hhmm(b.end)}">
									<span class="bt">{b.meeting.title}</span><span class="bh">{hhmm(b.start)}–{hhmm(b.end)}</span>
								</div>
							{:else if b.task}
								<!-- svelte-ignore a11y_no_static_element_interactions -->
								<div
									class="block task"
									class:done={b.task.done}
									style:top="{b.top}px"
									style:height="{b.height}px"
									style:left="calc({(b.col / b.cols) * 100}% + 2px)"
									style:width="calc({100 / b.cols}% - 4px)"
									data-task={b.task.id}
									onpointerdown={(e) => pointerDown(e, b, 'move')}
									onclick={(e) => e.stopPropagation()}
									title="{b.task.title} · {hhmm(b.start)}–{hhmm(b.end)}"
								>
									<span class="bt">{b.task.title}</span><span class="bh">{hhmm(b.start)}–{hhmm(b.end)}</span>
									<button class="x" aria-label="Take {b.task.title} off the planner" onpointerdown={(e) => e.stopPropagation()} onclick={(e) => (e.stopPropagation(), unplan(b.task!.id))}>×</button>
									<span class="size" aria-hidden="true" onpointerdown={(e) => pointerDown(e, b, 'size')}></span>
								</div>
							{/if}
						{/each}
						{#if ghost && ghostDay === ymd(d) && !layout(d).some((b) => b.task?.id === ghost!.id)}
							{@const gt = planned.find((t) => t.id === ghost!.id)}
							{#if gt}
								<div class="block task ghosting" style:top="{geometry(ghost.start, ghost.end, { cols: 1 } as Block).top}px" style:height="{geometry(ghost.start, ghost.end, { cols: 1 } as Block).height}px" style:left="2px" style:width="calc(100% - 4px)">
									<span class="bt">{gt.title}</span><span class="bh">{hhmm(ghost.start)}–{hhmm(ghost.end)}</span>
								</div>
							{/if}
						{/if}
					</div>
				{/each}
			</div>
		</div>
	</div>
	{/if}
</div>

<style>
	.list-wrap {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 0 4px;
	}
	.planner {
		display: flex;
		flex-direction: column;
		height: calc(100dvh - 80px);
		max-width: none;
	}
	.top {
		display: flex;
		align-items: center;
		gap: 16px;
		flex-wrap: wrap;
		margin: 4px 0 10px;
	}
	h1 {
		font-size: var(--fs-xl);
		margin: 0;
	}
	.nav {
		display: flex;
		align-items: center;
		gap: 6px;
		flex: 1;
		flex-wrap: wrap;
	}
	.range {
		font-weight: 600;
		margin: 0 8px;
	}
	.seg {
		display: inline-flex;
		margin-left: auto;
		background: var(--bg-hover);
		border-radius: 8px;
		padding: 2px;
	}
	.seg button {
		padding: 3px 12px;
		border-radius: 6px;
		font-size: var(--fs-sm);
		color: var(--text-dim);
	}
	.seg button.on {
		background: var(--bg);
		color: var(--text);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
	}
	.body {
		flex: 1;
		min-height: 0;
		display: flex;
		gap: 14px;
	}
	.toplan {
		width: 220px;
		flex: none;
		overflow-y: auto;
		border-right: 1px solid var(--border);
		padding-right: 10px;
	}
	.toplan h2 {
		font-size: var(--fs-xs);
		color: var(--text-dim);
		margin: 10px 0 4px;
	}
	.item {
		display: block;
		width: 100%;
		text-align: left;
		padding: 6px 8px;
		margin-bottom: 4px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		font-size: var(--fs-sm);
		cursor: grab;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.item.placing {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 25%, transparent);
	}
	.empty,
	.hint {
		font-size: var(--fs-sm);
		color: var(--text-faint);
	}
	.grid-wrap {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.heads,
	.grid {
		display: grid;
		grid-template-columns: 46px repeat(var(--n), minmax(0, 1fr));
	}
	.dhead {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		padding-bottom: 4px;
		border-bottom: 1px solid var(--border);
		min-width: 0;
	}
	.dname {
		font-size: var(--fs-xs);
		color: var(--text-dim);
	}
	.dnum {
		font-weight: 600;
		width: 28px;
		height: 28px;
		display: grid;
		place-items: center;
		border-radius: 50%;
	}
	.dhead.today .dnum {
		background: var(--text);
		color: var(--bg);
	}
	.allday {
		font-size: 11px;
		background: var(--bg-hover);
		color: var(--text-dim);
		border-radius: 4px;
		padding: 1px 5px;
		max-width: 95%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.grid {
		flex: 1;
		overflow-y: auto;
		position: relative;
	}
	.hours {
		position: relative;
	}
	.hours span {
		position: absolute;
		right: 6px;
		transform: translateY(-50%);
		font-size: 11px;
		color: var(--text-faint);
	}
	.hours span:first-child {
		transform: none;
	}
	.col {
		position: relative;
		border-left: 1px solid var(--border);
	}
	.col.drop {
		background: color-mix(in srgb, var(--accent) 6%, transparent);
	}
	.col.pick {
		cursor: crosshair;
	}
	.line {
		position: absolute;
		left: 0;
		right: 0;
		border-top: 1px solid color-mix(in srgb, var(--border) 70%, transparent);
	}
	.now {
		position: absolute;
		left: 0;
		right: 0;
		border-top: 2px solid #e53935;
		z-index: 3;
	}
	.block {
		position: absolute;
		border-radius: 6px;
		padding: 2px 6px;
		font-size: 12px;
		overflow: hidden;
		display: flex;
		flex-direction: column;
		line-height: 1.25;
		z-index: 2;
	}
	.bt {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.bh {
		font-size: 11px;
		opacity: 0.75;
	}
	/* Meetings: outlined, read only; tasks: filled (29 Nov 2026). */
	.meeting {
		background: var(--bg);
		color: var(--text-dim);
		border: 1px solid var(--border-strong, var(--text-faint));
		border-left-width: 3px;
	}
	.task {
		background: color-mix(in srgb, var(--accent) 16%, var(--bg));
		border-left: 3px solid var(--accent);
		color: var(--text);
		cursor: grab;
		touch-action: none;
		user-select: none;
	}
	.task.done {
		opacity: 0.5;
	}
	.task.done .bt {
		text-decoration: line-through;
	}
	.task.ghosting {
		opacity: 0.85;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
	}
	.x {
		position: absolute;
		top: 1px;
		right: 3px;
		font-size: 14px;
		line-height: 1;
		padding: 2px 4px;
		color: var(--text-dim);
		opacity: 0;
	}
	.task:hover .x,
	.x:focus-visible {
		opacity: 1;
	}
	.size {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 7px;
		cursor: ns-resize;
	}
	/* Phone: the To plan list above the grid, as a row to scroll sideways. */
	.phone .body {
		flex-direction: column;
		gap: 8px;
	}
	.phone .toplan {
		width: auto;
		max-height: 120px;
		border-right: none;
		border-bottom: 1px solid var(--border);
		padding: 0 0 6px;
	}
	.phone .x {
		opacity: 0.8;
	}
	/* Phone header (30 Nov 2026): the title and Day / Week / List, then Today ‹ › the dates. */
	.phone .top {
		flex-wrap: wrap;
		gap: 6px 10px;
	}
	.phone h1 {
		flex: 1;
	}
	.phone .nav {
		order: 3;
		flex: 1 1 100%;
		flex-wrap: nowrap;
		gap: 2px;
		min-width: 0;
	}
	.phone .range {
		flex: 1;
		min-width: 0;
		margin: 0 4px;
		font-size: var(--fs-sm);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.phone .seg {
		order: 2;
		margin-left: 0;
		flex: none;
	}
</style>
