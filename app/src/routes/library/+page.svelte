<script lang="ts">
	// The Library (30 Nov 2026; reworked 5 Dec 2026, Lou): books, films, series… one line each:
	// Type, Themes, Title, Author, Date, Comments, Status. Type, themes and status come from the
	// account's own lists ("Lists": add or remove a value; removing it empties it everywhere). Filter
	// by type, theme and status, alone or together. The first line adds an item with any of the
	// fields; its author and year are then looked up in free catalogues and shown in another colour
	// until changed. Every cell changes right here; › opens the item.
	import { liveState } from '$lib/db/live.svelte';
	import { db } from '$lib/db/schema';
	import { pageSearch } from '$lib/stores/pageSearch.svelte';
	import { inlineField } from '$lib/actions/inlineField';
	import { matchText } from '$lib/utils/selfFilter';
	import { isLibrary, addLibraryItem, setLibraryInfo, setLibraryComments } from '$lib/actions/library';
	import { completeTask, updateTask } from '$lib/actions/tasks';
	import { parseTaskDescription, type LibraryInfo } from '$lib/utils/taskMeta';
	import { libraryLists, addListValue, type ListKind } from '$lib/stores/libraryLists.svelte';
	import { toastStore } from '$lib/stores/toast.svelte';
	import ChoicePop from '$lib/components/ChoicePop.svelte';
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

	// Filters: within one, any of the values; together, all of them.
	const NONE = '\u0000none';
	let fType = $state<string[]>([]);
	let fTheme = $state<string[]>([]);
	let fStatus = $state<string[]>([]);
	const keep = (f: string[], v: string | undefined) => !f.length || f.includes(v || NONE);
	const items = $derived(
		all.filter(
			({ t, m, notes }) =>
				keep(fType, m.type) &&
				keep(fStatus, m.status) &&
				(!fTheme.length || (m.themes?.length ? m.themes.some((x) => fTheme.includes(x)) : fTheme.includes(NONE))) &&
				matchText({ ...t, description: `${m.author ?? ''} ${m.year ?? ''} ${(m.themes ?? []).join(' ')} ${m.type ?? ''} ${m.status ?? ''} ${notes}` }, pageSearch.q)
		)
	);
	const filtering = $derived(fType.length + fTheme.length + fStatus.length > 0);

	// One pop-up at a time: [what, anchor].
	let pop = $state<{ what: string; anchor: HTMLElement } | null>(null);
	const open = (what: string) => (e: MouseEvent) => (pop = pop?.what === what ? null : { what, anchor: e.currentTarget as HTMLElement });
	const adder = (kind: ListKind) => (v: string) => addListValue(kind, v);
	let listsOpen = $state(false);

	// The first line: a new item with any field.
	let n = $state({ type: '', themes: [] as string[], title: '', author: '', year: '', notes: '', status: '' });
	async function add(e?: Event) {
		e?.preventDefault();
		const title = n.title.trim();
		if (!title) return;
		const info: LibraryInfo = {};
		if (n.type) info.type = n.type;
		if (n.themes.length) info.themes = n.themes;
		if (n.author.trim()) info.author = n.author.trim();
		if (n.year.trim()) info.year = n.year.trim();
		if (n.status) info.status = n.status;
		await addLibraryItem(title, info, n.notes.trim());
		n = { type: n.type, themes: [], title: '', author: '', year: '', notes: '', status: n.status };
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
	<title>Library — Tasks</title>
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
		{#if filtering}<button class="clear" onclick={() => ((fType = []), (fTheme = []), (fStatus = []))}>Clear</button>{/if}
		<span class="count">{items.length}{items.length !== all.length ? ` of ${all.length}` : ''}</span>
	</div>

	<div class="scroll" data-scroll-x>
		<div class="table" role="table" aria-label="Library">
			<div class="tr head" role="row">
				<span role="columnheader">Type</span><span role="columnheader">Themes</span><span role="columnheader">Title</span><span role="columnheader">Author</span><span role="columnheader">Date</span><span role="columnheader">Comments</span><span role="columnheader">Status</span><span></span>
			</div>
			<form class="tr newrow" role="row" aria-label="New item" onsubmit={add}>
				<select class="cell" bind:value={n.type} aria-label="Type"><option value="">Type</option>{#each L.types as x (x)}<option>{x}</option>{/each}</select>
				<button type="button" class="cell themes" class:ph={!n.themes.length} onclick={open('new:themes')} aria-label="Themes">{n.themes.length ? n.themes.join(', ') : 'Themes'}</button>
				<input class="cell" type="text" bind:value={n.title} placeholder="Title (a book, a film…)" aria-label="Title" onkeydown={enter} />
				<input class="cell" type="text" bind:value={n.author} placeholder="Author (found if empty)" aria-label="Author" onkeydown={enter} />
				<input class="cell" type="text" bind:value={n.year} placeholder="Date" aria-label="Date" inputmode="numeric" onkeydown={enter} />
				<input class="cell" type="text" bind:value={n.notes} placeholder="Comments" aria-label="Comments" onkeydown={enter} />
				<select class="cell" bind:value={n.status} aria-label="Status"><option value="">Status</option>{#each L.statuses as x (x)}<option>{x}</option>{/each}</select>
				<button class="addbtn" disabled={!n.title.trim()} aria-label="Add" title="Add (Enter)">+</button>
			</form>
			{#each items as { t, m, notes, auto } (t.id)}
				<div class="tr" role="row" class:done={t.done || /^(done|read|seen|vu|lu)$/i.test(m.status ?? '')}>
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
					<select class="cell" role="cell" value={m.status ?? ''} aria-label="Status of {t.title}" onchange={pick(t.id, 'status')}>
						<option value="">—</option>
						{#each withCurrent(L.statuses, m.status) as x (x)}<option>{x}</option>{/each}
					</select>
					<span class="acts" role="cell">
						<a class="ext" href="/task/{t.id}" aria-label="Open {t.title}" title="Open">›</a>
						{#if !t.done}<button class="x" title="Take it off the Library (completed)" aria-label="Complete {t.title}" onclick={() => completeTask(t.id, true)}>✓</button>{/if}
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
		<ChoicePop anchor={pop.anchor} label="Type" multi options={L.types} extra={[[NONE, 'No type']]} selected={fType} onChange={(v) => (fType = v)} onClose={() => (pop = null)} />
	{:else if pop.what === 'f:theme'}
		<ChoicePop anchor={pop.anchor} label="Theme" multi options={L.themes} extra={[[NONE, 'No theme']]} selected={fTheme} onChange={(v) => (fTheme = v)} onClose={() => (pop = null)} />
	{:else if pop.what === 'f:status'}
		<ChoicePop anchor={pop.anchor} label="Status" multi options={L.statuses} extra={[[NONE, 'No status']]} selected={fStatus} onChange={(v) => (fStatus = v)} onClose={() => (pop = null)} />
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
			grid-template-columns: 150px 104px 140px minmax(110px, 1fr) 60px minmax(120px, 1fr) 104px 48px;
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
		min-width: 960px;
	}
	.tr {
		display: grid;
		grid-template-columns: 112px 150px minmax(170px, 2fr) minmax(120px, 1.1fr) 64px minmax(130px, 1.4fr) 112px 48px;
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
	.ext,
	.x {
		width: 22px;
		height: 26px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--text-faint);
		text-decoration: none;
		border-radius: var(--radius);
	}
	.ext:hover,
	.x:hover {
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
