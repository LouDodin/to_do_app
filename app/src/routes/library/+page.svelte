<script lang="ts">
	// The Library (30 Nov 2026, Lou: books, films, series noted fast instead of in a spreadsheet):
	// a table of everything with the book (library label). Type, author, topic (and, for a person,
	// their main works) are filled each night by the PC from free catalogues; who suggested it and
	// the status are yours. Click a title to open it; the search box at the top filters the table.
	import { liveState } from '$lib/db/live.svelte';
	import { db } from '$lib/db/schema';
	import { pageSearch } from '$lib/stores/pageSearch.svelte';
	import { matchText } from '$lib/utils/selfFilter';
	import { isLibrary, addLibraryItem, setLibraryInfo } from '$lib/actions/library';
	import { completeTask, updateTask } from '$lib/actions/tasks';
	import { taskMeta, LIBRARY_STATUSES, LIBRARY_TYPES, type LibraryInfo } from '$lib/utils/taskMeta';
	import { toastStore } from '$lib/stores/toast.svelte';
	import type { VikunjaTask } from '$lib/types';

	const tasks = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const items = $derived(
		tasks.value
			.filter((t) => isLibrary(t) && !(t.done && t.labels?.some((l) => l.title === 'ctx:abandoned')))
			.map((t) => ({ t, m: (taskMeta(t).library ?? {}) as LibraryInfo }))
			.filter(({ t, m }) => matchText({ ...t, description: `${m.author ?? ''} ${m.topic ?? ''} ${m.source ?? ''} ${m.type ?? ''} ${m.works ?? ''}` }, pageSearch.q))
			.sort((a, b) => (b.t.created ?? '').localeCompare(a.t.created ?? ''))
	);
	let type = $state('');
	let status = $state('');
	const types = $derived([...new Set(items.map((x) => x.m.type).filter(Boolean))].sort() as string[]);
	const shownItems = $derived(items.filter((x) => (!type || x.m.type === type) && (!status || (status === '—' ? !x.m.status : x.m.status === status))));

	let draft = $state('');
	let from = $state('');
	async function add(e: SubmitEvent) {
		e.preventDefault();
		const t = draft.trim();
		if (!t) return;
		await addLibraryItem(t, from.trim() ? { source: from.trim() } : {});
		draft = '';
		toastStore.success('Added to the Library');
	}
	function setStatus(id: number, s: string) {
		void setLibraryInfo(id, { status: s });
	}
	// Every cell changes right here (1 Dec 2026, Lou): the title, type, author, topic, who
	// suggested it; › opens the item.
	function rename(t: VikunjaTask, v: string) {
		const x = v.trim();
		if (x && x !== t.title) void updateTask(t.id, { title: x });
	}
	const field = (id: number, k: keyof LibraryInfo) => (e: Event) => void setLibraryInfo(id, { [k]: (e.target as HTMLInputElement).value.trim() });
	const blurOnEnter = (e: KeyboardEvent) => e.key === 'Enter' && (e.target as HTMLInputElement).blur();
</script>

<svelte:head>
	<title>Library — Tasks</title>
</svelte:head>

<div class="lib page">
	<h1>Library</h1>
	<form class="add" onsubmit={add}>
		<input type="text" bind:value={draft} placeholder="A book, film, series, author…" aria-label="Add to the Library" enterkeyhint="done" />
		<input type="text" class="from" bind:value={from} placeholder="Suggested by" aria-label="Suggested by" />
		<button class="btn btn-primary" disabled={!draft.trim()}>Add</button>
	</form>
	{#if items.length}
		<div class="chips" role="group" aria-label="Type">
			<button class="opt" class:on={!type} onclick={() => (type = '')}>All</button>
			{#each types as x (x)}<button class="opt" class:on={type === x} onclick={() => (type = type === x ? '' : x)}>{x}</button>{/each}
			<span class="sep"></span>
			{#each ['—', ...LIBRARY_STATUSES] as x (x)}<button class="opt" class:on={status === x} onclick={() => (status = status === x ? '' : x)}>{x === '—' ? 'No status' : x}</button>{/each}
		</div>
	{/if}
	<div class="table" role="table" aria-label="Library">
		<div class="tr head" role="row">
			<span role="columnheader">Type</span><span role="columnheader">Title</span><span role="columnheader">Author</span><span role="columnheader">Topic</span><span role="columnheader">From</span><span role="columnheader">Status</span>
		</div>
		{#each shownItems as { t, m } (t.id)}
			<div class="tr" role="row" class:done={t.done || m.status === 'Done'}>
				<span class="type" role="cell">
					<select class="cell" value={m.type ?? ''} aria-label="Type of {t.title}" onchange={field(t.id, 'type')}>
						<option value="">{m.checked ? '?' : '…'}</option>
						{#each LIBRARY_TYPES as x (x)}<option>{x}</option>{/each}
					</select>
				</span>
				<span class="ttl" role="cell">
					<input class="cell name" value={t.title} aria-label="Title" onchange={(e) => rename(t, (e.target as HTMLInputElement).value)} onkeydown={blurOnEnter} /><a class="ext" href="/task/{t.id}" aria-label="Open {t.title}" title="Open">›</a>{#if m.title && m.title.toLowerCase() !== t.title.toLowerCase()} <span class="faint">({m.title})</span>{/if}{#if m.year} <span class="faint">{m.year}</span>{/if}{#if m.link} <a class="ext" href={m.link} target="_blank" rel="noopener noreferrer" aria-label="Catalogue page">↗</a>{/if}
					{#if m.works}<span class="works">Main works: {m.works}</span>{/if}
				</span>
				<span role="cell" data-l="Author"><input class="cell" value={m.author ?? ''} aria-label="Author of {t.title}" onchange={field(t.id, 'author')} onkeydown={blurOnEnter} /></span>
				<span role="cell" data-l="Topic"><input class="cell" value={m.topic ?? ''} aria-label="Topic of {t.title}" onchange={field(t.id, 'topic')} onkeydown={blurOnEnter} /></span>
				<span role="cell" data-l="From"><input class="cell" value={m.source ?? ''} aria-label="Suggested by, for {t.title}" onchange={field(t.id, 'source')} onkeydown={blurOnEnter} /></span>
				<span role="cell" class="st">
					<select value={m.status ?? ''} aria-label="Status of {t.title}" onchange={(e) => setStatus(t.id, (e.target as HTMLSelectElement).value)}>
						<option value="">—</option>
						{#each LIBRARY_STATUSES as x (x)}<option>{x}</option>{/each}
					</select>
					{#if !t.done}<button class="x" title="Take it off the Library (completed)" aria-label="Complete {t.title}" onclick={() => completeTask(t.id, true)}>✓</button>{/if}
				</span>
			</div>
		{/each}
	</div>
	{#if !shownItems.length}<p class="empty">{items.length ? 'Nothing matches' : 'Empty'}</p>{/if}
</div>

<style>
	.lib {
		max-width: 1180px;
		container: lib / inline-size;
	}
	h1 {
		font-size: var(--fs-xl);
		margin: 0 0 16px;
		letter-spacing: -0.01em;
	}
	.add {
		display: flex;
		gap: 8px;
		margin-bottom: 14px;
		flex-wrap: wrap;
	}
	.add input {
		font: inherit;
		flex: 1 1 260px;
		padding: 8px 12px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
	}
	.add .from {
		flex: 0 1 180px;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 12px;
		align-items: center;
	}
	.sep {
		width: 1px;
		height: 18px;
		background: var(--border);
		margin: 0 4px;
	}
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
	.tr {
		display: grid;
		grid-template-columns: 90px minmax(200px, 2.2fr) 1.2fr 1.2fr 0.9fr 150px;
		gap: 12px;
		align-items: start;
		padding: 9px 4px;
		border-bottom: 1px solid var(--border);
		font-size: var(--fs-sm);
	}
	.tr.head {
		position: sticky;
		top: 0;
		background: var(--bg);
		z-index: 2;
		color: var(--text-dim);
		font-size: var(--fs-xs);
		font-weight: 500;
		padding-top: 6px;
		padding-bottom: 6px;
	}
	.tr.done .ttl a:first-child {
		color: var(--text-dim);
	}
	.type {
		color: var(--text-dim);
	}
	.ttl {
		display: flex;
		flex-wrap: wrap;
		gap: 0 4px;
		align-items: baseline;
		overflow-wrap: anywhere;
	}
	.ttl a {
		color: var(--text);
		font-size: var(--fs-md, 15px);
		text-decoration: none;
	}
	.ttl a:hover {
		text-decoration: underline;
	}
	.ttl a.ext {
		color: var(--text-dim);
		font-size: var(--fs-sm);
	}
	.faint {
		color: var(--text-faint);
	}
	.works {
		flex-basis: 100%;
		color: var(--text-dim);
		font-size: var(--fs-xs);
	}
	.st {
		display: flex;
		gap: 6px;
		align-items: center;
	}
	select {
		font: inherit;
		font-size: var(--fs-sm);
		padding: 3px 6px;
		border: 1px solid var(--border);
		border-radius: 6px;
		background: var(--bg);
		color: var(--text);
		min-width: 0;
		flex: 1;
	}
	.x {
		color: var(--text-faint);
		padding: 2px 4px;
	}
	.x:hover {
		color: var(--accent);
	}
	.empty {
		color: var(--text-faint);
	}
	/* Phone, or a narrow window: one card per item. */
	@container lib (max-width: 720px) {
		.tr.head {
			display: none;
		}
		.tr {
			grid-template-columns: 1fr auto;
			gap: 4px 10px;
		}
		.type {
			grid-column: 1 / -1;
			font-size: var(--fs-xs);
		}
		.ttl {
			grid-column: 1;
		}
		.st {
			grid-column: 2;
			grid-row: 2;
		}
		[data-l] {
			grid-column: 1 / -1;
			color: var(--text-dim);
		}
		[data-l]::before {
			content: attr(data-l) ': ';
			color: var(--text-faint);
		}
	}
	/* Cells that look like text until pointed at or edited. */
	.cell {
		font: inherit;
		color: inherit;
		width: 100%;
		min-width: 0;
		background: transparent;
		border: 1px solid transparent;
		border-radius: 6px;
		padding: 2px 5px;
		margin-left: -6px;
	}
	select.cell {
		flex: none;
		-webkit-appearance: none;
		appearance: none;
		cursor: pointer;
	}
	.cell:hover {
		border-color: var(--border);
	}
	.cell:focus {
		border-color: var(--accent);
		outline: none;
		background: var(--bg);
	}
	.cell.name {
		flex: 1 1 140px;
		font-size: var(--fs-md, 15px);
	}
</style>
