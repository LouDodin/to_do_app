<script lang="ts">
	import { isFilterPseudoProject } from '../utils/projectOptions';
	import Icon from './Icon.svelte';
	// The global search described in the spec ("Navigation commune à toutes
	// les pages"): reaches a project, filter, label or task from anywhere.
	// Opens with Cmd/Ctrl+K, or the button in the shell header.
	import { goto } from '$app/navigation';
	import { db } from '../db/schema';
	import { loadRecent, saveRecent, type RecentResult } from '../utils/recentSearches';
	import { cleanFilterTitle } from '../utils/filterOrder';
	import { pageSearch, clearPageSearch } from '../stores/pageSearch.svelte';
	import { viewport } from '../stores/viewport.svelte';
	import { liveState } from '../db/live.svelte';

	// Project names for the page filter (a task matches its project's name).
	const projectsLive = liveState(() => db.projects.toArray(), []);
	$effect(() => {
		pageSearch.projects = new Map(projectsLive.value.map((p) => [p.id, p.title]));
	});

	// 30 Nov 2026 (Lou: one search box): the query is the page filter too (stores/pageSearch). On a
	// computer the box is in the bar; on a phone the magnifier opens it over the page, and the page
	// stays filtered when it closes (the bar shows the words, × clears).
	let open = $state(false);
	let focused = $state(false);
	const query = $derived(pageSearch.q);
	let results = $state<{ kind: string; id: number; label: string; project?: string }[]>([]);
	let activeIndex = $state(0);
	let recent = $state<(RecentResult & { project?: string })[]>([]);
	let inputEl: HTMLInputElement | undefined = $state();

	// A task's project, shown on the right of its row. Inbox/none -> nothing.
	async function projectName(projectId: number | undefined): Promise<string | undefined> {
		if (!projectId) return undefined;
		const p = await db.projects.get(projectId);
		return p && !(p.title.toLowerCase() === 'inbox' && !p.parent_project_id) ? p.title : undefined;
	}

	async function runSearch(q: string) {
		if (!q.trim()) {
			results = [];
			return;
		}
		const lower = q.toLowerCase();
		const [projects, filters, labels, tasks] = await Promise.all([
			db.projects.filter((p) => !isFilterPseudoProject(p.id) && p.title.toLowerCase().includes(lower) && !(p.title.toLowerCase() === 'inbox' && !p.parent_project_id)).limit(6).toArray(),
			db.filters.filter((f) => f.title.toLowerCase().includes(lower)).limit(6).toArray(),
			db.labels.filter((l) => !l.title.toLowerCase().startsWith('ctx:') && l.title.toLowerCase().includes(lower)).limit(6).toArray(),
			db.tasks.filter((t) => t.title.toLowerCase().includes(lower)).limit(8).toArray()
		]);
		results = [
			...projects.map((p) => ({ kind: 'Project', id: p.id, label: p.title })),
			...filters.map((f) => ({ kind: 'Filter', id: f.id, label: cleanFilterTitle(f.title) })),
			...labels.map((l) => ({ kind: 'Label', id: l.id, label: l.title })),
			...(await Promise.all(tasks.map(async (t) => ({ kind: 'Task', id: t.id, label: t.title, project: await projectName(t.project_id) }))))
		];
		activeIndex = 0;
	}

	$effect(() => {
		runSearch(query);
	});

	function openSearch() {
		open = true;
		recent = loadRecent();
		// drop anything that has been deleted since
		(async () => {
			const table: Record<string, any> = { Project: db.projects, Filter: db.filters, Label: db.labels, Task: db.tasks };
			const keep: (RecentResult & { project?: string })[] = [];
			for (const r of recent) {
				const row = table[r.kind] ? await table[r.kind].get(r.id) : undefined;
				if (!row) continue;
				keep.push(r.kind === 'Task' ? { ...r, label: row.title, project: await projectName(row.project_id) } : r);
			}
			recent = keep;
		})();
		results = [];
		queueMicrotask(() => inputEl?.focus());
	}

	function closeSearch() {
		open = false;
		focused = false;
		inputEl?.blur();
	}
	function clearAll() {
		clearPageSearch();
		closeSearch();
	}

	function go(result: { kind: string; id: number; label: string }) {
		saveRecent({ kind: result.kind, id: result.id, label: result.label });
		const path =
			result.kind === 'Project'
				? `/project/${result.id}`
				: result.kind === 'Filter'
					? `/filter/${result.id}`
					: result.kind === 'Label'
						? `/label/${result.id}`
						: `/task/${result.id}`;
		clearPageSearch();
		goto(path);
		closeSearch();
	}

	function handleGlobalKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			if (viewport.phone) open ? closeSearch() : openSearch();
			else {
				inputEl?.focus();
				inputEl?.select();
			}
		} else if ((open || focused) && e.key === 'Escape') {
			// Esc: first the list of results, then the words (the page shows everything again).
			if (pageSearch.q) clearPageSearch();
			else closeSearch();
		} else if ((open || focused) && e.key === 'ArrowDown') {
			e.preventDefault();
			activeIndex = Math.min(activeIndex + 1, results.length - 1);
		} else if ((open || focused) && e.key === 'ArrowUp') {
			e.preventDefault();
			activeIndex = Math.max(activeIndex - 1, 0);
		} else if ((open || focused) && e.key === 'Enter' && results[activeIndex]) {
			e.preventDefault();
			go(results[activeIndex]);
		}
	}
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

{#snippet list()}
	<div class="results">
		{#if query.trim()}<div class="recent-title">This page is filtered by these words · everywhere:</div>{/if}
		{#if !query.trim() && recent.length}
			<div class="recent-title">Opened recently</div>
			{#each recent as r (r.kind + r.id)}
				<button class="result" onmousedown={(e) => e.preventDefault()} onclick={() => go(r)}>
					<span class="kind">{r.kind}</span>
					<span class="rtitle">{r.label}</span>
					{#if r.project}<span class="proj">{r.project}</span>{/if}
				</button>
			{/each}
		{/if}
		{#each results as result, i (result.kind + result.id)}
			<button class="result" class:active={i === activeIndex} onmousedown={(e) => e.preventDefault()} onclick={() => go(result)}>
				<span class="kind">{result.kind}</span>
				<span class="rtitle">{result.label}</span>
				{#if result.project}<span class="proj">{result.project}</span>{/if}
			</button>
		{/each}
		{#if query && results.length === 0}
			<div class="empty">Nothing elsewhere</div>
		{/if}
	</div>
{/snippet}

{#if viewport.phone}
	<button class="trigger btn" class:on={!!query} onclick={openSearch} aria-label="Search">
		<Icon name="search" size={14} /><span class="word">{query || 'Search'}</span>
	</button>
	{#if query && !open}<button class="x" onclick={clearAll} aria-label="Clear the search">×</button>{/if}
	{#if open}
		<div class="backdrop" onclick={closeSearch} onkeydown={(e) => { if (e.key === 'Escape') closeSearch(); }} role="button" tabindex="-1">
			<div class="box" onclick={(e) => e.stopPropagation()} onkeydown={() => {}} role="dialog" aria-label="Search" tabindex="-1">
				<input bind:this={inputEl} type="search" placeholder="Search, or filter this page…" value={pageSearch.q} oninput={(e) => (pageSearch.q = (e.currentTarget as HTMLInputElement).value)} />
				{@render list()}
			</div>
		</div>
	{/if}
{:else}
	<div class="inline" class:focused>
		<span class="lead" aria-hidden="true"><Icon name="search" size={14} /></span>
		<input
			bind:this={inputEl}
			class="field"
			type="search"
			aria-label="Search"
			placeholder="Search, or filter this page"
			autocomplete="off"
			spellcheck="false"
			value={pageSearch.q}
			oninput={(e) => (pageSearch.q = (e.currentTarget as HTMLInputElement).value)}
			onfocus={() => {
				focused = true;
				recent = loadRecent();
			}}
			onblur={() => (focused = false)}
		/>
		{#if query}<button class="x in" onmousedown={(e) => e.preventDefault()} onclick={clearAll} aria-label="Clear the search">×</button>{/if}
		{#if focused && (query.trim() || recent.length)}<div class="drop">{@render list()}</div>{/if}
	</div>
{/if}

<style>
	/* Looks like a field but is a button: a soft grey bar, no border. */
	.trigger {
		width: 100%;
		justify-content: flex-start;
		background: var(--bg-elevated);
		color: var(--text-faint);
		font-weight: 400;
		gap: 8px;
	}
	/* Narrow phones (15 Nov 2026): only the magnifier when the box gets small. */
	@container (max-width: 96px) {
		.trigger {
			justify-content: center;
		}
		.word {
			display: none;
		}
	}
	/* Words in the box: the page is filtered, so the bar shows it even when only the magnifier fits. */
	.trigger.on {
		color: var(--accent-contrast);
		background: var(--accent);
	}
	.word {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.x {
		flex: none;
		width: 28px;
		height: 28px;
		display: grid;
		place-items: center;
		font-size: 16px;
		color: var(--text-dim);
		border-radius: 50%;
	}
	.x:hover {
		background: var(--bg-hover);
	}
	/* Computer: the box in the bar, its list just under it. */
	.inline {
		position: relative;
		display: flex;
		align-items: center;
		width: 100%;
		height: 32px;
		border-radius: var(--radius);
		background: var(--bg-elevated);
	}
	.inline.focused {
		background: var(--bg);
		box-shadow: 0 0 0 1px var(--border-strong);
	}
	.inline .lead {
		position: absolute;
		left: 10px;
		color: var(--text-faint);
		display: flex;
	}
	.inline .field {
		flex: 1;
		min-width: 0;
		height: 32px;
		border: none;
		border-bottom: none;
		background: transparent;
		padding: 0 8px 0 32px;
		font-size: var(--fs-sm);
	}
	.inline .field::-webkit-search-cancel-button {
		display: none;
	}
	.x.in {
		margin-right: 2px;
	}
	.drop {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		right: 0;
		min-width: 360px;
		background: var(--bg);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-pop);
		z-index: 200;
		overflow: hidden;
	}
	.trigger:hover:not(:disabled) {
		background: var(--bg-hover);
	}
	.backdrop {
		position: fixed;
		inset: 0;
		background: rgba(17, 17, 19, 0.35);
		display: flex;
		align-items: flex-start;
		justify-content: center;
		padding-top: 12vh;
		z-index: 200;
	}
	.box {
		width: 520px;
		max-width: calc(100vw - 32px);
		background: var(--bg);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-pop);
		overflow: hidden;
	}
	.box input {
		width: 100%;
		height: auto;
		border: none;
		border-radius: 0;
		border-bottom: 1px solid var(--border);
		padding: 16px 18px;
		font-size: var(--fs-lg);
	}
	.box input:focus,
	.inline .field:focus {
		outline: none;
		border-color: var(--border);
	}
	.results {
		max-height: 340px;
		overflow-y: auto;
		padding: 6px;
	}
	.result {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		text-align: left;
		padding: 8px 10px;
		border-radius: var(--radius);
		font-size: var(--fs-sm);
	}
	.result.active,
	.result:hover {
		background: var(--bg-elevated);
	}
	.kind {
		font-size: var(--fs-xs);
		color: var(--text-faint);
		background: var(--bg-elevated);
		border-radius: 999px;
		padding: 0 8px;
		flex-shrink: 0;
	}
	.rtitle {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.proj {
		margin-left: auto;
		flex-shrink: 0;
		max-width: 38%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--fs-xs);
		color: var(--text-faint);
	}
	.recent-title {
		font-size: var(--fs-xs);
		color: var(--text-faint);
		padding: 4px 10px;
	}
	.empty {
		padding: 14px;
		color: var(--text-faint);
		font-size: var(--fs-sm);
	}
</style>
