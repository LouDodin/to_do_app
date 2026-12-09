<script lang="ts">
	// Morning (8 Dec 2026; rebuilt 9 Dec 2026, Lou: "in the morning one page with everything, really helping me
	// know exactly how to start the day"). The Mac and the Night shift write one task a day in the project
	// "Morning" with its content as data (utils/morningData.ts). The page, top to bottom:
	//  1. Start here: the very first thing to do;
	//  2. What blocks: what the automations miss from Lou (with the fix) and what blocks in general;
	//  3. To take care of: the checks (ticked here), e-mails, files the Mac could not place;
	//  4. The big stuff: each big piece of work with its next steps; the tasks the night planned for today;
	//  5. To read: one article and why, and a hidden list of related ones, each with why;
	//  6. From the night: what it did with the tasks marked "for tonight", its summary, its proposals (Approve);
	//  7. People: to contact, to chase, birthdays;
	//  8. Folded: yesterday, Claude, the automations (everything on the Automations page).
	// Days written before this change have no data: their page is shown as it was.
	import { liveState } from '$lib/db/live.svelte';
	import { db } from '$lib/db/schema';
	import { renderDescription } from '$lib/utils/markdown';
	import { checkKey } from '$lib/utils/morningData';
	import { morningDays, ticks, toggleTick } from '$lib/stores/morning.svelte';
	import { isPaper, toPaper, setPaperInfo } from '$lib/actions/bibliography';
	import { sameArticle } from '$lib/utils/bibliography';
	import { approveProposal } from '$lib/actions/night';
	import { toastStore } from '$lib/stores/toast.svelte';
	import { shown } from '$lib/stores/features.svelte';
	import TaskList from '$lib/components/TaskList.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import type { VikunjaTask } from '$lib/types';

	const days = morningDays();
	const tasks = liveState(() => db.tasks.toArray(), [] as VikunjaTask[]);
	const byId = $derived(new Map(tasks.value.map((t) => [t.id, t])));

	const today = $derived(days.value[0]);
	const d = $derived(today?.data ?? null);
	let openOld = $state<number | null>(null);

	const planned = $derived((d?.night?.planned ?? []).map((id) => byId.get(id)).filter((t): t is VikunjaTask => !!t));
	const handled = $derived((d?.night?.handled ?? []).map((h) => ({ ...h, t: byId.get(h.id) })));
	const failing = $derived((d?.automations ?? []).filter((j) => !j.ok));
	const checks = $derived(d?.checks ?? []);
	const left = $derived(today ? checks.filter((c) => !ticks.map[checkKey(today.day, c)]).length : 0);

	// The article of the day, found in the Bibliography so it can be marked Reading / Read here.
	const paper = $derived.by(() => {
		const a = d?.article;
		if (!a) return null;
		const t = tasks.value.find((x) => isPaper(x) && ((a.task_id && x.id === a.task_id) || sameArticle(toPaper(x), { title: a.title, m: {} })));
		return t ? toPaper(t) : null;
	});

	let approved = $state<string[]>([]);
	async function approve(text: string) {
		await approveProposal(text);
		approved = [...approved, text];
		toastStore.success('Approved: the Night shift does it tonight');
	}

	const blockers = $derived(d?.blockers ?? []);
	const autoMissing = $derived([
		...blockers.filter((b) => b.kind === 'automation'),
		...(d?.automations ?? []).filter((j) => j.needs && !blockers.some((b) => b.text.includes(j.job))).map((j) => ({ text: `${j.job}: ${j.needs}`, fix: undefined as string | undefined, task_id: undefined as number | undefined, since: undefined as string | undefined }))
	]);
	const generalBlockers = $derived(blockers.filter((b) => b.kind !== 'automation'));
	let moreReading = $state(false);
	let moreFolded = $state(false);
	const stepKey = (f: string, s: string) => `${today?.day}|step|${f}|${s}`;
	const whyLabel: Record<string, string> = { contact: 'to contact', 'follow-up': 'to chase', birthday: 'birthday' };

	const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
</script>

<svelte:head>
	<title>Morning — Orga</title>
</svelte:head>

<section class="morning">
	<header class="head">
		<h1><Icon name="sun" size={22} /> {today ? today.task.title : 'Morning'}</h1>
		{#if d}
			<p class="sub">
				{#if d.built}Built at {fmtTime(d.built)} · {/if}
				{#if d.automations?.length}
					{#if failing.length}<a class="bad" href="/automations">{failing.length} automation{failing.length > 1 ? 's' : ''} failed</a>{:else}<a class="ok" href="/automations">all {d.automations.length} automations OK</a>{/if}
				{/if}
			</p>
		{/if}
	</header>

	{#if !today}
		<p class="muted">No Morning page yet: the Mac builds it every night (and when it wakes, if it was asleep).</p>
	{:else if !d}
		<div class="card page">{@html renderDescription(today.html)}</div>
	{:else}
		<div class="flow">
			{#if d.start}
				<section class="card start" aria-label="Start here">
					<h2>Start here</h2>
					<p class="startline">{d.start}</p>
				</section>
			{/if}

			{#if autoMissing.length || generalBlockers.length}
				<section class="card warn" aria-label="What blocks">
					<h2>What blocks</h2>
					{#if autoMissing.length}
						<h3>The automations need you</h3>
						<ul class="plain">{#each autoMissing as b, i (i)}<li>{b.text}{#if b.fix}<div class="fix">→ {b.fix}</div>{/if}</li>{/each}</ul>
					{/if}
					{#if generalBlockers.length}
						<h3>Blocked in general</h3>
						<ul class="plain">{#each generalBlockers as b, i (i)}<li>{#if b.task_id && byId.get(b.task_id)}<a href="/task/{b.task_id}">{b.text}</a>{:else}{b.text}{/if}{#if b.since}<span class="meta"> · since {b.since}</span>{/if}{#if b.fix}<div class="fix">→ {b.fix}</div>{/if}</li>{/each}</ul>
					{/if}
				</section>
			{/if}

			{#if checks.length || d.mail?.length || d.files?.length}
				<section class="card" aria-label="To take care of">
					<h2>To take care of {#if checks.length}<span class="n">{left ? `${left} left` : 'all done'}</span>{/if}</h2>
					{#if checks.length}
						<ul class="checks">
							{#each checks as c (checkKey(today.day, c))}
								{@const k = checkKey(today.day, c)}
								<li class:done={!!ticks.map[k]}>
									<label><input type="checkbox" checked={!!ticks.map[k]} onchange={() => toggleTick(k)} /> <span>{c.text}</span></label>
									{#if c.path}<span class="path" title="On the Mac">{c.path}</span>{/if}
								</li>
							{/each}
						</ul>
					{/if}
					{#if d.mail?.length}
						<h3>E-mails <span class="meta">{d.mail.length}</span></h3>
						<ul class="plain">{#each d.mail as m, i (i)}<li><b>{m.from}</b>: {m.subject}{#if m.why}<span class="meta"> · {m.why}</span>{/if}{#if m.account}<span class="meta"> ({m.account})</span>{/if}</li>{/each}</ul>
					{/if}
					{#if d.files?.length}
						<h3>Files the Mac could not place <span class="meta">{d.files.length}</span></h3>
						<ul class="plain">{#each d.files as f, i (i)}<li><span class="path">{f.where ? `${f.where}/` : ''}{f.name}</span></li>{/each}</ul>
						<p class="meta">Move them by hand: the Mac learns where they go.</p>
					{/if}
				</section>
			{/if}

			{#if d.focus?.length || planned.length}
				<section class="card" aria-label="The big stuff">
					<h2>The big stuff</h2>
					{#each d.focus ?? [] as f, i (i)}
						<div class="focus">
							<p class="title">{#if f.task_id && byId.get(f.task_id)}<a href="/task/{f.task_id}">{f.title}</a>{:else}{f.title}{/if}</p>
							{#if f.why}<p class="meta">{f.why}</p>{/if}
							{#if f.steps?.length}
								<ol class="steps">
									{#each f.steps as st, j (j)}
										{@const t = st.task_id ? byId.get(st.task_id) : undefined}
										{@const k = stepKey(f.title, st.text)}
										<li class:done={t ? t.done : !!ticks.map[k]}>
											{#if t}<a href="/task/{t.id}">{st.text}</a>{:else}<label><input type="checkbox" checked={!!ticks.map[k]} onchange={() => toggleTick(k)} /> {st.text}</label>{/if}
											{#if st.minutes}<span class="meta"> · {st.minutes} min</span>{/if}
										</li>
									{/each}
								</ol>
							{/if}
						</div>
					{/each}
					{#if planned.length}
						<h3>Planned for today by the night</h3>
						<TaskList tasks={planned} emptyLabel="" />
					{/if}
				</section>
			{/if}

			{#if d.article}
				{@const a = d.article}
				<section class="card" aria-label="To read">
					<h2><Icon name="paper" size={18} /> To read</h2>
					<p class="title">{#if a.url}<a href={a.url} target="_blank" rel="noopener noreferrer">{a.title}</a>{:else}{a.title}{/if}</p>
					<p class="meta">{a.authors ?? ''}{a.year ? ` · ${a.year}` : ''}{a.journal ? ` · ${a.journal}` : ''}</p>
					{#if a.why}<p class="why">Why: {a.why}</p>{/if}
					<div class="acts">
						{#if paper}
							<button class="btn small" onclick={() => setPaperInfo(paper.id, { status: 'Reading' })}>Reading</button>
							<button class="btn small" onclick={() => setPaperInfo(paper.id, { status: 'Read' })}>Read</button>
							<span class="meta">{paper.m.status ?? ''}</span>
						{/if}
						{#if shown('page:bibliography')}<a class="more" href="/bibliography">Bibliography ›</a>{/if}
					</div>
					{#if d.reading_more?.length}
						<button class="link fold" onclick={() => (moreReading = !moreReading)} aria-expanded={moreReading}>{moreReading ? '▾' : '▸'} {d.reading_more.length} related reading{d.reading_more.length > 1 ? 's' : ''}</button>
						{#if moreReading}
							<ul class="plain more-list">
								{#each d.reading_more as r, i (i)}
									<li>
										{#if r.url}<a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>{:else}{r.title}{/if}
										<span class="meta">{r.authors ? ` · ${r.authors}` : ''}{r.year ? ` · ${r.year}` : ''}</span>
										{#if r.why}<div class="why">{r.why}</div>{/if}
									</li>
								{/each}
							</ul>
						{/if}
					{/if}
				</section>
			{/if}

			{#if handled.length || d.night?.lines?.length || d.night?.proposals?.length}
				<section class="card" aria-label="From the night">
					<h2><Icon name="stars" size={18} /> From the night</h2>
					{#if handled.length}
						<h3>Your tasks for tonight</h3>
						<ul class="plain">
							{#each handled as h (h.id)}
								<li>{#if h.t}<a href="/task/{h.id}">{h.t.title}</a>{:else}<span class="muted">task {h.id}</span>{/if}: {h.did}</li>
							{/each}
						</ul>
					{/if}
					{#if d.night?.lines?.length}
						<h3>Summary</h3>
						<ul class="plain">{#each d.night.lines as l, i (i)}<li>{l}</li>{/each}</ul>
						{#if d.night.report}<p class="path">Full report on the Mac: {d.night.report}</p>{/if}
					{/if}
					{#if d.night?.proposals?.length}
						<h3>Waiting for your OK</h3>
						<ul class="plain props">
							{#each d.night.proposals as p, i (i)}
								<li>
									<span>{p.text}</span>
									{#if approved.includes(p.text)}<span class="ok">approved</span>{:else}<button class="btn btn-outline small" onclick={() => approve(p.text)}>Approve</button>{/if}
								</li>
							{/each}
						</ul>
					{/if}
					{#if shown('page:tonight')}<p class="more"><a href="/tonight">Give the night something for tonight ›</a></p>{/if}
				</section>
			{/if}

			{#if d.people?.length}
				<section class="card" aria-label="People">
					<h2>People</h2>
					<ul class="plain people">
						{#each d.people as pp, i (i)}
							<li>
								<span class="tag {pp.why ?? ''}">{whyLabel[pp.why ?? ''] ?? pp.why ?? ''}</span>
								<b>{pp.name}</b>{#if pp.note}: {pp.note}{/if}{#if pp.when}<span class="meta"> · {pp.when}</span>{/if}
								{#if pp.task_id && byId.get(pp.task_id)}<a class="meta" href="/task/{pp.task_id}"> task ›</a>{/if}
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			<section class="card folded" aria-label="Yesterday, Claude and automations">
				<button class="link fold" onclick={() => (moreFolded = !moreFolded)} aria-expanded={moreFolded}>
					{moreFolded ? '▾' : '▸'} Yesterday, Claude and the automations
					{#if failing.length}<span class="bad"> · {failing.length} failed</span>{/if}
				</button>
				{#if moreFolded}
					{#if d.yesterday}
						{@const y = d.yesterday}
						<h3>Yesterday</h3>
						<ul class="stats">
							<li><b>{y.commits ?? 0}</b> commits</li>
							<li><b>{y.phd_files ?? 0}</b> PhD files</li>
							<li><b>{y.meetings ?? 0}</b> meetings</li>
							<li><b>{y.notes ?? 0}</b> notes</li>
							<li><b>{y.mails_sent ?? 0}</b> mails sent</li>
							<li><b>{y.tasks_done ?? 0}</b> tasks done</li>
						</ul>
					{/if}
					{#if d.claude?.sessions?.length}<h3>Claude yesterday</h3><p class="meta">{d.claude.sessions.join(', ')}</p>{/if}
					{#if d.claude?.tips?.length}<h3>Claude: what you could do better</h3><ul class="plain">{#each d.claude.tips as t, i (i)}<li>{t}</li>{/each}</ul>{/if}
					{#if failing.length}
						<h3>Automations that failed</h3>
						<ul class="plain">{#each failing as j (j.job)}<li><b>{j.job}</b>{j.problem ? `: ${j.problem}` : ''}</li>{/each}</ul>
					{/if}
					<p class="more"><a href="/automations">All automations ›</a></p>
				{/if}
			</section>
		</div>
	{/if}

	{#if days.value.length > 1}
		<h2 class="prev">Previous days</h2>
		<ul class="old">
			{#each days.value.slice(1, 15) as o (o.task.id)}
				<li>
					<button class="link" onclick={() => (openOld = openOld === o.task.id ? null : o.task.id)}>{o.task.title}</button>
					{#if openOld === o.task.id}<div class="page oldpage">{@html renderDescription(o.html)}</div>{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.morning { max-width: 820px; margin: 0 auto; padding: 16px 20px 40px; }
	.head h1 { display: flex; align-items: center; gap: 8px; font-size: 1.5rem; margin: 4px 0 2px; }
	.sub { margin: 0 0 14px; color: var(--text-faint); font-size: var(--fs-sm); }
	.bad { color: var(--danger, #d32f2f); font-weight: 600; }
	.ok { color: #2e7d32; }
	.flow { display: flex; flex-direction: column; gap: 14px; }
	.start { border-color: var(--accent, #3b82f6); }
	.startline { font-size: 1.1rem; margin: 0; }
	.warn { border-color: #e07000; }
	.fix { color: #e07000; font-size: var(--fs-sm); margin-top: 2px; }
	.focus { padding: 6px 0; border-bottom: 1px solid var(--border); }
	.focus:last-of-type { border-bottom: none; }
	.steps { margin: 6px 0 0; padding-left: 1.4em; }
	.steps li { padding: 2px 0; }
	.steps li.done, .steps li.done a { text-decoration: line-through; color: var(--text-faint); }
	.fold { text-decoration: none; color: var(--text-dim); margin-top: 8px; }
	.folded { padding: 8px 14px; }
	.more-list li { padding: 6px 0; border-bottom: 1px solid var(--border); }
	.tag { display: inline-block; font-size: var(--fs-xs, 0.75rem); border: 1px solid var(--border); border-radius: 4px; padding: 0 5px; margin-right: 6px; color: var(--text-dim); }
	.tag.birthday { color: #c2185b; border-color: #c2185b; }
	.tag.follow-up { color: #e07000; border-color: #e07000; }
	.card { border: 1px solid var(--border); border-radius: var(--radius, 8px); padding: 12px 14px; background: var(--bg-elevated, transparent); min-width: 0; }
	.card.wide { grid-column: 1 / -1; }
	.bad-card { border-color: var(--danger, #d32f2f); }
	h2 { display: flex; align-items: center; gap: 6px; font-size: 1.02rem; margin: 0 0 8px; }
	h3 { font-size: var(--fs-sm); color: var(--text-dim); margin: 12px 0 4px; text-transform: none; }
	.n { margin-left: auto; font-weight: 400; color: var(--text-faint); font-size: var(--fs-sm); }
	.checks, .plain, .old { list-style: none; padding: 0; margin: 0; }
	.checks li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; padding: 4px 0; border-bottom: 1px solid var(--border); }
	.checks li:last-child { border-bottom: none; }
	.checks label { display: flex; gap: 8px; align-items: baseline; cursor: pointer; flex: 1; min-width: 0; overflow-wrap: anywhere; }
	.checks li.done span { text-decoration: line-through; color: var(--text-faint); }
	.plain li { padding: 3px 0; overflow-wrap: anywhere; }
	.props li { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
	.path { font-family: ui-monospace, monospace; font-size: 0.82em; color: var(--text-faint); overflow-wrap: anywhere; }
	.title { font-weight: 600; margin: 0 0 2px; }
	.meta { color: var(--text-faint); font-size: var(--fs-sm); margin: 0; }
	.why { font-size: var(--fs-sm); margin: 6px 0; }
	.acts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
	.small { padding: 2px 10px; font-size: var(--fs-sm); }
	.more { font-size: var(--fs-sm); margin: 10px 0 0; }
	.acts .more { margin: 0 0 0 auto; }
	.stats { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
	.stats li { font-size: var(--fs-sm); color: var(--text-dim); }
	.stats b { display: block; font-size: 1.3rem; color: var(--text); }
	.page :global(ul) { padding-left: 1.2em; }
	.page :global(li) { margin: 3px 0; }
	.page :global(p) { margin: 10px 0 4px; }
	.prev { font-size: 1.02rem; margin: 28px 0 8px; }
	.oldpage { font-size: 0.92em; opacity: 0.9; border-left: 3px solid var(--border, #ddd); padding-left: 10px; }
	.link { background: none; border: none; padding: 4px 0; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; }
	.muted { opacity: 0.7; }
</style>
