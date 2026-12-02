<script lang="ts">
	import { pageSearch } from '$lib/stores/pageSearch.svelte';
	// The Planner (29 Nov 2026, Lou Canava's idea, Lou's go-ahead): a day or a week as a time grid.
	// Drag a task onto a time (computer; on the phone: tap it, then tap the time): it is planned
	// there, from its start date to its end date (one hour at first). Drag a block to move it, its
	// lower edge to make it longer or shorter; × takes it off the grid (its start date stays). A task
	// planned for today gets the "today" label, later this week "week".
	// 30 Nov 2026 (Lou Canava's feedback): the List and every other task beside the grid
	// (PlannerPanel); a task can have several slots (drop it again, Alt-drag a block, or Duplicate)
	// and a weekly repeat, changed for one week or for all (Google Calendar's way); each slot can be
	// ticked done for its day without completing the task (utils/plannerSlots.ts, kept in the
	// account). Full screen (Esc leaves), Mon–Fri only, and short blocks that still show their title.
	// Meetings come from the account's calendar links (Settings › Pages and features), read by the PC
	// every 15 minutes, shown outlined, read only. "Meetings in the planner" can be switched off there.
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import UpcomingList from '$lib/components/UpcomingList.svelte';
	import PlannerPanel from '$lib/components/PlannerPanel.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import { inArea } from '$lib/stores/areaFilter.svelte';
	import { liveState } from '$lib/db/live.svelte';
	import { db } from '$lib/db/schema';
	import { updateTask, addTaskLabel, completeTask } from '$lib/actions/tasks';
	import { ensureLabel } from '$lib/actions/labels';
	import { getToken } from '$lib/api/config';
	import { viewport } from '$lib/stores/viewport.svelte';
	import { shown } from '$lib/stores/features.svelte';
	import { toastStore } from '$lib/stores/toast.svelte';
	import { planner, loadPlanner, changePlanner, newSlotId } from '$lib/stores/plannerSlots.svelte';
	import { occurrences, hasSlot, isPlanned, ruleFrom, moveRuleAll, ymd, weekday, type Occurrence } from '$lib/utils/plannerSlots';
	import type { VikunjaTask } from '$lib/types';

	// Full screen (30 Nov 2026): the whole window, taller hours; Esc or the button leaves it.
	let big = $state(false);
	const HOUR = $derived(big ? 64 : 48); // px per hour
	const SNAP = 15; // minutes
	const FIRST = 6; // the grid shows 6:00 to 23:00
	const LAST = 23;

	// What the calendar says about a meeting (30 Nov 2026, Lou Canava): shown when it is clicked.
	type Meeting = { start: string; end: string; title: string; allDay: boolean; description?: string; location?: string; link?: string; organiser?: string; guests?: string[]; moreGuests?: number };
	let meetingOpen = $state<Meeting | null>(null);
	let allGuests = $state(false);
	/** Text with its https links clickable (nothing else is turned into a link). */
	const parts = (text: string) => text.split(/(https:\/\/[^\s<>"')\]]+)/g).map((x, i) => ({ text: x, link: i % 2 === 1 }));
	const safe = (u?: string) => (u && /^https:\/\//.test(u) ? u : undefined);
	const meetingWhen = (m: Meeting) =>
		m.allDay
			? new Date(`${m.start}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
			: `${new Date(m.start).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${hhmm(new Date(m.start))}–${hhmm(new Date(m.end))}`;

	// Day and Week: the hour grid; List: every day ahead, the ex-Upcoming page (30 Nov 2026).
	type Mode = 'day' | 'week' | 'list';
	let mode = $state<Mode>('week');
	let workWeek = $state(false); // Mon–Fri only (each device)
	let anchor = $state(startOfDay(new Date()));
	let meetings = $state<Meeting[]>([]);
	let meetingsInfo = $state<{ updated?: string; failed?: number[] }>({});
	let placing = $state<number | null>(null); // the task waiting for a click (a tap) on a time
	let now = $state(new Date());

	const local = (k: string) => {
		try {
			return localStorage.getItem(k);
		} catch {
			return null;
		}
	};
	const keep = (k: string, v: string) => {
		try {
			localStorage.setItem(k, v);
		} catch {
			/* kept for this visit */
		}
	};
	onMount(() => {
		const m = local('planner_mode');
		mode = m === 'day' || m === 'week' || m === 'list' ? m : viewport.phone ? 'day' : 'week';
		workWeek = local('planner_workweek') === '1';
		const pw = Number(local('planner_panel_w'));
		if (pw >= 200 && pw <= 720) panelW = pw;
		void loadMeetings();
		void loadPlanner();
		const t = setInterval(() => (now = new Date()), 60_000);
		const mt = setInterval(() => void loadMeetings(), 5 * 60_000);
		// Start the view at 8:00.
		requestAnimationFrame(() => gridEl?.scrollTo({ top: (8 - FIRST) * HOUR - 12 }));
		return () => {
			clearInterval(t);
			clearInterval(mt);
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
		if (m === 'list') big = false;
		if (wasList && m !== 'list') requestAnimationFrame(() => gridEl?.scrollTo({ top: (8 - FIRST) * HOUR - 12 }));
		keep('planner_mode', m);
	}
	// The panel can be pulled wider by its right edge (30 Nov 2026, Lou Canava), each device.
	let panelW = $state(260);
	let resizing = $state<{ x0: number; w0: number } | null>(null);
	function resizeStart(e: PointerEvent) {
		e.preventDefault();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		resizing = { x0: e.clientX, w0: panelW };
	}
	function resizeMove(e: PointerEvent) {
		if (!resizing) return;
		panelW = Math.round(Math.max(200, Math.min(Math.min(720, innerWidth - 420), resizing.w0 + e.clientX - resizing.x0)));
	}
	function resizeEnd() {
		if (!resizing) return;
		resizing = null;
		keep('planner_panel_w', String(panelW));
	}
	function setWorkWeek(on: boolean) {
		workWeek = on;
		keep('planner_workweek', on ? '1' : '0');
	}
	function toggleBig() {
		const hourNow = (gridEl?.scrollTop ?? 0) / HOUR;
		big = !big;
		requestAnimationFrame(() => gridEl?.scrollTo({ top: hourNow * HOUR }));
	}
	// Esc leaves full screen (an open window closes first, by its own Esc).
	// Esc first lets go of a task picked in the panel (2 Dec 2026).
	function keydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && placing !== null && !document.querySelector('[role=dialog]')) {
			placing = null;
			e.preventDefault();
			e.stopImmediatePropagation();
			return;
		}
		if (e.key !== 'Escape' || !big || document.querySelector('[role=dialog]') || menu) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		toggleBig();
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
		return Array.from({ length: workWeek ? 5 : 7 }, (_, i) => addDays(monday, i));
	});
	const rangeStart = $derived(days[0]);
	const rangeEnd = $derived(addDays(days[days.length - 1], 1));
	const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
	const title = $derived(
		mode === 'day'
			? anchor.toLocaleDateString('en-GB', viewport.phone ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'long', day: 'numeric', month: 'long' })
			: `${days[0].toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${days[days.length - 1].toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
	);

	const allTasks = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const allProjects = liveState(() => db.projects.toArray(), []);
	// All / Pro / Perso, top left, applies to the grid too (3 Dec 2026); meetings always show.
	const tasks = $derived.by(() => {
		const byId = new Map(allProjects.value.map((p) => [p.id, p]));
		return { value: allTasks.value.filter((t) => inArea(t, byId)) };
	});
	const has = (t: VikunjaTask, l: string) => (t.labels ?? []).some((x) => x.title.trim().toLowerCase() === l);
	const occs = $derived(occurrences(tasks.value, planner.data, rangeStart, rangeEnd));
	const inGrid = $derived(new Set(tasks.value.filter((t) => hasSlot(t, planner.data)).map((t) => t.id)));

	type Block = { key: string; top: number; height: number; col: number; cols: number; occ?: Occurrence; meeting?: Meeting; start: Date; end: Date };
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
		for (const o of occs) push(o.key, o.start.getTime(), o.end.getTime(), { occ: o });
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
	async function labelFor(t: VikunjaTask, start: Date) {
		// Planned for today: on today's list; later this week: on the week's (never both, see actions).
		const today = startOfDay(new Date());
		const sunday = addDays(today, 7 - ((today.getDay() + 6) % 7));
		if (sameDay(start, today) && !has(t, 'today')) await addTaskLabel(t.id, await ensureLabel('today', '000000'));
		else if (start > today && start < sunday && !has(t, 'today') && !has(t, 'week')) await addTaskLabel(t.id, await ensureLabel('week', '1e88e5'));
	}
	async function plan(id: number, start: Date, minutes?: number) {
		const t = await db.tasks.get(id);
		if (!t) return;
		const length = minutes ?? (isPlanned(t) ? (Date.parse(t.end_date!) - Date.parse(t.start_date!)) / 60_000 : 60);
		const end = new Date(start.getTime() + length * 60_000);
		await updateTask(id, { start_date: start.toISOString(), end_date: end.toISOString() });
		await labelFor(t, start);
	}
	/** The length of a task's slots: its first slot's, its repeat's, or an hour. */
	function lengthOf(t: VikunjaTask): number {
		const r = planner.data.rules[String(t.id)];
		if (r) return r.min;
		if (isPlanned(t)) return (Date.parse(t.end_date!) - Date.parse(t.start_date!)) / 60_000;
		return 60;
	}
	function addSlot(t: VikunjaTask, start: Date, minutes = lengthOf(t)) {
		const end = new Date(start.getTime() + minutes * 60_000);
		changePlanner(`One more slot for “${t.title}”`, (d) => {
			d.slots[String(t.id)] = [...(d.slots[String(t.id)] ?? []), { id: newSlotId(), s: start.toISOString(), e: end.toISOString() }];
		});
		void labelFor(t, start);
	}
	/** A task dropped (or placed) on a time: planned there, or one more slot when it already has one. */
	async function place(id: number, start: Date) {
		const t = await db.tasks.get(id);
		if (!t) return;
		if (hasSlot(t, planner.data)) addSlot(t, start);
		else await plan(id, start);
	}

	// Drag from the panel (or any task list) onto a day.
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
		await place(id, timeAt(e, e.currentTarget as HTMLElement, day));
	}
	// Phone (or a click): choose a task, then a time.
	async function tapColumn(e: MouseEvent, day: Date) {
		if (placing === null) return;
		const id = placing;
		placing = null;
		await place(id, timeAt(e, e.currentTarget as HTMLElement, day));
	}

	// Move or resize a block with the pointer (mouse or finger); Alt-drag copies it.
	let drag = $state<{ occ: Occurrence; kind: 'move' | 'size'; copy: boolean; y0: number; x0: number; moved: boolean; el: HTMLElement } | null>(null);
	let ghost = $state<{ key: string; start: Date; end: Date } | null>(null);
	function pointerDown(e: PointerEvent, b: Block, kind: 'move' | 'size') {
		if (!b.occ || e.button > 0) return;
		e.stopPropagation();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		drag = { occ: b.occ, kind, copy: e.altKey, y0: e.clientY, x0: e.clientX, moved: false, el: (e.currentTarget as HTMLElement).closest('.block') as HTMLElement };
	}
	function pointerMove(e: PointerEvent) {
		if (!drag) return;
		const dy = e.clientY - drag.y0;
		if (!drag.moved && Math.abs(dy) < 4 && Math.abs(e.clientX - drag.x0) < 4) return;
		drag.moved = true;
		const { start, end } = drag.occ;
		const dm = Math.round(((dy / HOUR) * 60) / SNAP) * SNAP;
		if (drag.kind === 'size') {
			ghost = { key: drag.occ.key, start, end: new Date(Math.max(start.getTime() + SNAP * 60_000, end.getTime() + dm * 60_000)) };
			return;
		}
		// Another day: the column under the pointer.
		let dayShift = 0;
		const cols = [...document.querySelectorAll<HTMLElement>('.planner .col')];
		const under = cols.findIndex((c) => {
			const r = c.getBoundingClientRect();
			return e.clientX >= r.left && e.clientX < r.right;
		});
		const from = days.findIndex((d) => sameDay(d, start));
		if (under >= 0 && from >= 0) dayShift = under - from;
		const shift = (dm + dayShift * 24 * 60) * 60_000;
		ghost = { key: drag.occ.key, start: new Date(start.getTime() + shift), end: new Date(end.getTime() + shift) };
	}
	async function pointerUp() {
		const d = drag;
		drag = null;
		const g = ghost;
		if (!d) return;
		if (!d.moved) {
			ghost = null;
			return openMenu(d.occ, d.el);
		}
		if (!g) return;
		if (d.copy && d.kind === 'move') {
			ghost = null;
			return addSlot(d.occ.task, g.start, (g.end.getTime() - g.start.getTime()) / 60_000);
		}
		await change(d.occ, g.start, g.end);
	}
	/** A slot moved or resized: its task's dates, its own slot, or (a repeat) this week or every week. */
	async function change(o: Occurrence, start: Date, end: Date) {
		if (o.kind === 'main') {
			ghost = null;
			if (sameDay(start, o.start) && start.getTime() === o.start.getTime()) await updateTask(o.task.id, { end_date: end.toISOString() });
			else await plan(o.task.id, start, (end.getTime() - start.getTime()) / 60_000);
		} else if (o.kind === 'extra') {
			ghost = null;
			changePlanner('Slot moved', (d) => {
				const l = d.slots[String(o.task.id)] ?? [];
				d.slots[String(o.task.id)] = l.map((s) => (s.id === o.slotId ? { ...s, s: start.toISOString(), e: end.toISOString() } : s));
			});
		} else ask = { kind: 'move', occ: o, start, end }; // the ghost stays until answered
	}
	function applyMove(scope: 'one' | 'all') {
		const a = ask;
		ask = null;
		ghost = null;
		if (!a || a.kind !== 'move' || !a.start || !a.end) return;
		const id = String(a.occ.task.id);
		changePlanner(scope === 'one' ? 'Changed for this week' : 'Changed for every week', (d) => {
			const r = d.rules[id];
			if (!r) return;
			if (scope === 'one') r.moved = { ...(r.moved ?? {}), [a.occ.day!]: { s: a.start!.toISOString(), e: a.end!.toISOString() } };
			else d.rules[id] = moveRuleAll(r, a.occ.day!, a.start!, a.end!);
		});
	}
	function takeOff(o: Occurrence) {
		menu = null;
		if (o.kind === 'main') {
			void updateTask(o.task.id, { end_date: null });
			toastStore.success('Off the planner (Ctrl/⌘+Z to undo)');
		} else if (o.kind === 'extra')
			changePlanner('Slot taken off', (d) => {
				d.slots[String(o.task.id)] = (d.slots[String(o.task.id)] ?? []).filter((s) => s.id !== o.slotId);
			});
		else ask = { kind: 'remove', occ: o };
	}
	function applyRemove(scope: 'one' | 'after') {
		const a = ask;
		ask = null;
		if (!a) return;
		const id = String(a.occ.task.id);
		const day = a.occ.day!;
		changePlanner(scope === 'one' ? 'Taken off this week' : 'No more repeats from this one', (d) => {
			const r = d.rules[id];
			if (!r) return;
			if (scope === 'one') r.skip = { ...(r.skip ?? {}), [day]: true };
			else {
				const before = new Date(`${day}T12:00:00`);
				before.setDate(before.getDate() - 1);
				if (ymd(before) < r.from) delete d.rules[id];
				else r.until = ymd(before);
			}
		});
	}
	function toggleDone(o: Occurrence) {
		changePlanner(o.done ? 'Not done' : 'Done', (d) => {
			if (o.done) delete d.done[o.key];
			else d.done[o.key] = ymd(o.start);
		}, false);
	}

	// The small menu of a block (a click, or a tap on the phone).
	let menu = $state<{ occ: Occurrence; x: number; y: number } | null>(null);
	function openMenu(o: Occurrence, el: HTMLElement) {
		const r = el.getBoundingClientRect();
		const w = 220;
		const x = Math.min(Math.max(8, r.right + 6 + w > innerWidth ? r.left - w - 6 : r.right + 6), innerWidth - w - 8);
		menu = { occ: o, x: Math.max(8, x), y: Math.min(r.top, innerHeight - 290) };
	}
	// Kept inside the screen at its real height (2 Dec 2026: it ran past the bottom on phones).
	function fitMenu(el: HTMLElement) {
		const h = el.getBoundingClientRect().height;
		if (menu && menu.y + h > innerHeight - 8) menu.y = Math.max(8, innerHeight - h - 8);
	}
	// Questions: a repeat changed (this week or every week), a repeat taken off, the repeat's days.
	let ask = $state<{ kind: 'move' | 'remove'; occ: Occurrence; start?: Date; end?: Date } | null>(null);
	let repeatOf = $state<Occurrence | null>(null);
	let repeatDays = $state<number[]>([]);
	let repeatUntil = $state('');
	function openRepeat(o: Occurrence) {
		menu = null;
		const r = planner.data.rules[String(o.task.id)];
		repeatOf = o;
		repeatDays = r ? [...r.days] : [weekday(o.start)];
		repeatUntil = r?.until ?? '';
	}
	function saveRepeat() {
		const o = repeatOf;
		repeatOf = null;
		if (!o || !repeatDays.length) return;
		const id = String(o.task.id);
		changePlanner(planner.data.rules[id] ? 'Repeat changed' : 'Repeats every week', (d) => {
			const r = d.rules[id];
			if (r) d.rules[id] = { ...r, days: [...repeatDays].sort(), until: repeatUntil || undefined };
			else {
				d.rules[id] = ruleFrom(o.start, o.end, repeatDays, repeatUntil || undefined, o.kind === 'main');
				// From one of its extra slots: that slot is now the repeat.
				if (o.kind === 'extra') d.slots[id] = (d.slots[id] ?? []).filter((s) => s.id !== o.slotId);
			}
			if (!d.rules[id].until) delete d.rules[id].until;
		});
	}
	function stopRepeat(o: Occurrence) {
		menu = null;
		changePlanner('No longer repeats', (d) => {
			delete d.rules[String(o.task.id)];
		});
	}
	function duplicate(o: Occurrence) {
		menu = null;
		placing = o.task.id;
		toastStore.show(viewport.phone ? 'Now tap a time for the copy' : 'Now click a time for the copy', 'info');
	}
	const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

	const view = (b: Block) => (ghost && b.occ && ghost.key === b.occ.key ? { ...b, ...geometry(ghost.start, ghost.end, b) } : b);
	function geometry(s: Date, e: Date, b: Pick<Block, 'cols'>) {
		const d0 = startOfDay(s).getTime();
		return { top: ((s.getTime() - d0) / 3_600_000 - FIRST) * HOUR, height: Math.max(((e.getTime() - s.getTime()) / 3_600_000) * HOUR, 18), start: s, end: e, col: 0, cols: b.cols > 1 ? b.cols : 1 };
	}
	const ghostDay = $derived(ghost ? ymd(ghost.start) : null);
	const ghostOcc = $derived(ghost ? (occs.find((o) => o.key === ghost!.key) ?? drag?.occ ?? ask?.occ ?? null) : null);
	// Short blocks keep their title (30 Nov 2026): one line, the time after it, or only the title.
	const size = (h: number) => (h < 26 ? 'tiny' : h < 40 ? 'short' : '');
</script>

<svelte:head>
	<title>Planner — Tasks</title>
</svelte:head>

<svelte:window onpointermove={pointerMove} onpointerup={pointerUp} onkeydowncapture={keydown} />

{#snippet blockBody(name: string, start: Date, end: Date, h: number)}
	<span class="bt" style:-webkit-line-clamp={size(h) ? undefined : Math.max(1, Math.floor((h - 18) / 15))}>{name}</span>{#if size(h) !== 'tiny'}<span class="bh">{hhmm(start)}–{hhmm(end)}</span>{/if}
{/snippet}

<div class="planner page" class:phone={viewport.phone} class:big>
	<header class="top page-head">
		<h1>Planner</h1>
		{#if mode !== 'list'}
			<div class="nav">
				<button class="btn small" onclick={() => (anchor = startOfDay(new Date()))}>Today</button>
				<button class="btn-icon" aria-label="Previous" onclick={() => (anchor = addDays(anchor, mode === 'day' ? -1 : -7))}>‹</button>
				<button class="btn-icon" aria-label="Next" onclick={() => (anchor = addDays(anchor, mode === 'day' ? 1 : 7))}>›</button>
				<span class="range">{title}</span>
				{#if mode === 'week'}
					<button class="opt" class:on={workWeek} aria-pressed={workWeek} onclick={() => setWorkWeek(!workWeek)} title="Show Monday to Friday only">Mon–Fri</button>
				{/if}
				<button class="btn-icon full" aria-label={big ? 'Leave full screen' : 'Full screen'} title={big ? 'Leave full screen (Esc)' : 'Full screen'} onclick={toggleBig}>
					<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						{#if big}<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />{:else}<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />{/if}
					</svg>
				</button>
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
		<aside class="toplan" aria-label="To plan" style:width={viewport.phone ? undefined : `${panelW}px`}>
			{#if placing !== null}<p class="hint now-tap">{viewport.phone ? 'Now tap a time' : 'Now click a time'} <button class="link" onclick={() => (placing = null)}>Cancel</button></p>{/if}
			{#if shown('meetings') && meetingsInfo.failed?.length}<p class="hint">A calendar link could not be read (Settings).</p>{/if}
			<PlannerPanel bind:placing {inGrid} wide={!viewport.phone && panelW >= 360} />
		</aside>
		{#if !viewport.phone}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="resize"
				class:on={!!resizing}
				title="Pull to widen the list"
				onpointerdown={resizeStart}
				onpointermove={resizeMove}
				onpointerup={resizeEnd}
				onpointercancel={resizeEnd}
				ondblclick={() => ((panelW = panelW < 360 ? 420 : 260), keep('planner_panel_w', String(panelW)))}
			></div>
		{/if}

		<div class="grid-wrap">
			<div class="heads" style:--n={days.length}>
				<span class="gutter"></span>
				{#each days as d (d.toISOString())}
					<div class="dhead" class:today={sameDay(d, now)}>
						<span class="dname">{d.toLocaleDateString('en-GB', { weekday: 'short' })}</span>
						<span class="dnum">{d.getDate()}</span>
						{#each allDay(d) as m (m.title + m.start)}<button class="allday" title={m.title} onclick={() => ((meetingOpen = m), (allGuests = false))}>{m.title}</button>{/each}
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
					<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (a task is placed from the panel by keyboard too: Enter picks it) -->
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
						{#each layout(d).filter((b) => !(ghost && b.occ?.key === ghost.key && !drag?.copy && ghostDay !== ymd(d))) as b0 (b0.key)}
							{@const b = drag?.copy ? b0 : view(b0)}
							{#if b.meeting}
								{@const m = b.meeting}
								<button class="block meeting {size(b.height)}" style:top="{b.top}px" style:height="{b.height}px" style:left="calc({(b.col / b.cols) * 100}% + 2px)" style:width="calc({100 / b.cols}% - 4px)" title="{m.title} · {hhmm(b.start)}–{hhmm(b.end)}" onclick={(e) => (e.stopPropagation(), (meetingOpen = m), (allGuests = false))}>
									{@render blockBody(m.title, b.start, b.end, b.height)}
								</button>
							{:else if b.occ}
								{@const o = b.occ}
								<!-- svelte-ignore a11y_no_static_element_interactions -->
								<div
									class="block task {size(b.height)}"
									class:done={o.done || o.task.done}
									class:repeat={o.kind === 'rule'}
									style:top="{b.top}px"
									style:height="{b.height}px"
									style:left="calc({(b.col / b.cols) * 100}% + 2px)"
									style:width="calc({100 / b.cols}% - 4px)"
									data-task={o.task.id}
									data-slot={o.key}
									onpointerdown={(e) => pointerDown(e, b, 'move')}
									onclick={(e) => e.stopPropagation()}
									title="{o.task.title} · {hhmm(b.start)}–{hhmm(b.end)}{o.kind === 'rule' ? ' · every week' : ''}"
								>
									<button class="tick" class:on={o.done} aria-label="{o.done ? 'Not done' : 'Done'}: {o.task.title}, {hhmm(o.start)}" aria-pressed={o.done} onpointerdown={(e) => e.stopPropagation()} onclick={(e) => (e.stopPropagation(), toggleDone(o))}></button>
									<div class="txt">{@render blockBody(o.task.title, b.start, b.end, b.height)}</div>
									{#if o.kind === 'rule'}<span class="rep" aria-label="every week" title="Every week">↻</span>{/if}
									<span class="size" aria-hidden="true" onpointerdown={(e) => pointerDown(e, b, 'size')}></span>
								</div>
							{/if}
						{/each}
						{#if ghost && ghostOcc && ghostDay === ymd(d) && (drag?.copy || !layout(d).some((b) => b.occ?.key === ghost!.key))}
							{@const gg = geometry(ghost.start, ghost.end, { cols: 1 })}
							<div class="block task ghosting {size(gg.height)}" style:top="{gg.top}px" style:height="{gg.height}px" style:left="2px" style:width="calc(100% - 4px)">
								<div class="txt">{@render blockBody(ghostOcc.task.title, ghost.start, ghost.end, gg.height)}</div>
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</div>
	</div>
	{/if}
</div>

{#if menu}
	{@const o = menu.occ}
	<!-- Closes on a press, not a click: the tap that opened the menu ends with a click right here. -->
	<button class="menu-veil" aria-label="Close" onpointerdown={() => (menu = null)} onclick={(e) => e.preventDefault()}></button>
	<div class="bmenu" role="menu" aria-label={o.task.title} style:left="{menu.x}px" style:top="{menu.y}px" {@attach fitMenu}>
		<p class="mt">{o.task.title}<span>{hhmm(o.start)}–{hhmm(o.end)}{o.kind === 'rule' ? ' · every week' : ''}</span></p>
		<button role="menuitem" onclick={() => (toggleDone(o), (menu = null))}>{o.done ? 'Not done' : 'Done'} <small>{o.kind === 'main' && !planner.data.slots[String(o.task.id)]?.length ? '' : 'this slot'}</small></button>
		<button role="menuitem" onclick={() => goto(`/task/${o.task.id}`)}>Open the task</button>
		<button role="menuitem" onclick={() => duplicate(o)}>Duplicate</button>
		{#if o.kind === 'rule'}
			<button role="menuitem" onclick={() => openRepeat(o)}>Change the repeat…</button>
			<button role="menuitem" onclick={() => stopRepeat(o)}>Stop repeating</button>
		{:else}
			<button role="menuitem" onclick={() => openRepeat(o)}>Repeat every week…</button>
		{/if}
		<button role="menuitem" onclick={() => (menu = null, void completeTask(o.task.id, true))}>Complete the task</button>
		<button role="menuitem" class="danger" onclick={() => takeOff(o)}>Take off the planner</button>
	</div>
{/if}

{#if ask?.kind === 'move'}
	<Modal title="Change “{ask.occ.task.title}”" onClose={() => ((ask = null), (ghost = null))}>
		<p class="q">It repeats every week. Change:</p>
		<div class="choices">
			<button class="btn" onclick={() => applyMove('one')}>This week only</button>
			<button class="btn btn-primary" onclick={() => applyMove('all')}>Every week</button>
		</div>
	</Modal>
{:else if ask?.kind === 'remove'}
	<Modal title="Take “{ask.occ.task.title}” off" onClose={() => (ask = null)}>
		<p class="q">It repeats every week. Take off:</p>
		<div class="choices">
			<button class="btn" onclick={() => applyRemove('one')}>This one only</button>
			<button class="btn btn-primary" onclick={() => applyRemove('after')}>This one and all after</button>
		</div>
	</Modal>
{/if}

{#if meetingOpen}
	{@const m = meetingOpen}
	<Modal title={m.title} wide onClose={() => (meetingOpen = null)}>
		<div class="meet">
			<p class="mwhen">{meetingWhen(m)}{#if m.location}<br /><span class="faint">{m.location}</span>{/if}</p>
			{#if safe(m.link)}<a class="btn btn-primary join" href={safe(m.link)} target="_blank" rel="noopener noreferrer">Join the meeting</a>{/if}
			{#if m.organiser || m.guests?.length}
				<div class="people">
					{#if m.organiser}<p><span class="faint">Organiser</span> {m.organiser}</p>{/if}
					{#if m.guests?.length}
						<p>
							<span class="faint">Guests ({m.guests.length + (m.moreGuests ?? 0)})</span>
							{(allGuests ? m.guests : m.guests.slice(0, 8)).join(', ')}{#if !allGuests && (m.guests.length > 8 || m.moreGuests)}…
								<button class="link" onclick={() => (allGuests = true)}>all</button>{/if}{#if allGuests && m.moreGuests} and {m.moreGuests} more{/if}
						</p>
					{/if}
				</div>
			{/if}
			{#if m.description}
				<p class="desc">{#each parts(m.description) as part, i (i)}{#if part.link}<a href={part.text} target="_blank" rel="noopener noreferrer">{part.text}</a>{:else}{part.text}{/if}{/each}</p>
			{/if}
			{#if !m.description && !m.link && !m.guests?.length && !m.location}<p class="faint">Your calendar shares no more about it.</p>{/if}
		</div>
	</Modal>
{/if}

{#if repeatOf}
	<Modal title="Repeat “{repeatOf.task.title}”" onClose={() => (repeatOf = null)}>
		<p class="q">Every week, {hhmm(repeatOf.start)}–{hhmm(repeatOf.end)}, on:</p>
		<div class="wd" role="group" aria-label="Days">
			{#each WD as name, i (name)}
				<button class="opt" class:on={repeatDays.includes(i)} aria-pressed={repeatDays.includes(i)} onclick={() => (repeatDays = repeatDays.includes(i) ? repeatDays.filter((x) => x !== i) : [...repeatDays, i])}>{name}</button>
			{/each}
		</div>
		<label class="until">Until <input type="date" bind:value={repeatUntil} min={ymd(repeatOf.start)} /> <span class="faint">(empty: always)</span></label>
		<div class="choices">
			<button class="btn" onclick={() => (repeatOf = null)}>Cancel</button>
			<button class="btn btn-primary" disabled={!repeatDays.length} onclick={saveRepeat}>Save</button>
		</div>
	</Modal>
{/if}

<style>
	.list-wrap {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 0 8px;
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
		justify-content: flex-start;
		min-height: 36px;
		margin: 0 0 12px;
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
		width: 260px;
		min-width: 0;
		flex: none;
		overflow-y: auto;
		border-right: 1px solid var(--border);
		padding-right: 10px;
	}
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
		container-type: inline-size;
	}
	/* Narrow blocks (side by side in a week): the title gets all the room. */
	@container (max-width: 56px) {
		.tick,
		.bh,
		.rep {
			display: none;
		}
		.bt {
			font-size: 11px;
		}
	}
	/* The title first, wrapping as far as the block allows (30 Nov 2026: long meeting names). */
	/* As many lines as the block holds, the time kept below, "…" when cut. */
	.bt {
		font-weight: 600;
		overflow: hidden;
		overflow-wrap: break-word;
		flex: 0 0 auto;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		line-clamp: 1;
	}
	.bh {
		flex: none;
		font-size: 11px;
		opacity: 0.75;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.txt {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
		overflow: hidden;
	}
	/* Short blocks: one line, the title then the time; tiny ones: the title only. */
	.block.short .txt,
	.block.short.meeting,
	.block.tiny .txt,
	.block.tiny.meeting {
		flex-direction: row;
		align-items: baseline;
		gap: 6px;
	}
	.block.short,
	.block.tiny {
		padding-top: 1px;
		padding-bottom: 0;
	}
	.block.short .bt,
	.block.tiny .bt {
		display: block;
		white-space: nowrap;
		text-overflow: ellipsis;
		flex: 0 1 auto;
		min-width: 0;
	}
	.block.tiny {
		font-size: 11px;
		line-height: 1.15;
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
		flex-direction: row;
		align-items: flex-start;
		gap: 5px;
		padding-left: 4px;
	}
	.task.done {
		opacity: 0.5;
	}
	/* Ticked done for its day (30 Nov 2026), without completing the task. */
	.tick {
		flex: none;
		width: 13px;
		height: 13px;
		margin-top: 1px;
		border-radius: 50%;
		border: 1.5px solid currentColor;
		opacity: 0.55;
		padding: 0;
		position: relative;
	}
	/* A bigger place to tap on touch screens only (with a mouse, the block around it stays draggable). */
	@media (pointer: coarse) {
		.tick::after {
			content: '';
			position: absolute;
			inset: -6px;
		}
	}
	.tick:hover {
		opacity: 1;
	}
	.tick.on {
		background: var(--accent);
		border-color: var(--accent);
		opacity: 1;
	}
	.block.tiny .tick {
		width: 11px;
		height: 11px;
		margin-top: 0;
	}
	.rep {
		position: absolute;
		right: 4px;
		bottom: 1px;
		font-size: 11px;
		opacity: 0.6;
	}
	.block.short .rep,
	.block.tiny .rep {
		bottom: auto;
		top: 1px;
	}
	.task.done .bt {
		text-decoration: line-through;
	}
	.task.ghosting {
		opacity: 0.85;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
	}
	.size {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 7px;
		cursor: ns-resize;
	}
	/* Phone: the panel above the grid. */
	.phone .body {
		flex-direction: column;
		gap: 8px;
	}
	.phone .toplan {
		width: auto;
		max-height: 150px;
		border-right: none;
		border-bottom: 1px solid var(--border);
		padding: 0 0 6px;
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
	/* Week options and full screen (30 Nov 2026) */
	.opt {
		font-size: var(--fs-sm);
		padding: 3px 10px;
		border-radius: 999px;
		border: 1px solid var(--border);
		color: var(--text-dim);
	}
	.opt.on {
		background: var(--text);
		border-color: var(--text);
		color: var(--bg);
	}
	.planner.big {
		position: fixed;
		inset: 0;
		z-index: 80;
		height: 100dvh;
		background: var(--bg);
		padding: 10px 16px 12px;
		margin: 0;
	}
	/* The panel's right edge: pull it to widen the list (double-click: wide / narrow). */
	.resize {
		flex: none;
		width: 9px;
		margin: 0 -4px;
		cursor: col-resize;
		position: relative;
		z-index: 3;
		touch-action: none;
	}
	.resize::after {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		left: 4px;
		width: 1px;
		background: transparent;
	}
	.resize:hover::after,
	.resize.on::after {
		background: var(--accent);
		width: 2px;
	}
	.now-tap {
		margin: 0 0 6px;
		color: var(--accent);
	}
	.link {
		color: var(--text-dim);
		text-decoration: underline;
		font-size: inherit;
	}
	/* A block's menu */
	.menu-veil {
		position: fixed;
		inset: 0;
		z-index: 90;
		background: transparent;
		cursor: default;
	}
	.bmenu {
		position: fixed;
		z-index: 91;
		width: 220px;
		max-width: calc(100vw - 16px);
		max-height: calc(100dvh - 16px);
		overflow-y: auto;
		box-sizing: border-box;
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: 10px;
		box-shadow: 0 8px 28px rgba(0, 0, 0, 0.16);
		padding: 6px;
		display: flex;
		flex-direction: column;
	}
	.bmenu .mt {
		margin: 2px 8px 6px;
		font-weight: 600;
		font-size: var(--fs-sm);
		display: flex;
		flex-direction: column;
		overflow-wrap: anywhere;
	}
	.bmenu .mt span {
		font-weight: 400;
		font-size: var(--fs-xs);
		color: var(--text-dim);
	}
	.bmenu button {
		text-align: left;
		padding: 7px 8px;
		border-radius: 6px;
		font-size: var(--fs-sm);
		color: var(--text);
	}
	.bmenu button:hover {
		background: var(--bg-hover);
	}
	.bmenu small {
		color: var(--text-faint);
		margin-left: 4px;
	}
	.bmenu .danger {
		color: var(--danger);
	}
	.q {
		margin: 0 0 12px;
		color: var(--text-dim);
	}
	.choices {
		display: flex;
		gap: 8px;
		justify-content: flex-end;
		flex-wrap: wrap;
	}
	.wd {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		margin-bottom: 12px;
	}
	.until {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 14px;
		font-size: var(--fs-sm);
	}
	.faint {
		color: var(--text-faint);
	}
	/* A meeting's details */
	button.block.meeting {
		text-align: left;
		cursor: pointer;
		font: inherit;
		font-size: 12px;
	}
	button.allday {
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.meet {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.mwhen {
		margin: 0;
	}
	.join {
		align-self: flex-start;
	}
	.people p {
		margin: 0 0 6px;
		font-size: var(--fs-sm);
		overflow-wrap: anywhere;
	}
	.people .faint {
		margin-right: 6px;
	}
	.desc {
		margin: 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-size: var(--fs-sm);
		max-height: 40vh;
		overflow-y: auto;
		border-top: 1px solid var(--border);
		padding-top: 10px;
	}
</style>
