<script lang="ts">
	// The Bibliography (7 Dec 2026, Lou): every article in one table, like the Library: Topics, Title,
	// Authors, Year, Journal, Found (the day it entered the bibliography), Status. Filter by topic,
	// status and source, alone or together. Above the table:
	//  - the article of the day: the best article not read yet for what the user works on now;
	//  - Ask: type a subject, get the best articles of the database; when none fits, search the
	//    literature (OpenAlex) and add what is worth it, or leave the subject to the night watch;
	//  - tick articles and export their BibTeX (.bib) for PLMlatex/Overleaf.
	// The topics, focus and statuses are each account's own (Settings), so anyone can use the page.
	import { onMount } from 'svelte';
	import { liveState } from '$lib/db/live.svelte';
	import { db } from '$lib/db/schema';
	import { pageSearch } from '$lib/stores/pageSearch.svelte';
	import { inlineField } from '$lib/actions/inlineField';
	import { matchText } from '$lib/utils/selfFilter';
	import { isPaper, toPaper, addPaper, setPaperInfo, setPaperTitle, setPaperNotes, searchOutside, dailyWatch } from '$lib/actions/bibliography';
	import { bib, changeBib, loadBibliography } from '$lib/stores/bibliography.svelte';
	import { topicsOf, rank, goodEnough, articleOfTheDay, toBibtex, sameArticle, UNREAD, CLAUDE_STATES, claudeChoices, pdfNeeded, type Paper, type Found, type Ranked } from '$lib/utils/bibliography';
	import { toastStore } from '$lib/stores/toast.svelte';
	import ChoicePop from '$lib/components/ChoicePop.svelte';
	import SortHead from '$lib/components/SortHead.svelte';
	import { sortRows, nextSort, loadSort, saveSort, type ColumnSort } from '$lib/utils/columnSort';
	import BibliographySettings from '$lib/components/BibliographySettings.svelte';
	import type { VikunjaTask } from '$lib/types';
	import { morningDays } from '$lib/stores/morning.svelte';
	import { today as localToday } from '$lib/utils/projectMeta';

	const tasks = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const S = $derived(bib.s);
	type Row = Paper & { topics: string[]; source: string };
	const all = $derived(
		tasks.value
			.filter((t) => isPaper(t) && !(t.done && t.labels?.some((l) => l.title === 'ctx:abandoned')))
			.map((t): Row => {
				const p = toPaper(t);
				return { ...p, topics: topicsOf(p, S.topics), source: (p.m.source ?? '').split(/[,:]/)[0].trim() || '—' };
			})
	);
	const sources = $derived([...new Set(all.map((r) => r.source))].sort());
	// The properties of an article shown for editing (Obsidian name in the label); the Mac copies them to the note.
	const PROPS: [string, string, string][] = [
		['year', 'Year', 'text'], ['journal', 'Journal', 'text'], ['doi', 'DOI', 'text'], ['found', 'Adding date', 'date'],
		['read_on', 'Reading date', 'date'], ['origin', 'Source', 'text'], ['priority', 'Priority', 'text'],
		['description', 'Description', 'wide'], ['comment', 'Comments', 'wide']
	];
	// Tags: Lou's own, set here and copied to the Obsidian notes every night by the Mac (14 Dec 2026).
	const allTags = $derived([...new Set(all.flatMap((r) => r.m.tags ?? []))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));
	let fTag = $state<string[]>([]);
	// The paper pipeline (Lou, 15 Dec 2026): the Claude column (Lou sets "To prepare" and "Reviewed by Lou", the Mac
	// the rest) and the PDF status ("Needed": no legal copy found, get it by hand). Both filters stay on this device.
	let fClaude = $state<string[]>([]);
	let fPdf = $state(false);
	const setClaude = (id: number, v: string) => setPaperInfo(id, { claude: v, claude_date: v ? new Date().toISOString().slice(0, 10) : '' });

	// ---------------------------------------------------------------- filters
	const NONE = '\u0000none';
	let fTopic = $state<string[]>([...bib.s.filter.topics]);
	let fStatus = $state<string[]>([...bib.s.filter.statuses]);
	let fSource = $state<string[]>([...bib.s.filter.sources]);
	let touched = false;
	$effect(() => {
		const f = bib.s.filter;
		if (!touched) ((fTopic = [...f.topics]), (fStatus = [...f.statuses]), (fSource = [...f.sources]));
	});
	const setF = (k: 'topic' | 'status' | 'source', v: string[]) => {
		touched = true;
		if (k === 'topic') fTopic = v;
		else if (k === 'status') fStatus = v;
		else fSource = v;
	};
	// Sort by any column (14 Dec 2026): a click on its heading; none = newest found first.
	let sort = $state<ColumnSort>(loadSort('bibliography'));
	const DATES = ['year', 'found'];
	const onSort = (k: string) => saveSort('bibliography', (sort = nextSort(sort, k, DATES.includes(k) ? 'desc' : 'asc')));
	const COL: Record<string, (r: Row) => unknown> = {
		topics: (r) => r.topics,
		title: (r) => r.title,
		authors: (r) => r.m.authors,
		year: (r) => r.m.year,
		journal: (r) => r.m.journal,
		found: (r) => r.m.found,
		status: (r) => r.m.status,
		claude: (r) => r.m.claude,
		tags: (r) => r.m.tags
	};
	const keep = (f: string[], v: string | undefined) => !f.length || f.includes(v || NONE);
	const items = $derived.by(() => {
		const shown = all
			.filter(
				(r) =>
					keep(fStatus, r.m.status) &&
					keep(fClaude, r.m.claude) &&
					(!fPdf || pdfNeeded(r.m)) &&
					keep(fSource, r.source) &&
					(!fTag.length || (r.m.tags?.length ? r.m.tags.some((x) => fTag.includes(x)) : fTag.includes(NONE))) &&
					(!fTopic.length || (r.topics.length ? r.topics.some((x) => fTopic.includes(x)) : fTopic.includes(NONE))) &&
					matchText({ title: r.title, description: `${r.m.authors ?? ''} ${r.m.year ?? ''} ${r.m.journal ?? ''} ${r.topics.join(' ')} ${(r.m.tags ?? []).join(' ')} ${r.m.doi ?? ''} ${r.notes}` } as VikunjaTask, pageSearch.q)
			)
			.sort((a, b) => (b.m.found ?? '').localeCompare(a.m.found ?? '') || b.id - a.id);
		return sort && COL[sort.key] ? sortRows(shown, COL[sort.key], sort.dir) : shown;
	});
	const filtering = $derived(fTopic.length + fStatus.length + fSource.length + fTag.length + fClaude.length + (fPdf ? 1 : 0) > 0);
	const filterText = (f: string[], none: string) => f.map((x) => (x === NONE ? none : x)).join(', ');
	async function makeDefault() {
		await changeBib((s) => ({ ...s, filter: { topics: fTopic, statuses: fStatus, sources: fSource } }));
		toastStore.success('The Bibliography opens with this filter');
	}

	// ---------------------------------------------------------------- selection and export
	let chosen = $state<Set<number>>(new Set());
	const toggle = (id: number) => {
		const n = new Set(chosen);
		if (n.has(id)) n.delete(id);
		else n.add(id);
		chosen = n;
	};
	const allChosen = $derived(items.length > 0 && items.every((r) => chosen.has(r.id)));
	const chooseAll = () => (chosen = allChosen ? new Set() : new Set(items.map((r) => r.id)));
	function exportBib(copy = false) {
		const list = chosen.size ? all.filter((r) => chosen.has(r.id)) : items;
		const text = `% ${list.length} article${list.length > 1 ? 's' : ''}, exported from Orga > Bibliography on ${new Date().toISOString().slice(0, 10)}\n\n${toBibtex(list)}`;
		if (copy) {
			void navigator.clipboard.writeText(text).then(() => toastStore.success(`BibTeX of ${list.length} article${list.length > 1 ? 's' : ''} copied`));
			return;
		}
		const a = document.createElement('a');
		a.href = URL.createObjectURL(new Blob([text], { type: 'application/x-bibtex' }));
		a.download = `references_${new Date().toISOString().slice(2, 10).replace(/-/g, '')}.bib`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 2000);
		toastStore.success(`${list.length} article${list.length > 1 ? 's' : ''} exported`);
	}

	// ---------------------------------------------------------------- the article of the day
	const today = () => new Date().toISOString().slice(0, 10);
	// One article of the day (9 Dec 2026): the Mac's pick of the night (also on the Morning page), when it is in
	// the bibliography; the page's own choice only when the Mac chose none today.
	const mornings = morningDays();
	const macPick = $derived.by(() => {
		const d = mornings.value[0];
		const a = d?.data?.article;
		if (!a || d.day !== localToday()) return null;
		const p = all.find((r) => (a.task_id && r.id === a.task_id) || sameArticle(r, { title: a.title, m: {} }));
		return p ? ({ p, score: 0, hits: p.topics } as Ranked) : null;
	});
	const daily = $derived(macPick ?? articleOfTheDay(all, S.focus, S.topics, today(), S.recent.slice(1)));
	let lastDaily = '';
	$effect(() => {
		const id = daily?.p.m.id ?? (daily ? String(daily.p.id) : '');
		if (id && id !== lastDaily && bib.loaded && S.recent[0] !== id) {
			lastDaily = id;
			void changeBib((s) => ({ ...s, recent: [id, ...s.recent.filter((x) => x !== id)].slice(0, 14) }));
		}
	});

	// ---------------------------------------------------------------- Ask
	let ask = $state('');
	let asked = $state('');
	const answers = $derived<Ranked[]>(asked ? rank(asked, all).slice(0, 6) : []);
	const fits = $derived(goodEnough(answers[0], asked));
	let outside = $state<{ f: Found; have: Paper | undefined }[] | null>(null);
	let searching = $state(false);
	async function doAsk(e?: Event) {
		e?.preventDefault();
		asked = ask.trim();
		outside = null;
		if (asked && /^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\//i.test(asked)) return void searchLiterature();
		if (asked && !goodEnough(rank(asked, all)[0], asked)) void searchLiterature();
	}
	async function searchLiterature() {
		if (!asked) return;
		searching = true;
		try {
			outside = (await searchOutside(asked, all, { perPage: 8 })).slice(0, 8);
		} catch {
			outside = [];
			toastStore.error('The literature search did not answer (offline?)');
		} finally {
			searching = false;
		}
	}
	async function take(f: Found, status?: string) {
		await addPaper(f.title, { ...f.m, status: status ?? S.statuses[1] ?? 'To read', why: f.m.why ?? `Asked: "${asked}"` });
		toastStore.success('Added to the Bibliography');
		outside = outside?.map((x) => (x.f === f ? { ...x, have: { id: 0, title: f.title, m: f.m, notes: '', done: false } } : x)) ?? null;
	}
	async function leaveToWatch() {
		const q = asked;
		await changeBib((s) => ({ ...s, requests: [...s.requests.filter((r) => r.q !== q), { q, on: today() }] }));
		toastStore.success('The night watch will search this subject');
	}

	// ---------------------------------------------------------------- rows
	let open = $state<number | null>(null);
	let pop = $state<{ what: string; anchor: HTMLElement } | null>(null);
	const openPop = (what: string) => (e: MouseEvent) => (pop = pop?.what === what ? null : { what, anchor: e.currentTarget as HTMLElement });
	const withCurrent = (list: string[], v?: string) => (v && !list.includes(v) ? [...list, v] : list);
	const short = (a?: string) => {
		const l = (a ?? '').split(';').map((x) => x.split(',')[0].trim()).filter(Boolean);
		return l.length > 2 ? `${l[0]} et al.` : l.join(' & ');
	};
	const link = (m: Paper['m']) => (m.doi ? `https://doi.org/${m.doi}` : m.url);
	let newTitle = $state('');
	async function addByHand(e: Event) {
		e.preventDefault();
		const t = newTitle.trim();
		if (!t) return;
		if (/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\//i.test(t)) {
			const r = await searchOutside(t, all).catch(() => []);
			if (r[0]?.have) return toastStore.success('Already in the Bibliography');
			if (r[0]) await addPaper(r[0].f.title, { ...r[0].f.m, status: S.statuses[1], source: 'DOI' });
			else await addPaper(t, { doi: t.replace(/^.*?(10\.)/, '$1') });
		} else await addPaper(t, {});
		newTitle = '';
		toastStore.success('Added to the Bibliography');
	}

	let settingsOpen = $state(false);
	let watchNote = $state('');
	onMount(() => {
		void loadBibliography().then(async () => {
			if (!bib.s.topics.length) return;
			const n = await dailyWatch(all).catch(() => 0);
			if (n) watchNote = `Today's watch added ${n} new article${n > 1 ? 's' : ''} (status "Suggested").`;
		});
	});
</script>

<svelte:head>
	<title>Bibliography — Orga</title>
</svelte:head>

<div class="bib page">
	<header class="page-head">
		<h1>Bibliography</h1>
		<div class="head-acts">
			<button class="btn btn-outline" onclick={() => exportBib()} title={chosen.size ? 'BibTeX of the ticked articles' : 'BibTeX of the articles shown'}>Export .bib{chosen.size ? ` (${chosen.size})` : ''}</button>
			<button class="btn" onclick={() => exportBib(true)} title="Copy the BibTeX, to paste in references.bib">Copy BibTeX</button>
			<button class="btn" onclick={() => (settingsOpen = true)} title="Topics, focus, statuses, daily watch">Settings</button>
		</div>
	</header>

	{#if !S.topics.length && !all.length}
		<div class="intro">
			<p><b>Your bibliography in one table.</b> Say what you follow in <button class="lnk" onclick={() => (settingsOpen = true)}>Settings</button> (a few topics with keywords, and what you work on now): each day the page then proposes the best article for it, watches for new ones, and answers your questions.</p>
		</div>
	{/if}

	<div class="top">
		<section class="card daily" aria-label="Article of the day">
			<h2 class="section-title">Article of the day</h2>
			{#if daily}
				{@const d = daily.p}
				<p class="dt"><button class="lnk strong" onclick={() => (open = open === d.id ? null : d.id)}>{d.title}</button></p>
				<p class="meta">{short(d.m.authors)}{d.m.year ? ` · ${d.m.year}` : ''}{d.m.journal ? ` · ${d.m.journal}` : ''}</p>
				<p class="why">{macPick ? 'Chosen tonight by the Mac (also on the Morning page)' : `For ${S.focus ? 'what you work on now' : 'your topics'}`}{daily.hits.length ? `: ${daily.hits.slice(0, 6).join(', ')}` : ''}{d.m.why ? ` · ${d.m.why}` : ''}</p>
				<div class="acts">
					{#if link(d.m)}<a class="btn btn-outline" href={link(d.m)} target="_blank" rel="noopener">Open</a>{/if}
					<button class="btn" onclick={() => setPaperInfo(d.id, { status: 'Reading' })}>Reading</button>
					<button class="btn" onclick={() => setPaperInfo(d.id, { status: 'Read' })}>Read</button>
					<button class="btn" onclick={() => setPaperInfo(d.id, { status: 'Skipped' })} title="Not for me: another one">Skip</button>
				</div>
			{:else}
				<p class="meta">{S.focus || S.topics.length ? 'Nothing unread fits yet.' : 'Write what you work on now in Settings.'}</p>
			{/if}
			{#if watchNote}<p class="note">{watchNote}</p>{/if}
		</section>

		<section class="card ask" aria-label="Ask">
			<h2 class="section-title">Ask</h2>
			<form onsubmit={doAsk} class="askrow">
				<input type="search" bind:value={ask} placeholder="A subject, a question, or a DOI" aria-label="What are you looking for?" />
				<button class="btn btn-primary" disabled={!ask.trim()}>Find</button>
			</form>
			{#if asked}
				{#if answers.length}
					<ol class="answers">
						{#each answers as r, i (r.p.id)}
							<li class:best={i === 0 && fits}>
								<button class="lnk" onclick={() => (open = open === r.p.id ? null : r.p.id)}>{r.p.title}</button>
								<span class="meta">{short(r.p.m.authors)}{r.p.m.year ? ` · ${r.p.m.year}` : ''} · {r.p.m.status ?? '—'}</span>
							</li>
						{/each}
					</ol>
				{/if}
				{#if !fits}<p class="meta">{answers.length ? 'Nothing in your bibliography fits well.' : 'Nothing in your bibliography about this.'}{#if !outside && !searching}<button class="lnk" onclick={searchLiterature}>Search the literature</button>{/if}</p>{:else if !outside && !searching}<p class="meta"><button class="lnk" onclick={searchLiterature}>Search the literature too</button></p>{/if}
				{#if searching}<p class="meta">Searching OpenAlex…</p>{/if}
				{#if outside}
					{#if outside.length}
						<p class="meta sub">In the literature (OpenAlex):</p>
						<ul class="outside">
							{#each outside as { f, have } (f.m.id)}
								<li>
									<a href={f.m.url} target="_blank" rel="noopener">{f.title}</a>
									<span class="meta">{short(f.m.authors)}{f.m.year ? ` · ${f.m.year}` : ''}{f.m.journal ? ` · ${f.m.journal}` : ''}</span>
									{#if have}<span class="have">in your bibliography</span>{:else}<span class="mini"><button class="lnk" onclick={() => take(f)}>Add</button> · <button class="lnk" onclick={() => take(f, 'Suggested')}>Add as suggested</button></span>{/if}
								</li>
							{/each}
						</ul>
					{:else}<p class="meta">Nothing found in OpenAlex either.</p>{/if}
					<p class="meta"><button class="lnk" onclick={leaveToWatch}>Leave it to the night watch</button> (a deeper search, tonight)</p>
				{/if}
			{/if}
		</section>
	</div>

	<div class="filters" role="group" aria-label="Filter">
		<button class="fbtn" class:on={fTopic.length} onclick={openPop('f:topic')}>Topic{#if fTopic.length}: <b>{filterText(fTopic, 'none')}</b>{/if} ▾</button>
		<button class="fbtn" class:on={fStatus.length} onclick={openPop('f:status')}>Status{#if fStatus.length}: <b>{filterText(fStatus, 'none')}</b>{/if} ▾</button>
		<button class="fbtn" class:on={fClaude.length} onclick={openPop('f:claude')}>Claude{#if fClaude.length}: <b>{filterText(fClaude, 'none')}</b>{/if} ▾</button>
		<button class="fbtn" class:on={fPdf} onclick={() => ((touched = true), (fPdf = !fPdf))} title="Articles whose PDF you have to get (no legal open-access copy)">PDF needed{#if fPdf} ✓{/if}</button>
		<button class="fbtn" class:on={fTag.length} onclick={openPop('f:tag')}>Tag{#if fTag.length}: <b>{filterText(fTag, 'none')}</b>{/if} ▾</button>
		<button class="fbtn" class:on={fSource.length} onclick={openPop('f:source')}>Source{#if fSource.length}: <b>{fSource.join(', ')}</b>{/if} ▾</button>
		{#if filtering}<button class="clear" onclick={() => ((touched = true), (fTopic = []), (fStatus = []), (fSource = []), (fTag = []), (fClaude = []), (fPdf = false))}>Clear</button>{/if}
		<button class="clear" onclick={makeDefault} title="The page will open with this filter, on all your devices">Make default</button>
		{#if chosen.size}<button class="clear" onclick={() => (chosen = new Set())}>Untick {chosen.size}</button>{/if}
		<span class="count">{items.length}{items.length !== all.length ? ` of ${all.length}` : ''} · {all.filter((r) => UNREAD(r.m.status)).length} not read</span>
	</div>

	<div class="scroll" data-scroll-x>
		<div class="table" role="table" aria-label="Bibliography">
			<div class="tr head" role="row">
				<span role="columnheader"><input type="checkbox" checked={allChosen} onchange={chooseAll} aria-label="Tick all shown" /></span>
				{#each [['topics', 'Topics'], ['title', 'Title'], ['authors', 'Authors'], ['year', 'Year'], ['journal', 'Journal'], ['found', 'Found'], ['status', 'Status'], ['claude', 'Claude'], ['tags', 'Tags']] as [k, l] (k)}<SortHead key={k} label={l} {sort} {onSort} />{/each}<span></span>
			</div>
			<form class="tr newrow" aria-label="New article" onsubmit={addByHand}>
				<span></span><span></span>
				<input class="cell wide" type="text" bind:value={newTitle} placeholder="Add an article: its title or its DOI (the DOI fills in the rest)" aria-label="Title or DOI" />
				<button class="addbtn" disabled={!newTitle.trim()} aria-label="Add" title="Add (Enter)">+</button>
			</form>
			{#each items as r (r.id)}
				<div class="tr" role="row" class:done={/^(read|skipped)$/i.test(r.m.status ?? '')} class:chosen={chosen.has(r.id)}>
					<span role="cell"><input type="checkbox" checked={chosen.has(r.id)} onchange={() => toggle(r.id)} aria-label="Tick {r.title}" /></span>
					<button class="cell themes" role="cell" class:ph={!r.topics.length} onclick={openPop(`tp:${r.id}`)} title={r.topics.join(', ')}>{r.topics.length ? r.topics.join(', ') : '—'}</button>
					<button class="cell name" role="cell" onclick={() => (open = open === r.id ? null : r.id)} title={r.title}>{#if pdfNeeded(r.m)}<span class="pdfneed" title="No legal copy found: get the PDF (library, author)">PDF needed</span> {/if}{r.title}</button>
					<span class="cell txt" role="cell" title={r.m.authors ?? ''}>{short(r.m.authors)}</span>
					<span class="cell txt" role="cell">{r.m.year ?? ''}</span>
					<span class="cell txt" role="cell" title={r.m.journal ?? ''}>{r.m.journal ?? ''}</span>
					<span class="cell txt" role="cell" title="Found on {r.m.found ?? '?'}{r.m.source ? `, from ${r.m.source}` : ''}">{r.m.found ?? ''}</span>
					<select class="cell" role="cell" value={r.m.status ?? ''} aria-label="Status of {r.title}" onchange={(e) => setPaperInfo(r.id, { status: (e.target as HTMLSelectElement).value })}>
						<option value="">—</option>
						{#each withCurrent(S.statuses, r.m.status) as x (x)}<option>{x}</option>{/each}
					</select>
					<select class="cell" role="cell" value={r.m.claude ?? ''} aria-label="Claude for {r.title}" title={r.m.claude ? `${r.m.claude}${r.m.claude_date ? ` (${r.m.claude_date})` : ''}` : 'To prepare: Claude reads it and writes the notes and cards'} onchange={(e) => setClaude(r.id, (e.target as HTMLSelectElement).value)}>
						{#each claudeChoices(r.m.claude) as x (x)}<option value={x}>{x || '—'}</option>{/each}
					</select>
					<button class="cell themes" role="cell" class:ph={!r.m.tags?.length} onclick={openPop(`tg:${r.id}`)} title={(r.m.tags ?? []).join(', ') || 'Add tags (copied to Obsidian every night)'}>{r.m.tags?.length ? r.m.tags.join(', ') : '—'}</button>
					<span class="acts" role="cell">
						{#if link(r.m)}<a class="ext" href={link(r.m)} target="_blank" rel="noopener" aria-label="Open {r.title}" title="Open the article">↗</a>{/if}
						<a class="ext" href="/task/{r.id}" aria-label="Task of {r.title}" title="Open as a task">›</a>
					</span>
				</div>
				{#if open === r.id}
					<div class="detail" role="row">
						<p><b>{r.title}</b></p>
						<p class="meta">{r.m.authors ?? 'Authors unknown'}{r.m.year ? ` (${r.m.year})` : ''}{r.m.journal ? `. ${r.m.journal}` : ''}{r.m.volume ? ` ${r.m.volume}` : ''}{r.m.issue ? `(${r.m.issue})` : ''}{r.m.pages ? `: ${r.m.pages}` : ''}</p>
						{#if r.m.abstract}<p class="abs">{r.m.abstract}</p>{/if}
						<p class="meta">
							{#if r.m.doi}DOI <a href="https://doi.org/{r.m.doi}" target="_blank" rel="noopener">{r.m.doi}</a> · {/if}
							{#if r.m.file}PDF on the Mac: <code>{r.m.file}</code> · {:else if pdfNeeded(r.m)}<b>PDF needed</b> (no legal open-access copy: library or author; drop it in Downloads) · {/if}
							{#if r.m.claude}Claude: {r.m.claude}{r.m.claude_date ? ` (${r.m.claude_date})` : ''} · {/if}
							Found {r.m.found ?? '?'}{r.m.source ? ` (${r.m.source})` : ''}{r.m.why ? ` · ${r.m.why}` : ''}{r.m.origin ? ` · recommended by ${r.m.origin}` : ''}{r.m.read_on ? ` · read ${r.m.read_on}` : ''}
							{#if r.m.key} · key <code>{r.m.key}</code>{/if}
						</p>
						{#if r.m.keywords?.length}<p class="meta">Catalogue keywords: {r.m.keywords.join(', ')}</p>{/if}
						<!-- Every property of the article, set here and copied to its Obsidian note every night (Lou, 14 Dec 2026). -->
						<div class="props" role="group" aria-label="Properties of {r.title}">
							<label class="wide">Title<input type="text" value={r.title} onchange={(e) => setPaperTitle(r.id, (e.target as HTMLInputElement).value)} /></label>
							<label class="wide">Authors<input type="text" value={r.m.authors ?? ''} placeholder="Last, First; Last, First" onchange={(e) => setPaperInfo(r.id, { authors: (e.target as HTMLInputElement).value.trim() })} /></label>
							{#each PROPS as [k, label, type] (k)}
								<label class:wide={type === 'wide'}>{label}<input type={type === 'date' ? 'date' : 'text'} value={(r.m as Record<string, unknown>)[k] ?? ''} onchange={(e) => setPaperInfo(r.id, { [k]: (e.target as HTMLInputElement).value.trim() })} /></label>
							{/each}
						</div>
						<textarea class="notes" rows="3" value={r.notes} placeholder="Your notes" aria-label="Notes on {r.title}" onchange={(e) => setPaperNotes(r.id, (e.target as HTMLTextAreaElement).value.trim())}></textarea>
					</div>
				{/if}
			{/each}
		</div>
	</div>
	{#if !items.length}<p class="empty-note">{all.length ? 'Nothing matches' : 'No article yet: add one above, or let the Mac’s sync bring your Zotero library'}</p>{/if}
</div>

{#if pop}
	{#if pop.what === 'f:topic'}
		<ChoicePop anchor={pop.anchor} label="Topic" multi options={S.topics.map((t) => t.name)} extra={[[NONE, 'No topic']]} selected={fTopic} onChange={(v) => setF('topic', v)} onClose={() => (pop = null)} />
	{:else if pop.what === 'f:status'}
		<ChoicePop anchor={pop.anchor} label="Status" multi options={S.statuses} extra={[[NONE, 'No status']]} selected={fStatus} onChange={(v) => setF('status', v)} onClose={() => (pop = null)} />
	{:else if pop.what === 'f:claude'}
		<ChoicePop anchor={pop.anchor} label="Claude" multi options={CLAUDE_STATES} extra={[[NONE, 'Not set']]} selected={fClaude} onChange={(v) => ((touched = true), (fClaude = v))} onClose={() => (pop = null)} />
	{:else if pop.what === 'f:tag'}
		<ChoicePop anchor={pop.anchor} label="Tag" multi options={allTags} extra={[[NONE, 'No tag']]} selected={fTag} onChange={(v) => ((touched = true), (fTag = v))} onClose={() => (pop = null)} />
	{:else if pop.what.startsWith('tg:')}
		{@const id = Number(pop.what.slice(3))}
		{@const it = all.find((x) => x.id === id)}
		{#if it}
			<ChoicePop
				anchor={pop.anchor}
				label="Tags of {it.title}"
				multi
				options={allTags}
				selected={it.m.tags ?? []}
				onChange={(v) => setPaperInfo(id, { tags: v })}
				onAdd={async (v) => v.trim().replace(/\s+/g, '-') || null}
				onClose={() => (pop = null)}
			/>
		{/if}
	{:else if pop.what === 'f:source'}
		<ChoicePop anchor={pop.anchor} label="Source" multi options={sources} selected={fSource} onChange={(v) => setF('source', v)} onClose={() => (pop = null)} />
	{:else if pop.what.startsWith('tp:')}
		{@const id = Number(pop.what.slice(3))}
		{@const it = all.find((x) => x.id === id)}
		{#if it}
			<ChoicePop
				anchor={pop.anchor}
				label="Topics of {it.title}"
				multi
				options={S.topics.map((t) => t.name)}
				selected={it.topics}
				onChange={(v) => setPaperInfo(id, { topics: v })}
				onAdd={async (v) => {
					const name = v.trim();
					if (!name) return null;
					if (!S.topics.some((t) => t.name.toLowerCase() === name.toLowerCase())) await changeBib((s) => ({ ...s, topics: [...s.topics, { name, keywords: [] }] }));
					return name;
				}}
				onClose={() => (pop = null)}
			/>
		{/if}
	{/if}
{/if}
{#if settingsOpen}<BibliographySettings onClose={() => (settingsOpen = false)} />{/if}

<style>
	.bib {
		max-width: 1320px;
	}
	.head-acts {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.intro {
		font-size: var(--fs-sm);
		color: var(--text-dim);
		margin-bottom: 12px;
	}
	.top {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 12px;
		margin-bottom: 14px;
	}
	@media (max-width: 760px) {
		.top {
			grid-template-columns: 1fr;
		}
	}
	.card {
		border: 1px solid var(--border);
		border-radius: var(--radius);
		padding: 10px 12px;
		min-width: 0;
	}
	.card h2 {
		margin: 0 0 6px;
	}
	.dt {
		margin: 0 0 2px;
	}
	.meta {
		font-size: var(--fs-xs);
		color: var(--text-dim);
		margin: 2px 0;
	}
	.meta.sub {
		margin-top: 8px;
	}
	.why {
		font-size: var(--fs-xs);
		color: var(--text-faint);
		margin: 2px 0 8px;
	}
	.note {
		font-size: var(--fs-xs);
		color: var(--text-dim);
		margin: 8px 0 0;
	}
	.acts {
		display: flex;
		gap: 4px;
		flex-wrap: wrap;
	}
	.lnk {
		text-decoration: underline;
		text-align: left;
		color: inherit;
		padding: 0 2px;
		font: inherit;
	}
	.strong {
		font-weight: 600;
	}
	.askrow {
		display: flex;
		gap: 6px;
	}
	.askrow input {
		flex: 1;
		min-width: 0;
		height: var(--control-h);
		padding: 0 8px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font: inherit;
		font-size: var(--fs-sm);
	}
	.answers,
	.outside {
		margin: 8px 0 4px;
		padding-left: 18px;
		font-size: var(--fs-sm);
	}
	.answers li,
	.outside li {
		margin-bottom: 4px;
	}
	.answers .meta,
	.outside .meta {
		display: block;
	}
	.answers li.best::marker {
		content: '★ ';
	}
	.have {
		font-size: var(--fs-xs);
		color: var(--text-faint);
	}
	.mini {
		font-size: var(--fs-xs);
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
		background: transparent;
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
	.scroll {
		overflow-x: auto;
		margin: 0 -8px;
		padding: 0 8px;
	}
	.table {
		min-width: 1100px;
	}
	.pdfneed {
		display: inline-block;
		padding: 0 6px;
		border-radius: 8px;
		font-size: 0.72rem;
		background: color-mix(in srgb, var(--color-danger, #c62828) 16%, transparent);
		color: var(--color-danger, #c62828);
		vertical-align: 1px;
	}
	.tr {
		display: grid;
		grid-template-columns: 28px 150px minmax(240px, 3fr) minmax(110px, 1fr) 52px minmax(110px, 1fr) 104px 104px 150px 150px 48px;
		align-items: center;
		column-gap: 6px;
		min-height: 34px;
		border-bottom: 1px solid var(--border);
	}
	.tr:not(.head):hover,
	.tr.chosen {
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
		line-height: 28px;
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
	button.cell:hover,
	select.cell:hover {
		border-color: var(--border);
	}
	select.cell {
		appearance: none;
		cursor: pointer;
	}
	.txt {
		display: flex;
		align-items: center;
		color: var(--text-dim);
	}
	.themes {
		color: var(--text-dim);
	}
	.ph {
		color: var(--text-faint);
	}
	.name {
		font-weight: 500;
	}
	.newrow {
		background: color-mix(in srgb, var(--accent) 4%, transparent);
	}
	.newrow .wide {
		grid-column: 3 / 11;
		border-color: var(--border);
		background: var(--bg);
	}
	.addbtn {
		width: 30px;
		height: 30px;
		border-radius: 50%;
		background: var(--accent);
		color: var(--accent-contrast, #fff);
		font-size: 18px;
		line-height: 1;
		justify-self: center;
	}
	.addbtn:disabled {
		opacity: 0.35;
	}
	.tr .acts {
		justify-content: flex-end;
		gap: 2px;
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
	.detail {
		padding: 8px 12px 12px 40px;
		border-bottom: 1px solid var(--border);
		background: var(--bg-elevated);
		font-size: var(--fs-sm);
	}
	.detail p {
		margin: 2px 0 6px;
	}
	.props {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 6px 10px;
		margin: 8px 0;
		max-width: 900px;
	}
	.props label {
		display: flex;
		flex-direction: column;
		gap: 2px;
		color: var(--text-dim);
		font-size: var(--fs-xs, 12px);
	}
	.props label.wide {
		grid-column: 1 / -1;
	}
	.props input {
		font: inherit;
		font-size: var(--fs-sm);
		color: var(--text);
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: 6px;
		padding: 4px 6px;
	}
	.abs {
		color: var(--text-dim);
		line-height: 1.45;
		max-width: 900px;
	}
	.notes {
		width: 100%;
		max-width: 900px;
		box-sizing: border-box;
		padding: 6px 8px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font: inherit;
		font-size: var(--fs-sm);
	}
	code {
		font-size: var(--fs-xs);
	}
</style>
