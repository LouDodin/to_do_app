<script lang="ts">
	// Claude usage page: the 5-hour and week % over time (one % axis), with the night and the away shifts shaded,
	// and a crosshair that shows the readings under the pointer.
	import type { Point } from '$lib/utils/usageData';

	let { pts, from, to, shifts = [] }: { pts: Point[]; from: number; to: number; shifts?: { start: number; end: number }[] } = $props();

	const W = 720, H = 220, L = 34, R = 64, T = 10, B = 24;
	const x = (t: number) => L + ((t - from) / Math.max(1, to - from)) * (W - L - R);
	const y = (v: number) => T + (1 - Math.min(100, Math.max(0, v)) / 100) * (H - T - B);

	// A gap of more than 50 min (Mac asleep) breaks the line instead of drawing across it.
	function path(key: 'five' | 'week'): string {
		let d = '';
		let prev = 0;
		for (const p of pts) {
			d += `${!d || p.t - prev > 50 * 60000 ? 'M' : 'L'}${x(p.t).toFixed(1)},${y(p[key]).toFixed(1)}`;
			prev = p.t;
		}
		return d;
	}
	const five = $derived(path('five'));
	const week = $derived(path('week'));
	const last = $derived(pts.at(-1));
	const days = $derived((to - from) / 86400e3);
	const ticks = $derived.by(() => {
		const out: { t: number; label: string }[] = [];
		const step = days <= 1.5 ? 3 * 3600e3 : days <= 10 ? 86400e3 : 7 * 86400e3;
		const start = new Date(from);
		if (step >= 86400e3) start.setHours(0, 0, 0, 0);
		else start.setMinutes(0, 0, 0);
		for (let t = start.getTime(); t <= to; t += step) {
			if (t < from) continue;
			const dt = new Date(t);
			out.push({ t, label: step < 86400e3 ? `${String(dt.getHours()).padStart(2, '0')}:00` : dt.toLocaleDateString('en-GB', step > 86400e3 ? { day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric' }) });
		}
		return out;
	});

	let hover = $state<Point | null>(null);
	let svg: SVGSVGElement | undefined = $state();
	function move(e: PointerEvent) {
		if (!svg || !pts.length) return;
		const r = svg.getBoundingClientRect();
		const t = from + (((e.clientX - r.left) / r.width) * W - L) / (W - L - R) * (to - from);
		let best = pts[0];
		for (const p of pts) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
		hover = Math.abs(best.t - t) < 3 * 3600e3 ? best : null;
	}
	const who = ['you or nobody', 'Night shift', 'away shift'];
	const fmt = (t: number) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
</script>

<div class="wrap">
	<svg bind:this={svg} viewBox="0 0 {W} {H}" role="img" aria-label="5-hour and week use over time" onpointermove={move} onpointerleave={() => (hover = null)}>
		{#each shifts as s, i (i)}
			{#if s.end > from && s.start < to}
				<rect class="shift" x={x(Math.max(from, s.start))} y={T} width={Math.max(1, x(Math.min(to, s.end)) - x(Math.max(from, s.start)))} height={H - T - B} />
			{/if}
		{/each}
		{#each [0, 25, 50, 75, 100] as g (g)}
			<line class="grid" x1={L} x2={W - R} y1={y(g)} y2={y(g)} />
			<text class="ax" x={L - 6} y={y(g) + 4} text-anchor="end">{g}</text>
		{/each}
		{#each ticks as k (k.t)}
			<text class="ax" x={x(k.t)} y={H - 6} text-anchor="middle">{k.label}</text>
		{/each}
		<path class="l five" d={five} />
		<path class="l week" d={week} />
		{#if last}
			<circle class="dot five" cx={x(last.t)} cy={y(last.five)} r="4" />
			<circle class="dot week" cx={x(last.t)} cy={y(last.week)} r="4" />
			<text class="lab" x={x(last.t) + 8} y={y(last.five) + (Math.abs(y(last.five) - y(last.week)) < 14 && last.five < last.week ? 10 : 4)}>5-hour {last.five} %</text>
			<text class="lab" x={x(last.t) + 8} y={y(last.week) + (Math.abs(y(last.five) - y(last.week)) < 14 && last.five >= last.week ? 10 : 4)}>week {last.week} %</text>
		{/if}
		{#if hover}
			<line class="cross" x1={x(hover.t)} x2={x(hover.t)} y1={T} y2={H - B} />
			<circle class="dot five" cx={x(hover.t)} cy={y(hover.five)} r="4" />
			<circle class="dot week" cx={x(hover.t)} cy={y(hover.week)} r="4" />
		{/if}
	</svg>
	{#if hover}
		<div class="tip" style="left:{Math.min(82, Math.max(18, (x(hover.t) / W) * 100))}%">
			<b>{fmt(hover.t)}</b>
			<span><i class="sw five"></i>5-hour window {hover.five} %</span>
			<span><i class="sw week"></i>week {hover.week} %</span>
			<span class="dim">running: {who[hover.who] ?? '?'}</span>
		</div>
	{/if}
</div>

<style>
	.wrap { position: relative; }
	svg { width: 100%; height: auto; display: block; touch-action: pan-y; }
	.grid { stroke: var(--border); stroke-width: 1; }
	.ax { fill: var(--text-faint); font-size: 11px; }
	.lab { fill: var(--text-dim); font-size: 11px; }
	.l { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
	.five { stroke: var(--u-five); }
	.week { stroke: var(--u-week); }
	.dot { stroke: var(--bg); stroke-width: 2; }
	.dot.five { fill: var(--u-five); }
	.dot.week { fill: var(--u-week); }
	.shift { fill: var(--bg-elevated); }
	.cross { stroke: var(--text-faint); stroke-width: 1; stroke-dasharray: 3 3; }
	.tip { position: absolute; top: 4px; transform: translateX(-50%); background: var(--bg); border: 1px solid var(--border-strong); border-radius: var(--radius); box-shadow: var(--shadow-pop); padding: 6px 9px; font-size: var(--fs-xs); display: flex; flex-direction: column; gap: 2px; pointer-events: none; white-space: nowrap; }
	.tip .dim { color: var(--text-dim); }
	.sw { display: inline-block; width: 10px; height: 3px; border-radius: 2px; margin-right: 6px; vertical-align: middle; }
	.sw.five { background: var(--u-five); }
	.sw.week { background: var(--u-week); }
</style>
