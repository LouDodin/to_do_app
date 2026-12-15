// Sorting a table by any of its columns (14 Dec 2026, Lou: "re-order biblio by each column. same for
// library"). A click on a heading sorts by it, a second click reverses, a third goes back to the page's
// own order. Empty cells stay at the bottom either way. Pure, tested.
export type SortDir = 'asc' | 'desc';
export type ColumnSort = { key: string; dir: SortDir } | null;

const collator = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' });
const text = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v)).trim();

/** Sorted copy; ties keep their order (the page's own order). */
export function sortRows<T>(rows: T[], value: (r: T) => unknown, dir: SortDir): T[] {
	return rows
		.map((r, i) => ({ r, i, v: text(value(r)) }))
		.sort((a, b) => {
			if (!a.v || !b.v) return (a.v ? -1 : b.v ? 1 : 0) || a.i - b.i;
			return (dir === 'asc' ? collator.compare(a.v, b.v) : collator.compare(b.v, a.v)) || a.i - b.i;
		})
		.map((x) => x.r);
}

/** The sort after a click on a column: first its natural direction (newest first for dates), then reversed, then none. */
export function nextSort(cur: ColumnSort, key: string, first: SortDir = 'asc'): ColumnSort {
	if (cur?.key !== key) return { key, dir: first };
	return cur.dir === first ? { key, dir: first === 'asc' ? 'desc' : 'asc' } : null;
}

export function loadSort(page: string): ColumnSort {
	try {
		const s = JSON.parse(localStorage.getItem(`orga_sort_${page}`) ?? 'null');
		return s && typeof s.key === 'string' && (s.dir === 'asc' || s.dir === 'desc') ? s : null;
	} catch {
		return null;
	}
}
export function saveSort(page: string, s: ColumnSort): void {
	try {
		if (s) localStorage.setItem(`orga_sort_${page}`, JSON.stringify(s));
		else localStorage.removeItem(`orga_sort_${page}`);
	} catch {
		/* for this visit */
	}
}
