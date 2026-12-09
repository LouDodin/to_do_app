<script lang="ts">
	// Automations (9 Dec 2026, Lou: the feedback of every automation as a real page). Every automation of the
	// Mac and of the night, as the Mac reported it on each Morning page: today's result first (failures at
	// the top, with the problem and where its log is), then a strip of the last 14 days, so what keeps
	// failing shows at a glance. For each one: what it did last time and what it needs from Lou (Lou, 9 Dec
	// 2026: "the report of automations doesn't give useful things"). Read-only: the fixes happen on the Mac (the Night shift fixes what breaks).
	import { morningDays } from '$lib/stores/morning.svelte';
	import { jobHistory } from '$lib/utils/morningData';
	import Icon from '$lib/components/Icon.svelte';

	const days = morningDays();
	const recent = $derived(days.value.slice(0, 14).map((d) => ({ day: d.day, data: d.data })));
	const rows = $derived(jobHistory(recent));
	const latest = $derived(days.value[0]);
	const now = $derived(new Map((latest?.data?.automations ?? []).map((j) => [j.job, j])));
	const needing = $derived((latest?.data?.automations ?? []).filter((j) => j.needs));
	const withData = $derived(recent.filter((d) => d.data).length);
	const short = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
</script>

<svelte:head>
	<title>Automations — Orga</title>
</svelte:head>

<section class="auto">
	<h1><Icon name="gauge" size={22} /> Automations</h1>
	{#if !rows.length}
		<p class="muted">
			{days.value.length ? 'The Morning pages so far carry no automation data: it starts with the next night.' : 'No Morning page yet: the Mac writes one every night.'}
		</p>
	{:else}
		<p class="sub">As reported on the Morning page of {latest ? short(latest.day) : '—'} · history over {withData} day{withData > 1 ? 's' : ''}</p>
		{#if needing.length}
			<div class="needbox">
				<b>The automations need you</b>
				<ul>{#each needing as j (j.job)}<li><b>{j.job}</b>: {j.needs}</li>{/each}</ul>
			</div>
		{/if}
		<table>
			<thead>
				<tr><th>Automation</th><th>Today</th><th class="hist">Last {recent.length} days (newest on the left)</th></tr>
			</thead>
			<tbody>
				{#each rows as r (r.job)}
					{@const j = now.get(r.job)}
					<tr class:fail={j && !j.ok}>
						<td class="job">
							{r.job}
							{#if j?.did}<div class="did">{j.did}</div>{/if}
							{#if j?.needs}<div class="needs">Needs you: {j.needs}</div>{/if}
							{#if j && !j.ok}
								<div class="problem">{j.problem ?? 'failed'}{#if j.log}<span class="path"> · {j.log}</span>{/if}</div>
							{:else if j?.last}<div class="meta">last run {j.last}</div>{/if}
						</td>
						<td>{#if !j}<span class="meta">not listed</span>{:else if j.ok}<span class="ok">OK</span>{:else}<span class="bad">failed</span>{/if}</td>
						<td class="hist">
							<span class="strip">
								{#each r.days as d, i (i)}
									<span class="dot" class:ok={d.ok === true} class:bad={d.ok === false} title="{short(d.day)}: {d.ok === null ? 'no data' : d.ok ? 'OK' : `failed${d.problem ? `: ${d.problem}` : ''}`}"></span>
								{/each}
							</span>
							{#if r.failures}<span class="meta"> {r.failures} failure{r.failures > 1 ? 's' : ''}</span>{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<p class="meta foot">Logs and the journal of every action are on the Mac (~/automations, ~/Daily_reports/Journal.html).</p>
	{/if}
</section>

<style>
	.auto { max-width: 980px; margin: 0 auto; padding: 16px 20px 40px; }
	h1 { display: flex; align-items: center; gap: 8px; font-size: 1.5rem; margin: 4px 0 2px; }
	.sub { margin: 0 0 14px; color: var(--text-faint); font-size: var(--fs-sm); }
	table { width: 100%; border-collapse: collapse; }
	th { text-align: left; font-size: var(--fs-sm); color: var(--text-faint); font-weight: 500; padding: 6px 8px; border-bottom: 1px solid var(--border); }
	td { padding: 7px 8px; border-bottom: 1px solid var(--border); vertical-align: top; font-size: var(--fs-sm); }
	tr.fail td { background: color-mix(in srgb, var(--danger, #d32f2f) 7%, transparent); }
	.job { overflow-wrap: anywhere; }
	.did { color: var(--text-dim); margin-top: 2px; }
	.needs { color: #e07000; margin-top: 2px; font-weight: 500; }
	.problem { color: var(--danger, #d32f2f); margin-top: 2px; }
	.path { font-family: ui-monospace, monospace; font-size: 0.85em; color: var(--text-faint); }
	.meta { color: var(--text-faint); font-size: var(--fs-sm); }
	.ok { color: #2e7d32; }
	.bad { color: var(--danger, #d32f2f); font-weight: 600; }
	.strip { display: inline-flex; gap: 3px; vertical-align: middle; }
	.dot { width: 10px; height: 10px; border-radius: 2px; background: var(--border); }
	.dot.ok { background: #66bb6a; }
	.dot.bad { background: var(--danger, #d32f2f); }
	.needbox { border: 1px solid #e07000; border-radius: var(--radius, 8px); padding: 10px 14px; margin-bottom: 14px; font-size: var(--fs-sm); }
	.needbox ul { margin: 6px 0 0; padding-left: 1.2em; }
	.foot { margin-top: 14px; }
	.muted { opacity: 0.7; }
	@media (max-width: 640px) { .hist { display: none; } }
</style>
