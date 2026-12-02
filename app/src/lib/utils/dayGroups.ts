// Tasks grouped by a day, the latest first (2 Dec 2026): the Completed page (day completed) and
// the Bin (day deleted) show them the same way. Pure, tested.
export function dayName(iso: string, now = new Date()): string {
	if (!iso || Number.isNaN(Date.parse(iso))) return 'Earlier';
	const d = new Date(iso);
	const today = new Date(now);
	today.setHours(0, 0, 0, 0);
	const diff = Math.round((today.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
	if (diff <= 0) return 'Today';
	if (diff === 1) return 'Yesterday';
	return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}

/** Items already sorted latest first → [{ name, items }] by consecutive day. */
export function byDay<T>(items: T[], when: (x: T) => string, now = new Date()): { name: string; items: T[] }[] {
	const out: { name: string; items: T[] }[] = [];
	for (const x of items) {
		const n = dayName(when(x), now);
		if (out.at(-1)?.name === n) out.at(-1)!.items.push(x);
		else out.push({ name: n, items: [x] });
	}
	return out;
}
