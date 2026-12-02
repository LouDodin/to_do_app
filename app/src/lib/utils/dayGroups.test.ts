import { describe, it, expect } from 'vitest';
import { dayName, byDay } from './dayGroups';

describe('day groups', () => {
	const now = new Date(2026, 11, 2, 15, 0);
	it('names today, yesterday, then dates', () => {
		expect(dayName(new Date(2026, 11, 2, 8).toISOString(), now)).toBe('Today');
		expect(dayName(new Date(2026, 11, 1, 23).toISOString(), now)).toBe('Yesterday');
		expect(dayName(new Date(2026, 10, 28, 9).toISOString(), now)).toBe('Sat 28 Nov');
		expect(dayName(new Date(2025, 10, 28, 9).toISOString(), now)).toContain('2025');
		expect(dayName('', now)).toBe('Earlier');
	});
	it('groups consecutive items of a day', () => {
		const xs = [new Date(2026, 11, 2, 9), new Date(2026, 11, 2, 8), new Date(2026, 11, 1, 9)].map((d) => d.toISOString());
		expect(byDay(xs, (x) => x, now).map((g) => [g.name, g.items.length])).toEqual([['Today', 2], ['Yesterday', 1]]);
	});
});
