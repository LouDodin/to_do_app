import { SYSTEM_LABELS } from './systemLabels';
// Default colour order from the spec ("Tri et paramétrage des labels"),
// top to bottom. User-editable via Settings — see stores/settings.ts.
export const DEFAULT_COLOR_ORDER = [
	'000000',
	'ff473d',
	'5f5ff6',
	'6abe8e',
	'c194ff',
	'ffad66',
	'ffd152',
	'ffadce',
	'69c1f7'
];

import type { VikunjaLabel } from '../types';

function normalizeHex(hex: string): string {
	return (hex ?? '').replace('#', '').toLowerCase();
}
/** Hue in degrees (greys first, at -1), so similar colours sit side by side. */
function hue(hex: string): number {
	const h = normalizeHex(hex);
	if (!/^[0-9a-f]{6}$/.test(h)) return 999;
	const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
	const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
	if (d < 0.08) return -1;
	const x = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return Math.round(((x * 60) + 360) % 360);
}

/**
 * Sort labels by colour rank first (per the configured order; a colour not
 * in the list sorts last, per spec), then alphabetically within a colour.
 */
export function sortLabels(labels: VikunjaLabel[], colorOrder: string[] = DEFAULT_COLOR_ORDER): VikunjaLabel[] {
	const rank = new Map(colorOrder.map((c, i) => [normalizeHex(c), i]));
	const unknownRank = colorOrder.length; // unknown colours sort after every known one
	const sys = (l: VikunjaLabel) => {
		const i = SYSTEM_LABELS.indexOf(l.title.trim().toLowerCase());
		return i < 0 ? SYSTEM_LABELS.length : i;
	};
	return [...labels].sort((a, b) => {
		// The labels the app and the automations use first, in their own order (9 Dec 2026).
		if (sys(a) !== sys(b)) return sys(a) - sys(b);
		const ra = rank.get(normalizeHex(a.hex_color)) ?? unknownRank;
		const rb = rank.get(normalizeHex(b.hex_color)) ?? unknownRank;
		if (ra !== rb) return ra - rb;
		// Colours outside the list: still together, colour by colour (30 Nov 2026, Lou Canava:
		// "<15, <1h, <30, >2h together, then 1h-2h much further, the same colour").
		if (ra === unknownRank) {
			const ha = hue(a.hex_color), hb = hue(b.hex_color);
			if (ha !== hb) return ha - hb;
			const ca = normalizeHex(a.hex_color), cb = normalizeHex(b.hex_color);
			if (ca !== cb) return ca < cb ? -1 : 1;
		}
		return a.title.localeCompare(b.title, 'en', { numeric: true });
	});
}
