// Claude usage (14 Dec 2026, Lou: "a page where I can have a view on my usage of Claude, with cool graphs").
// The Mac writes it every 15 minutes (~/automations/orga/bin/usage_feed.py) into the hidden project "Mac data",
// task "Claude usage", as <pre data-orga-json="usage/1">BASE64 of the UTF-8 JSON</pre>, the same way as Morning.
// Every field is optional: what is missing is not shown.

export interface UsageNow {
	five_hour?: number;
	week?: number;
	five_hour_resets_at?: string;
	week_resets_at?: string;
	read?: string;
}

/** [minute since epoch, 5-hour %, week %, who (0 Lou or nobody, 1 night, 2 away/auto shift), Lou active 0/1] */
export type Reading = [number, number, number, number, number];

export interface UsageData {
	schema?: string;
	now?: UsageNow | null;
	readings?: Reading[];
	/** day (YYYY-MM-DD) -> automated / manual -> "kind (job)" -> units (≈ cost-weighted millions of tokens) */
	days?: Record<string, { automated?: Record<string, number>; manual?: Record<string, number> }>;
	/** "YYYY-MM-DDTHH" -> [automated, manual] units */
	hours?: Record<string, [number, number]>;
	week_pct_est?: Record<string, { automated?: number; manual?: number; unattributed?: number }>;
	fit?: { pct5_per_unit?: number; pctw_per_unit?: number; reliable?: boolean; note?: string };
	split_updated?: string;
	expected_5h?: Record<string, Record<string, number>>;
	reserve?: { reserve_5h?: number; reserve_week?: number };
	away?: { start?: string; end?: string; source?: string; status?: string }[];
}

const BLOCK = /<pre[^>]*data-orga-json="usage\/(\d+)"[^>]*>([\s\S]*?)<\/pre>/i;

function fromBase64(b64: string): string {
	const clean = b64.replace(/\s+/g, '').replace(/&#43;|&#x2B;/gi, '+').replace(/&#61;|&#x3D;/gi, '=');
	const bin = atob(clean);
	return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function parseUsage(description: string | null | undefined): UsageData | null {
	const m = BLOCK.exec(description ?? '');
	if (!m) return null;
	try {
		const d = JSON.parse(fromBase64(m[2]));
		return d && typeof d === 'object' ? (d as UsageData) : null;
	} catch {
		return null;
	}
}

/** "night review (night-shift)" -> "night review" */
export const kindName = (k: string) => k.replace(/\s*\([^)]*\)\s*$/, '').trim() || k;

export interface Point {
	t: number; // ms
	five: number;
	week: number;
	who: number;
}

export function points(d: UsageData | null, fromMs = 0): Point[] {
	return (d?.readings ?? [])
		.filter((r) => Array.isArray(r) && typeof r[1] === 'number')
		.map((r) => ({ t: r[0] * 60000, five: r[1], week: r[2], who: r[3] ?? 0 }))
		.filter((p) => p.t >= fromMs)
		.sort((a, b) => a.t - b.t);
}

/** Each week (a week ends at its Thursday reset), the highest week % read in it: what the week used. The weeks are
 * counted back from the current reset in steps of 7 days, so a noisy reading never splits a week. */
export function weeks(d: UsageData | null, now = Date.now()): { end: number; used: number; partial: boolean }[] {
	const ps = points(d);
	let reset = Date.parse(d?.now?.week_resets_at ?? '');
	if (!ps.length) return [];
	if (!reset) {
		// no reset known: next Thursday 13:00 local time
		const x = new Date(now);
		x.setHours(13, 0, 0, 0);
		x.setDate(x.getDate() + ((4 - x.getDay() + 7) % 7));
		reset = x.getTime() <= now ? x.getTime() + 7 * 86400e3 : x.getTime();
	}
	const W = 7 * 86400e3;
	const byEnd = new Map<number, number>();
	for (const p of ps) {
		const end = reset - Math.floor((reset - p.t) / W) * W; // the first reset after this reading
		byEnd.set(end, Math.max(byEnd.get(end) ?? 0, p.week));
	}
	const first = ps[0].t;
	return [...byEnd.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([end, used]) => ({ end, used, partial: end > now || first > end - W + 3600e3 }));
}

/** Straight line through this week's readings: the week % at the reset if the pace stays the same. */
export function projectedWeek(d: UsageData | null, now = Date.now()): number | null {
	const resets = Date.parse(d?.now?.week_resets_at ?? '');
	const week = d?.now?.week;
	if (!resets || week === undefined) return null;
	const start = resets - 7 * 86400e3;
	const elapsed = now - start;
	if (elapsed < 6 * 3600e3) return null; // too early in the week to say
	return Math.round(week + (week / elapsed) * Math.max(0, resets - now));
}

export interface DayRow {
	day: string;
	automated: number;
	manual: number;
	/** ≈ % of the week (estimate from the local logs), when the fit is known */
	autoPct?: number;
	ownPct?: number;
	unattributed?: number;
}

export function dayRows(d: UsageData | null, nDays: number, today = new Date()): DayRow[] {
	const per = d?.fit?.pctw_per_unit;
	const rows: DayRow[] = [];
	for (let i = nDays - 1; i >= 0; i--) {
		const x = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
		const day = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
		const v = d?.days?.[day];
		const sum = (r?: Record<string, number>) => Object.values(r ?? {}).reduce((s, n) => s + (n || 0), 0);
		const automated = sum(v?.automated);
		const manual = sum(v?.manual);
		const est = d?.week_pct_est?.[day];
		rows.push({
			day,
			automated,
			manual,
			autoPct: est?.automated ?? (per ? automated * per : undefined),
			ownPct: est?.manual ?? (per ? manual * per : undefined),
			unattributed: est?.unattributed
		});
	}
	return rows;
}

/** Total units by kind over the days given, automated and own apart, biggest first. */
export function kinds(d: UsageData | null, days: string[]): { kind: string; auto: boolean; units: number }[] {
	const m = new Map<string, { kind: string; auto: boolean; units: number }>();
	for (const day of days) {
		const v = d?.days?.[day];
		for (const [auto, r] of [
			[true, v?.automated],
			[false, v?.manual]
		] as const)
			for (const [k, n] of Object.entries(r ?? {})) {
				const key = `${auto ? 'a' : 'm'}:${kindName(k)}`;
				const e = m.get(key) ?? { kind: kindName(k), auto, units: 0 };
				e.units += n || 0;
				m.set(key, e);
			}
	}
	return [...m.values()].filter((e) => e.units > 0).sort((a, b) => b.units - a.units);
}

/** Hour-by-day grid of the local use (units, automated + own) for the last nDays days. */
export function hourGrid(d: UsageData | null, nDays: number, today = new Date()): { day: string; cells: number[] }[] {
	return dayRows(null, nDays, today).map(({ day }) => ({
		day,
		cells: Array.from({ length: 24 }, (_, h) => {
			const v = d?.hours?.[`${day}T${String(h).padStart(2, '0')}`];
			return v ? (v[0] || 0) + (v[1] || 0) : 0;
		})
	}));
}

/** "in 2 h 10 min", "in 3 days" */
export function until(iso: string | undefined, now = Date.now()): string {
	const t = Date.parse(iso ?? '');
	if (!t) return '';
	const min = Math.max(0, Math.round((t - now) / 60000));
	if (min < 60) return `in ${min} min`;
	if (min < 48 * 60) return `in ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
	return `in ${Math.round(min / 1440)} days`;
}
