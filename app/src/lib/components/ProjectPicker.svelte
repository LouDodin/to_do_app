<script lang="ts">
	import { db } from '../db/schema';
	import { liveState } from '../db/live.svelte';
	import { isBinProject } from '../utils/bin';
	import { treeOrder } from '../utils/projectOrder';
	import { inferredContext } from '../utils/context';
	import NewProjectDialog from './NewProjectDialog.svelte';
	import type { VikunjaProject } from '../types';

	// 30 Nov 2026 (Lou): a project's sections can be chosen here too (▸ next to a project that has
	// some, or by typing a section's name), and the keyboard works: ↑ ↓ to move, Enter to choose,
	// → / ← to open or close a project's sections.
	import type { Section } from '../types';
	let {
		onSelect,
		onClose,
		includePending = true,
		excludeIds = [],
		onNone
	}: {
		onSelect: (project: VikunjaProject, section?: Section | null) => void;
		onClose: () => void;
		includePending?: boolean;
		// Projects to hide from the list — e.g. a project being moved and its
		// own descendants, so it can't be dropped inside itself.
		excludeIds?: number[];
		// When given, a "Back to Inbox" entry is listed first.
		onNone?: () => void;
	} = $props();

	let query = $state('');
	let inputEl: HTMLInputElement;
	const allProjects = liveState(() => db.projects.toArray(), []);

	const byId = $derived(new Map(allProjects.value.map((p) => [p.id, p])));
	// Same order as the left panel: Perso, then Pro, then the rest; sub-projects under their parent.
	const ordered = $derived(
		treeOrder(
			allProjects.value.filter((p) => p.id > 0 && !p.is_archived && !isBinProject(p)),
			(p) => ({ Perso: 0, Pro: 1 })[inferredContext(p.id, byId) as 'Perso' | 'Pro'] ?? 2
		)
	);

	const depthOf = $derived(new Map(ordered.map((o) => [o.project.id, o.depth])));
	const allSections = liveState(() => db.sections.toArray(), [] as Section[]);
	const sectionsOf = $derived.by(() => {
		const m = new Map<number, Section[]>();
		for (const x of [...allSections.value].sort((a, b) => a.position - b.position)) m.set(x.project_id, [...(m.get(x.project_id) ?? []), x]);
		return m;
	});
	let expanded = $state<number[]>([]);
	type Entry = { key: string; project: VikunjaProject; section?: Section; depth: number };
	// The lines of the list: projects, and under each the sections that are shown (opened with ▸,
	// or matching what is typed; typing a project's name shows its sections too).
	const entries = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const out: Entry[] = [];
		const base = ordered
			.map((o) => o.project)
			.filter((p) => p.id > 0 && !p.is_archived && !(p.title.toLowerCase() === 'inbox' && !p.parent_project_id) && !isBinProject(p))
			.filter((p) => includePending || !p.is_pending)
			.filter((p) => !excludeIds.includes(p.id));
		for (const p of base) {
			const secs = sectionsOf.get(p.id) ?? [];
			const pm = !q || p.title.toLowerCase().includes(q);
			const sm = q ? secs.filter((x) => x.title.toLowerCase().includes(q)) : [];
			if (!pm && !sm.length) continue;
			out.push({ key: `p${p.id}`, project: p, depth: q ? 0 : (depthOf.get(p.id) ?? 0) });
			const show = q ? (pm ? secs : sm) : expanded.includes(p.id) ? secs : [];
			for (const x of show) out.push({ key: `s${x.id}`, project: p, section: x, depth: (q ? 0 : (depthOf.get(p.id) ?? 0)) + 1 });
		}
		return out;
	});
	let hi = $state(0);
	$effect(() => {
		query;
		hi = 0;
	});
	function choose(e: Entry) {
		onSelect(e.project, e.section ?? null);
		onClose();
	}
	function toggleSections(id: number) {
		expanded = expanded.includes(id) ? expanded.filter((x) => x !== id) : [...expanded, id];
	}
	function listKeys(e: KeyboardEvent) {
		const cur = entries[hi];
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			hi = Math.min(entries.length - 1, hi + 1);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			hi = Math.max(0, hi - 1);
		} else if (e.key === 'Enter' && cur) {
			e.preventDefault();
			choose(cur);
		} else if (e.key === 'ArrowRight' && cur && !cur.section && !query && (sectionsOf.get(cur.project.id)?.length ?? 0) && !expanded.includes(cur.project.id)) {
			e.preventDefault();
			toggleSections(cur.project.id);
		} else if (e.key === 'ArrowLeft' && cur && !query && expanded.includes(cur.project.id)) {
			e.preventDefault();
			toggleSections(cur.project.id);
			hi = entries.findIndex((x) => x.key === `p${cur.project.id}`);
		}
		requestAnimationFrame(() => listEl?.querySelector('.hi')?.scrollIntoView({ block: 'nearest' }));
	}
	let listEl: HTMLDivElement | undefined = $state();
	let showNew = $state(false);

	$effect(() => {
		inputEl?.focus();
	});

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="popover" role="dialog" aria-label="Choose a project">
	<input
		bind:this={inputEl}
		type="text"
		placeholder="Search a project or a section…"
		bind:value={query}
		onkeydown={listKeys}
	/>
	<div class="list" bind:this={listEl}>
		{#if onNone && !query}
			<button
				class="option none"
				onclick={() => {
					onNone();
					onClose();
				}}>Back to Inbox</button
			>
		{/if}
		<button class="option none last" onclick={() => (showNew = true)}>New project</button>
		{#each entries as e, i (e.key)}
			{@const n = sectionsOf.get(e.project.id)?.length ?? 0}
			<div class="line" class:hi={i === hi} class:sec={!!e.section}>
				<button class="option" style:padding-left="{10 + e.depth * 14}px" onclick={() => choose(e)} onmouseenter={() => (hi = i)}>
					{#if e.section}<span class="sec-mark" aria-hidden="true">§</span>{e.section.title}{#if query}<span class="in">{e.project.title}</span>{/if}{:else}{e.project.title}{/if}
					{#if !e.section && e.project.is_pending}<span class="badge">pending</span>{/if}
				</button>
				{#if !e.section && n && !query}
					<button class="more" aria-label="{expanded.includes(e.project.id) ? 'Hide' : 'Show'} the sections of {e.project.title}" aria-expanded={expanded.includes(e.project.id)} onclick={() => toggleSections(e.project.id)}>{expanded.includes(e.project.id) ? '▾' : '▸'} {n}</button>
				{/if}
			</div>
		{/each}
		{#if entries.length === 0}
			<div class="empty">No matching projects</div>
		{/if}
	</div>
</div>

{#if showNew}
	<NewProjectDialog
		initialTitle={query.trim()}
		onCreated={async (id) => {
			const created = await db.projects.get(id);
			if (created) onSelect(created);
		}}
		onClose={() => {
			showNew = false;
			onClose();
		}}
	/>
{/if}

<style>
	.popover {
		position: absolute;
		z-index: 50;
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-pop);
		padding: 10px;
		width: 260px;
	}
	input {
		width: 100%;
		margin-bottom: 6px;
	}
	.list {
		max-height: var(--list-max, 240px);
		overflow-y: auto;
		display: flex;
		flex-direction: column;
	}
	.option {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px 8px;
		border-radius: var(--radius);
		font-size: var(--fs-sm);
		text-align: left;
	}
	.option:hover {
		background: var(--bg-hover);
	}
	.line {
		display: flex;
		align-items: center;
		border-radius: var(--radius);
	}
	.line .option {
		flex: 1;
		min-width: 0;
	}
	.line.hi {
		background: var(--bg-hover);
	}
	.line.sec .option {
		color: var(--text-dim);
	}
	.sec-mark {
		color: var(--text-faint);
		font-size: var(--fs-xs);
	}
	.in {
		margin-left: auto;
		color: var(--text-faint);
		font-size: var(--fs-xs);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 45%;
	}
	.more {
		flex: none;
		font-size: var(--fs-xs);
		color: var(--text-faint);
		padding: 4px 6px;
		border-radius: var(--radius);
	}
	.more:hover {
		color: var(--text);
		background: var(--bg-hover);
	}
	.badge {
		font-size: var(--fs-2xs);
		color: var(--text-faint);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0 4px;
	}
	.empty {
		color: var(--text-faint);
		font-size: var(--fs-xs);
		padding: 4px;
	}
	.none {
		color: var(--text-dim);
		border-radius: var(--radius);
	}
	.none.last {
		border-bottom: 1px solid var(--border);
		border-radius: 0;
		margin-bottom: 4px;
	}
	.create {
		border-top: 1px solid var(--border);
		border-radius: 0;
		margin-top: 4px;
	}
</style>
