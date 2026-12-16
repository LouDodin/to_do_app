<script lang="ts">
	// Claude usage (14 Dec 2026, Lou: "a page where I can have a view on my usage of Claude, with cool graphs").
	// Data: the Mac's 15-minute readings of claude /usage and its split of the local use (automated jobs vs Lou's own,
	// by kind), sent once a day by the morning chain into the hidden project "Mac data" (stores/usage.svelte.ts). Shown in the menu
	// only to accounts that get those data.
	import Icon from '$lib/components/Icon.svelte';
	import UsageLine from '$lib/components/UsageLine.svelte';
	import { usageFeed } from '$lib/stores/usage.svelte';
	import { points, weeks, projectedWeek, dayRows, kinds, hourGrid, until, type DayRow } from '$lib/utils/usageData';

	const feed = usageFeed();
	const d = $derived(feed.value);

	let range = $state<7 | 30>(7);
	let tick = $state(Date.now());
	$effect(() => {
		const id = setInterval(() => (tick = Date.now()), 60000);
		return () => clearInterval(id);
	});

	const now = $derived(d?.now ?? null);
	const from = $derived(tick - range * 86400e3);
	const pts = $derived(points(d, from));
	const shifts = $derived(
		(d?.away ?? [])
			.map((w) => ({ start: Date.parse(w.start ?? ''), end: Date.parse(w.end ?? '') }))
			.filter((w) => w.start && w.end)
	);
	const wk = $derived(weeks(d).slice(-6));
	const proj = $derived(projectedWeek(d, tick));
	const rows = $derived(dayRows(d, range === 7 ? 7 : 30));
	const today = $derived(rows.at(-1));
	const kindRows = $derived.by(() => {
		const all = kinds(d, rows.map((r) => r.day));
		const top = all.slice(0, 7);
		const rest = all.slice(7).reduce((s, k) => s + k.units, 0);
		return rest > 0 ? [...top, { kind: 'other', auto: false, units: rest, other: true }] : top;
	});
	const kindTotal = $derived(kindRows.reduce((s, k) => s + k.units, 0));
	const grid = $derived(hourGrid(d, range === 7 ? 7 : 14));
	const gridMax = $derived(Math.max(0.0001, ...grid.flatMap((g) => g.cells)));
	const usePct = $derived(rows.some((r) => r.autoPct !== undefined));
	const val = (r: DayRow, k: 'auto' | 'own') => (usePct ? ((k === 'auto' ? r.autoPct : r.ownPct) ?? 0) : k === 'auto' ? r.automated : r.manual);
	const dayMax = $derived(Math.max(0.0001, ...rows.map((r) => val(r, 'auto') + val(r, 'own'))));
	const unit = $derived(usePct ? '% of the week' : 'units');
	const round = (n: number) => (n >= 10 ? `${Math.round(n)}` : n > 0 && n < 0.1 ? '< 0.1' : `${Math.round(n * 10) / 10}`);
	const dayLabel = (day: string, long = false) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric', month: 'short' } : range === 7 ? { weekday: 'short' } : { day: 'numeric' });
	const time = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
	const level = (v: number, warn = 70, bad = 90) => (v >= bad ? 'bad' : v >= warn ? 'warn' : '');

	let tableView = $state(false);
	let hoverDay = $state<DayRow | null>(null);
	let hoverCell = $state<{ day: string; h: number; v: number } | null>(null);
</script>

<svelte:head>
	<title>Claude usage — Orga</title>
</svelte:head>

<section class="usage">
	<h1><Icon name="gauge" size={22} /> Claude usage</h1>
	{#if !d}
		<p class="sub">No usage data yet. The Mac sends them once a day, with the morning page.</p>
	{:else}
		<p class="sub">Last reading {time(now?.read)} · from the Mac's readings of the Claude plan's limits and its own Claude logs</p>

		<div class="filters" role="group" aria-label="Period">
			<button class:on={range === 7} onclick={() => (range = 7)}>7 days</button>
			<button class:on={range === 30} onclick={() => (range = 30)}>30 days</button>
		</div>

		<div class="tiles">
			<div class="tile">
				<span class="k">5-hour window</span>
				<span class="v {level(now?.five_hour ?? 0)}">{now?.five_hour ?? '–'} %</span>
				<div class="meter"><span class="five" style="width:{Math.min(100, now?.five_hour ?? 0)}%"></span></div>
				<span class="m">resets {until(now?.five_hour_resets_at, tick)}</span>
			</div>
			<div class="tile">
				<span class="k">This week</span>
				<span class="v {level(now?.week ?? 0)}">{now?.week ?? '–'} %</span>
				<div class="meter"><span class="week" style="width:{Math.min(100, now?.week ?? 0)}%"></span></div>
				<span class="m">resets {until(now?.week_resets_at, tick)} (Thursdays 13:00)</span>
			</div>
			<div class="tile">
				<span class="k">At the reset, at this pace</span>
				<span class="v {level(proj ?? 0, 85, 100)}">{proj === null ? '–' : `${proj} %`}</span>
				<span class="m">{proj === null ? 'too early in the week' : proj >= 100 ? 'the limit would be reached before Thursday' : `${100 - proj} % would be left`}</span>
			</div>
			{#if today && (today.automated || today.manual)}
				<div class="tile">
					<span class="k">Today on the Mac{#if d.split_updated && d.split_updated.slice(0, 10) === today.day}, until {time(d.split_updated)}{/if}</span>
					<div class="split" aria-label="Today: you and the automations">
						<span class="own" style="flex:{today.manual}"></span><span class="auto" style="flex:{today.automated}"></span>
					</div>
					<span class="m"><i class="sw own"></i>you {Math.round((today.manual / (today.manual + today.automated)) * 100)} % · <i class="sw auto"></i>automations {Math.round((today.automated / (today.manual + today.automated)) * 100)} %</span>
				</div>
			{/if}
		</div>

		<div class="card">
			<h2>Over time</h2>
			<p class="note"><i class="sw five"></i>5-hour window · <i class="sw week"></i>week · grey bands: away shifts. The line breaks while the Mac sleeps.</p>
			{#if pts.length > 1}
				<UsageLine {pts} {from} to={tick} {shifts} />
			{:else}
				<p class="note">Not enough readings in this period yet.</p>
			{/if}
		</div>

		<div class="cols">
			<div class="card">
				<h2>Each week</h2>
				<p class="note">The highest week % before each Thursday reset.</p>
				<div class="wbars">
					{#each wk as w (w.end)}
						<div class="wb" title="{w.used} % used{w.partial ? ' (week not complete in the readings)' : ''}">
							<span class="wv">{w.used} %</span>
							<div class="col"><span class="fill {w.partial ? 'partial' : ''} {level(w.used, 85, 100)}" style="height:{Math.min(100, w.used)}%"></span></div>
							<span class="wl">to {new Date(w.end).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
						</div>
					{/each}
				</div>
				<p class="note">Lighter: a week still running, or one that started before the readings did.</p>
			</div>

			<div class="card">
				<h2>What it was used for</h2>
				<p class="note">Claude on the Mac, last {range} days, by kind of task.</p>
				{#if kindRows.length}
					<ul class="kinds">
						{#each kindRows as k (k.kind + k.auto)}
							<li>
								<span class="kl"><i class="sw {'other' in k ? 'other' : k.auto ? 'auto' : 'own'}"></i>{k.kind}</span>
								<span class="kb"><span class={'other' in k ? 'other' : k.auto ? 'auto' : 'own'} style="width:{(k.units / kindRows[0].units) * 100}%"></span></span>
								<span class="kv">{Math.round((k.units / kindTotal) * 100)} %</span>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="note">Nothing recorded in this period.</p>
				{/if}
			</div>
		</div>

		<div class="card">
			<div class="head">
				<h2>Each day: you and the automations</h2>
				<button class="link" onclick={() => (tableView = !tableView)}>{tableView ? 'Show the chart' : 'Show as a table'}</button>
			</div>
			<p class="note"><i class="sw own"></i>you · <i class="sw auto"></i>automations{#if usePct}&nbsp;· in ≈ % of the week (estimate){/if}</p>
			{#if tableView}
				<table>
					<thead><tr><th>Day</th><th>You</th><th>Automations</th>{#if usePct}<th>Not on the Mac</th>{/if}</tr></thead>
					<tbody>
						{#each [...rows].reverse() as r (r.day)}
							<tr><td>{dayLabel(r.day, true)}</td><td>{round(val(r, 'own'))}</td><td>{round(val(r, 'auto'))}</td>{#if usePct}<td>{r.unattributed === undefined ? '' : round(r.unattributed)}</td>{/if}</tr>
						{/each}
					</tbody>
				</table>
				<p class="note">In {unit}.</p>
			{:else}
				<div class="dbars" class:dense={range === 30} role="img" aria-label="Use each day, you and the automations">
					{#each rows as r (r.day)}
						<div class="db" role="presentation" onpointerenter={() => (hoverDay = r)} onpointerleave={() => (hoverDay = null)}>
							<div class="col">
								<span class="auto" style="height:{(val(r, 'auto') / dayMax) * 100}%"></span>
								<span class="own" style="height:{(val(r, 'own') / dayMax) * 100}%"></span>
							</div>
							<span class="wl">{dayLabel(r.day)}</span>
						</div>
					{/each}
				</div>
				<p class="tipline">
					{#if hoverDay}
						<b>{dayLabel(hoverDay.day, true)}</b>: you {round(val(hoverDay, 'own'))}, automations {round(val(hoverDay, 'auto'))} {unit}{#if hoverDay.unattributed}, not on the Mac (claude.ai, phone, cloud) ≈ {round(hoverDay.unattributed)} %{/if}
					{:else}
						Point at a day for its numbers.
					{/if}
				</p>
			{/if}
		</div>

		<div class="card">
			<h2>When in the day</h2>
			<p class="note">Claude on the Mac by hour, last {grid.length} days; darker = more.</p>
			<div class="heat" role="img" aria-label="Use by hour of the day">
				{#each grid as g (g.day)}
					<span class="hl">{new Date(`${g.day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</span>
					{#each g.cells as v, h (h)}
						<span class="cell" role="presentation" style="--a:{v ? 0.12 + 0.88 * Math.sqrt(v / gridMax) : 0}" onpointerenter={() => (hoverCell = { day: g.day, h, v })} onpointerleave={() => (hoverCell = null)}></span>
					{/each}
				{/each}
				<span></span>
				{#each Array(24) as _, h (h)}<span class="hh">{h % 3 === 0 ? h : ''}</span>{/each}
			</div>
			<p class="tipline">
				{#if hoverCell}
					<b>{dayLabel(hoverCell.day, true)}, {hoverCell.h}:00–{hoverCell.h + 1}:00</b>: {hoverCell.v ? `${round(d?.fit?.pctw_per_unit ? hoverCell.v * d.fit.pctw_per_unit : hoverCell.v)} ${d?.fit?.pctw_per_unit ? '% of the week (estimate)' : 'units'}` : 'nothing'}
				{:else}
					Point at an hour for its number.
				{/if}
			</p>
		</div>

		<p class="foot">
			The 5-hour and week % are the plan's own figures. The split between you and the automations, the kinds and the hours come from the Mac's Claude logs; turning them into % of the week is an estimate{#if d.fit?.reliable === false} (not reliable yet){/if}. Chats on claude.ai, the phone and cloud sessions leave no log on the Mac: they count in the % but not in the split.{#if d.split_updated}&nbsp;Split updated {new Date(d.split_updated).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}.{/if}
		</p>
	{/if}
</section>

<style>
	.usage {
		max-width: 980px; margin: 0 auto; padding: 16px 20px 40px;
		--u-own: #257de0; --u-auto: #f47230; --u-week: #6a4ce2; --u-five: #00b894; --u-other: #a1a1aa;
	}
	:global(:root[data-theme='black']) .usage { --u-own: #338ced; --u-auto: #e76624; --u-week: #9887ef; --u-five: #00a888; --u-other: #52525b; }
	h1 { display: flex; align-items: center; gap: 8px; font-size: 1.5rem; margin: 4px 0 2px; }
	h2 { font-size: var(--fs-md); margin: 0 0 2px; }
	.sub, .note, .foot, .tipline { color: var(--text-dim); font-size: var(--fs-sm); margin: 2px 0 8px; }
	.foot { color: var(--text-faint); font-size: var(--fs-xs); margin-top: 16px; }
	.tipline { min-height: 1.4em; margin: 6px 0 0; }
	.filters { display: flex; gap: 4px; margin: 10px 0 14px; }
	.filters button { border: 1px solid var(--border-strong); background: var(--bg); color: var(--text-dim); border-radius: var(--radius); padding: 4px 12px; font-size: var(--fs-sm); cursor: pointer; }
	.filters button.on { background: var(--accent); color: var(--accent-contrast); border-color: var(--accent); }
	.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 12px; }
	.tile, .card { border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 12px 14px; background: var(--bg); }
	.card { margin-bottom: 12px; }
	.tile { display: flex; flex-direction: column; gap: 4px; }
	.k { font-size: var(--fs-xs); color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.04em; }
	.v { font-size: 1.9rem; font-weight: 650; line-height: 1.1; font-variant-numeric: tabular-nums; }
	.v.warn { color: #b26a00; }
	.v.bad { color: var(--danger); }
	.m { font-size: var(--fs-xs); color: var(--text-dim); }
	.meter { height: 6px; border-radius: 3px; background: var(--bg-elevated); overflow: hidden; }
	.meter span { display: block; height: 100%; border-radius: 3px; }
	.meter .five { background: var(--u-five); }
	.meter .week { background: var(--u-week); }
	.split { display: flex; gap: 2px; height: 22px; margin: 8px 0 4px; }
	.split span { border-radius: 4px; min-width: 2px; }
	.own { background: var(--u-own); }
	.auto { background: var(--u-auto); }
	.other { background: var(--u-other); }
	.sw { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
	.sw.own { background: var(--u-own); }
	.sw.auto { background: var(--u-auto); }
	.sw.other { background: var(--u-other); }
	.sw.five { background: var(--u-five); height: 3px; vertical-align: 2px; }
	.sw.week { background: var(--u-week); height: 3px; vertical-align: 2px; }
	.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
	.cols .card { margin-bottom: 12px; }
	@media (max-width: 720px) { .cols { grid-template-columns: 1fr; } }
	.wbars, .dbars { display: flex; align-items: flex-end; gap: 8px; height: 170px; padding-top: 4px; }
	.dbars.dense { gap: 2px; }
	.wb, .db { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 3px; height: 100%; min-width: 0; }
	.col { flex: 1; width: 100%; max-width: 46px; display: flex; flex-direction: column-reverse; justify-content: flex-start; gap: 2px; border-bottom: 1px solid var(--border-strong); }
	.col span { display: block; width: 100%; border-radius: 4px 4px 0 0; min-height: 0; }
	.wb .fill { background: var(--u-week); }
	.wb .fill.partial { opacity: 0.45; }
	.wb .fill.bad { background: var(--danger); }
	.wv { font-size: var(--fs-xs); color: var(--text-dim); font-variant-numeric: tabular-nums; }
	.wl { font-size: var(--fs-2xs, 10px); color: var(--text-faint); white-space: nowrap; }
	.db:hover .col { background: var(--bg-hover); }
	.kinds { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
	.kinds li { display: grid; grid-template-columns: minmax(110px, 40%) 1fr 40px; align-items: center; gap: 8px; font-size: var(--fs-sm); }
	.kl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.kb { height: 10px; }
	.kb span { display: block; height: 100%; border-radius: 0 4px 4px 0; min-width: 2px; }
	.kv { text-align: right; color: var(--text-dim); font-variant-numeric: tabular-nums; }
	.head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
	.link { background: none; border: none; color: var(--text-dim); text-decoration: underline; cursor: pointer; font-size: var(--fs-sm); padding: 0; }
	table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
	th, td { text-align: right; padding: 4px 8px; border-bottom: 1px solid var(--border); font-variant-numeric: tabular-nums; }
	th:first-child, td:first-child { text-align: left; }
	th { color: var(--text-dim); font-weight: 500; }
	.heat { display: grid; grid-template-columns: 52px repeat(24, 1fr); gap: 2px; align-items: center; }
	.cell { aspect-ratio: 1.6; border-radius: 3px; background: color-mix(in srgb, var(--u-own) calc(var(--a) * 100%), var(--bg-elevated)); }
	.cell:hover { outline: 2px solid var(--text-faint); }
	.hl, .hh { font-size: var(--fs-2xs, 10px); color: var(--text-faint); white-space: nowrap; }
	.hh { text-align: left; }
</style>
