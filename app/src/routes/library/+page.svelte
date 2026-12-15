<script lang="ts">
	// The Library (30 Nov 2026; reworked 5 Dec 2026, Lou): books, films, series… one line each:
	// Type, Themes, Title, Author, Date, Comments, Status. Type, themes and status come from the
	// account's own lists ("Lists": add or remove a value; removing it empties it everywhere). Filter
	// by type, theme and status, alone or together. The first line adds an item with any of the
	// fields; its author and year are then looked up in free catalogues and shown in another colour
	// until changed. Every cell changes right here; › opens the item. No tick (8 Dec 2026, Lou: "I'll
	// just change their status").
	import { liveState } from '$lib/db/live.svelte';
	import { db } from '$lib/db/schema';
	import { pageSearch } from '$lib/stores/pageSearch.svelte';
	import { inlineField } from '$lib/actions/inlineField';
	import { matchText } from '$lib/utils/selfFilter';
	import { isLibrary, addLibraryItem, setLibraryInfo, setLibraryComments, untickLibrary } from '$lib/actions/library';
	import { updateTask } from '$lib/actions/tasks';
	import { parseTaskDescription, type LibraryInfo } from '$lib/utils/taskMeta';
	import { libraryLists, addListValue, setDefaultFilter, type ListKind } from '$lib/stores/libraryLists.svelte';
	import { toastStore } from '$lib/stores/toast.svelte';
	import ChoicePop from '$lib/components/ChoicePop.svelte';
	import SortHead from '$lib/components/SortHead.svelte';
	import { sortRows, nextSort, loadSort, saveSort, type ColumnSort } from '$lib/utils/columnSort';
	import LibraryListsDialog from '$lib/components/LibraryListsDialog.svelte';
	import type { VikunjaTask } from '$lib/types';

	type Item = { t: VikunjaTask; m: LibraryInfo; notes: string; auto: Set<string> };
	const tasks = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const all = $derived(
		tasks.value
			.filter((t) => isLibrary(t) && !(t.done && t.labels?.some((l) => l.title === 'ctx:abandoned')))
			.map((t): Item => {
				const { meta, rest } = parseTaskDescription(t.description);
				const m = meta.library ?? {};
				return { t, m, notes: rest.trim(), auto: new Set((m.auto ?? '').split(',').filter(Boolean)) };
			})
			.sort((a, b) => (b.t.created ?? '').localeCompare(a.t.created ?? ''))
	);
	const L = $derived(libraryLists.lists);
	// Nothing is ticked in the Library (8 Dec 2026): one ticked before is opened again.
	$effect(() => {
		if (tasks.value.some((t) => t.done && isLibrary(t))) void untickLibrary();
	});

	// Filters: within one, any of the values; together, all of them.
	const NONE = '\u0000none';
	// The page opens with the default filter (5 Dec 2026), saved with "Make default".
	const D = () => libraryLists.defaultFilter;
	let fType = $state<string[]>([...D().types]);
	let fTheme = $state<string[]>([...D().themes]);
	let fStatus = $state<string[]>([...D().statuses]);
	let touched = false;
	$effect(() => {
		// The account's default arrives after the page opened: applied unless the filters were changed.
		const d = libraryLists.defaultFilter;
		if (!touched) ((fType = [...d.types]), (fTheme = [...d.themes]), (fStatus = [...d.statuses]));
	});
	const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
	const isDefault = $derived(same(fType, libraryLists.defaultFilter.types) && same(fTheme, libraryLists.defaultFilter.themes) && same(fStatus, libraryLists.defaultFilter.statuses));
	const hasDefault = $derived(Object.values(libraryLists.defaultFilter).some((x) => x.length));
	function setF(k: 'type' | 'theme' | 'status', v: string[]) {
		touched = true;
		if (k === 'type') fType = v;
		else if (k === 'theme') fTheme = v;
		else fStatus = v;
	}
	async function makeDefault() {
		await setDefaultFilter({ types: fType, themes: fTheme, statuses: fStatus });
		toastStore.success(fType.length + fTheme.length + fStatus.length ? 'The Library opens with this filter' : 'The Library opens with no filter');
	}
	const keep = (f: string[], v: string | undefined) => !f.length || f.includes(v || NONE);
	// Sort by any column (14 Dec 2026): a click on its heading; none = the latest added first.
	let sort = $state<ColumnSort>(loadSort('library'));
	const onSort = (k: string) => saveSort('library', (sort = nextSort(sort, k, k === 'year' ? 'desc' : 'asc')));
	const COL: Record<string, (x: Item) => unknown> = {
		type: (x) => x.m.type,
		themes: (x) => themesOf(x.m),
		title: (x) => x.t.title,
		author: (x) => x.m.author,
		year: (x) => x.m.year,
		comments: (x) => x.notes,
		origin: (x) => x.m.source,
		status: (x) => x.m.status
	};
	const filtered = $derived(
		all.filter(
			({ t, m, notes }) =>
				keep(fType, m.type) &&
				keep(fStatus, m.status) &&
				(!fTheme.length || (m.themes?.length ? m.themes.some((x) => fTheme.includes(x)) : fTheme.includes(NONE))) &&
				matchText({ ...t, description: `${m.author ?? ''} ${m.year ?? ''} ${(m.themes ?? []).join(' ')} ${m.type ?? ''} ${m.status ?? ''} ${m.source ?? ''} ${notes}` }, pageSearch.q)
		)
	);
	const items = $derived(sort && COL[sort.key] ? sortRows(filtered, COL[sort.key], sort.dir) : filtered);
	const filtering = $derived(fType.length + fTheme.length + fStatus.length > 0);

	// One pop-up at a time: [what, anchor].
	let pop = $state<{ what: string; anchor: HTMLElement } | null>(null);
	const open = (what: string) => (e: MouseEvent) => (pop = pop?.what === what ? null : { what, anchor: e.currentTarget as HTMLElement });
	const adder = (kind: ListKind) => (v: string) => addListValue(kind, v);
	let listsOpen = $state(false);

	// The first line: a new item with any field.
	// A new item's status: the first of the user's statuses (5 Dec 2026), whatever the list is.
	const firstStatus = () => libraryLists.lists.statuses[0] ?? '';
	let n = $state({ type: '', themes: [] as string[], title: '', author: '', year: '', notes: '', origin: '', status: firstStatus() });
	let statusTouched = false;
	$effect(() => {
		const s = libraryLists.lists.statuses[0] ?? '';
		if (!statusTouched) n.status = s;
	});
	async function add(e?: Event) {
		e?.preventDefault();
		const title = n.title.trim();
		if (!title) return;
		const info: LibraryInfo = {};
		if (n.type) info.type = n.type;
		if (n.themes.length) info.themes = n.themes;
		if (n.author.trim()) info.author = n.author.trim();
		if (n.year.trim()) info.year = n.year.trim();
		info.status = n.status; // '' when "Status" was chosen on purpose: none
		if (n.origin.trim()) info.source = n.origin.trim();
		await addLibraryItem(title, info, n.notes.trim());
		n = { type: n.type, themes: [], title: '', author: '', year: '', notes: '', origin: '', status: firstStatus() };
		statusTouched = false;
		toastStore.success('Added to the Library');
		(document.querySelector('.newrow input[aria-label="Title"]') as HTMLInputElement | null)?.focus();
	}
	const enter = (e: KeyboardEvent) => e.key === 'Enter' && (e.preventDefault(), add());

	function rename(t: VikunjaTask, v: string) {
		const x = v.trim();
		if (x && x !== t.title) void updateTask(t.id, { title: x });
	}
	const field = (id: number, k: 'author' | 'year') => (e: Event) => void setLibraryInfo(id, { [k]: (e.target as HTMLInputElement).value.trim() });
	const pick = (id: number, k: 'type' | 'status') => (e: Event) => void setLibraryInfo(id, { [k]: (e.target as HTMLSelectElement).value });
	const withCurrent = (list: string[], v?: string) => (v && !list.includes(v) ? [...list, v] : list);
	const themesOf = (m: LibraryInfo) => m.themes ?? [];
	const filterText = (f: string[], none: string) => f.map((x) => (x === NONE ? none : x)).join(', ');
</script>

<svelte:head>
	<title>Library — Orga</title>
</svelte:head>

<div class="lib page">
	<header class="page-head">
		<h1>Library</h1>
		<button class="btn" onclick={() => (listsOpen = true)} title="Types, themes and statuses">Lists</button>
	</header>

	<div class="filters" role="group" aria-label="Filter">
		<button class="fbtn" class:on={fType.length} onclick={open('f:type')}>Type{#if fType.length}: <b>{filterText(fType, 'none')}</b>{/if} ▾</button>
		<button class="fbtn" class:on={fTheme.length} onclick={open('f:theme')}>Theme{#if fTheme.length}: <b>{filterText(fTheme, 'none')}</b>{/if} ▾</button>
		<button class="fbtn" class:on={fStatus.length} onclick={open('f:status')}>Status{#if fStatus.length}: <b>{filterText(fStatus, 'none')}</b>{/if} ▾</button>
		{#if filtering}<button class="clear" onclick={() => ((touched = true), (fType = []), (fTheme = []), (fStatus = []))}>Clear</button>{/if}
		{#if !isDefault}
			{#if hasDefault}<button class="clear" onclick={() => ((touched = true), (fType = [...libraryLists.defaultFilter.types]), (fTheme = [...libraryLists.defaultFilter.themes]), (fStatus = [...libraryLists.defaultFilter.statuses]))}>Back to default</button>{/if}
			<button class="clear" onclick={makeDefault} title="The Library will open with this filter, on all your devices">Make default</button>
		{:else if hasDefault}<span class="dflt" title="The Library opens with this filter">Default</span>{/if}
		<span class="count">{items.length}{items.length !== all.length ? ` of ${all.length}` : ''}</span>
	</div>

	<div class="scroll" data-scroll-x>
		<div class="table" role="table" aria-label="Library">
			<div class="tr head" role="row">
				{#each [['type', 'Type'], ['themes', 'Themes'], ['title', 'Title'], ['author', 'Author'], ['year', 'Date'], ['comments', 'Comments'], ['origin', 'Origin'], ['status', 'Status']] as [k, l] (k)}<SortHead key={k} label={l} {sort} {onSort} />{/each}<span></span>
			</div>
			<form class="tr newrow" aria-label="New item" onsubmit={add}>
				<select class="cell" bind:value={n.type} aria-label="Type"><option value="">Type</option>{#each L.types as x (x)}<option>{x}</option>{/each}</select>
				<button type="button" class="cell themes" class:ph={!n.themes.length} onclick={open('new:themes')} aria-label="Themes">{n.themes.length ? n.themes.join(', ') : 'Themes'}</button>
				<input class="cell" type="text" bind:value={n.title} placeholder="Title (a book, a film…)" aria-label="Title" onkeydown={enter} />
				<input class="cell" type="text" bind:value={n.author} placeholder="Author (found if empty)" aria-label="Author" onkeydown={enter} />
				<input class="cell" type="text" bind:value={n.year} placeholder="Date" aria-label="Date" inputmode="numeric" onkeydown={enter} />
				<input class="cell" type="text" bind:value={n.notes} placeholder="Comments" aria-label="Comments" onkeydown={enter} />
				<input class="cell" type="text" bind:value={n.origin} placeholder="Origin" aria-label="Origin" onkeydown={enter} />
				<select class="cell" bind:value={n.status} onchange={() => (statusTouched = true)} aria-label="Status"><option value="">Status</option>{#each L.statuses as x (x)}<option>{x}</option>{/each}</select>
				<button class="addbtn" disabled={!n.title.trim()} aria-label="Add" title="Add (Enter)">+</button>
			</form>
			{#each items as { t, m, notes, auto } (t.id)}
				<div class="tr" role="row" class:done={/^(done|read|seen|vu|lu)$/i.test(m.status ?? '')}>
					<select class="cell" role="cell" value={m.type ?? ''} aria-label="Type of {t.title}" onchange={pick(t.id, 'type')}>
						<option value="">—</option>
						{#each withCurrent(L.types, m.type) as x (x)}<option>{x}</option>{/each}
					</select>
					<button class="cell themes" role="cell" class:ph={!themesOf(m).length} onclick={open(`th:${t.id}`)} aria-label="Themes of {t.title}" title={themesOf(m).join(', ')}>{themesOf(m).length ? themesOf(m).join(', ') : '—'}</button>
					<span class="ttl" role="cell"><input class="cell name" value={t.title} aria-label="Title" title={t.title} onchange={(e) => rename(t, (e.target as HTMLInputElement).value)} use:inlineField /></span>
					<input class="cell" role="cell" class:auto={auto.has('author')} value={m.author ?? ''} aria-label="Author of {t.title}" title={auto.has('author') ? `${m.author} (found in a catalogue)` : (m.author ?? '')} onchange={field(t.id, 'author')} use:inlineField />
					<input class="cell" role="cell" class:auto={auto.has('year')} value={m.year ?? ''} aria-label="Date of {t.title}" title={auto.has('year') ? 'Found in a catalogue' : ''} onchange={field(t.id, 'year')} use:inlineField />
					{#if notes.includes('\n')}
						<a class="cell more" role="cell" href="/task/{t.id}" title={notes}>{notes.split('\n')[0]} …</a>
					{:else}
						<input class="cell" role="cell" value={notes} aria-label="Comments on {t.title}" title={notes} onchange={(e) => setLibraryComments(t.id, (e.target as HTMLInputElement).value.trim())} use:inlineField />
					{/if}
					<!-- Origin (5 Dec 2026): filled by hand (who suggested it, where it comes from); the old "From". -->
					<input class="cell" role="cell" value={m.source ?? ''} aria-label="Origin of {t.title}" title={m.source ?? ''} onchange={(e) => setLibraryInfo(t.id, { source: (e.target as HTMLInputElement).value.trim() })} use:inlineField />
					<select class="cell" role="cell" value={m.status ?? ''} aria-label="Status of {t.title}" onchange={pick(t.id, 'status')}>
						<option value="">—</option>
						{#each withCurrent(L.statuses, m.status) as x (x)}<option>{x}</option>{/each}
					</select>
					<span class="acts" role="cell">
						<a class="ext" href="/task/{t.id}" aria-label="Open {t.title}" title="Open">›</a>
					</span>
				</div>
			{/each}
		</div>
	</div>
	{#if !items.length}<p class="empty-note">{all.length ? 'Nothing matches' : 'The Library is empty'}</p>{/if}
	{#if all.some((x) => x.auto.size)}<p class="legend"><span class="auto">Blue</span>: found in a catalogue; change it to make it yours.</p>{/if}
</div>

{#if pop}
	{#if pop.what === 'f:type'}
		<ChoicePop anchor={pop.anchor} label="Type" multi options={L.types} extra={[[NONE, 'No type']]} selected={fType} onChange={(v) => setF('type', v)} onClose={() => (pop = null)} />
	{:else if pop.what === 'f:theme'}
		<ChoicePop anchor={pop.anchor} label="Theme" multi options={L.themes} extra={[[NONE, 'No theme']]} selected={fTheme} onChange={(v) => setF('theme', v)} onClose={() => (pop = null)} />
	{:else if pop.what === 'f:status'}
		<ChoicePop anchor={pop.anchor} label="Status" multi options={L.statuses} extra={[[NONE, 'No status']]} selected={fStatus} onChange={(v) => setF('status', v)} onClose={() => (pop = null)} />
	{:else if pop.what === 'new:themes'}
		<ChoicePop anchor={pop.anchor} label="Themes" multi options={L.themes} selected={n.themes} onChange={(v) => (n.themes = v)} onAdd={adder('themes')} onClose={() => (pop = null)} />
	{:else if pop.what.startsWith('th:')}
		{@const id = Number(pop.what.slice(3))}
		{@const it = all.find((x) => x.t.id === id)}
		{#if it}
			<ChoicePop anchor={pop.anchor} label="Themes of {it.t.title}" multi options={withCurrent(L.themes)} selected={themesOf(it.m)} onChange={(v) => setLibraryInfo(id, { themes: v })} onAdd={adder('themes')} onClose={() => (pop = null)} />
		{/if}
	{/if}
{/if}
{#if listsOpen}<LibraryListsDialog onClose={() => (listsOpen = false)} />{/if}

<style>
	.lib {
		max-width: 1280px;
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin-bottom: 10px;
	}
	.fbtn {
		height: 30px;
		padding: 0 10px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		font-size: var(--fs-sm);
		color: var(--text-dim);
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.fbtn.on {
		border-color: var(--accent);
		color: var(--text);
	}
	.clear {
		font-size: var(--fs-sm);
		color: var(--text-dim);
		text-decoration: underline;
	}
	.dflt {
		font-size: var(--fs-xs);
		color: var(--text-faint);
	}
	.count {
		margin-left: auto;
		font-size: var(--fs-xs);
		color: var(--text-faint);
	}
	/* One line per item; on a narrow screen the table scrolls sideways rather than wrap. */
	.scroll {
		overflow-x: auto;
		margin: 0 -8px;
		padding: 0 8px;
		container: libtable / inline-size;
	}
	/* Narrow: the title first, and it stays in view while the rest scrolls sideways. */
	@container libtable (max-width: 700px) {
		.tr {
			grid-template-columns: 150px 104px 140px minmax(110px, 1fr) 60px minmax(120px, 1fr) 110px 104px 28px;
		}
		.tr > :nth-child(3) {
			order: -1;
			position: sticky;
			left: 0;
			z-index: 2;
			background: var(--bg);
			box-shadow: 6px 0 6px -6px rgb(0 0 0 / 0.15);
		}
		.tr:hover > :nth-child(3) {
			background: var(--bg-elevated);
		}
		.newrow > :nth-child(3) {
			background: var(--bg);
		}
	}
	.table {
		min-width: 1080px;
	}
	.tr {
		display: grid;
		grid-template-columns: 112px 150px minmax(170px, 2fr) minmax(120px, 1.1fr) 64px minmax(130px, 1.4fr) minmax(100px, 0.9fr) 112px 28px;
		align-items: center;
		column-gap: 6px;
		min-height: 36px;
		border-bottom: 1px solid var(--border);
	}
	.tr:not(.head):hover {
		background: var(--bg-elevated);
	}
	.head {
		position: sticky;
		top: 0;
		z-index: 3;
		background: var(--bg);
		font-size: var(--fs-xs);
		font-weight: 500;
		color: var(--text-dim);
		min-height: 30px;
	}
	.head > span {
		padding: 0 6px;
	}
	.cell {
		width: 100%;
		min-width: 0;
		box-sizing: border-box;
		height: 30px;
		padding: 0 6px;
		border: 1px solid transparent;
		border-radius: calc(var(--radius) - 2px);
		background: transparent;
		color: var(--text);
		font: inherit;
		font-size: var(--fs-sm);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		text-align: left;
	}
	.cell:hover {
		border-color: var(--border);
	}
	.cell:focus {
		border-color: var(--accent);
		background: var(--bg);
		outline: none;
	}
	select.cell {
		appearance: none;
		cursor: pointer;
	}
	.themes {
		display: block;
		line-height: 28px;
		color: var(--text-dim);
	}
	.ph {
		color: var(--text-faint);
	}
	.name {
		font-weight: 500;
	}
	.ttl {
		min-width: 0;
	}
	/* Found in a catalogue, not changed yet (5 Dec 2026). */
	.auto {
		color: #1e6fd9;
		font-style: italic;
	}
	:global([data-theme='black']) .auto {
		color: #7fb2ff;
	}
	.more {
		display: block;
		line-height: 28px;
		color: var(--text-dim);
		text-decoration: none;
	}
	.newrow {
		background: color-mix(in srgb, var(--accent) 4%, transparent);
	}
	.newrow .cell {
		border-color: var(--border);
		background: var(--bg);
	}
	.newrow .cell::placeholder,
	.newrow select.cell:invalid {
		color: var(--text-faint);
	}
	.addbtn {
		width: 30px;
		height: 30px;
		border-radius: 50%;
		background: var(--accent);
		color: #fff;
		font-size: 18px;
		line-height: 1;
		justify-self: center;
	}
	.addbtn:disabled {
		opacity: 0.35;
	}
	.acts {
		display: flex;
		gap: 2px;
		justify-content: flex-end;
	}
	.ext {
		width: 22px;
		height: 26px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--text-faint);
		text-decoration: none;
		border-radius: var(--radius);
	}
	.ext:hover {
		color: var(--text);
		background: var(--bg);
	}
	.done .name,
	.done .cell {
		color: var(--text-faint);
	}
	.legend {
		font-size: var(--fs-xs);
		color: var(--text-faint);
		margin-top: 8px;
	}
</style>
