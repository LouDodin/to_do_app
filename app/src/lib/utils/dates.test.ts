import { describe, it, expect } from 'vitest';
import { hasDate, toDatetimeLocal, endOfDayIso } from './dates';

describe('hasDate', () => {
	it('is false for no date, null, undefined and Vikunja\'s zero time', () => {
		expect(hasDate(undefined)).toBe(false);
		expect(hasDate(null)).toBe(false);
		expect(hasDate('')).toBe(false);
		expect(hasDate('0001-01-01T00:00:00Z')).toBe(false);
	});
	it('is false for an unparseable string', () => {
		expect(hasDate('not a date')).toBe(false);
	});
	it('is true for a real date', () => {
		expect(hasDate('2026-12-10T23:59:00Z')).toBe(true);
		expect(hasDate('1901-01-01T00:00:00Z')).toBe(true);
	});
});

describe('toDatetimeLocal', () => {
	it('is empty for no date', () => {
		expect(toDatetimeLocal(undefined)).toBe('');
		expect(toDatetimeLocal('0001-01-01T00:00:00Z')).toBe('');
	});
	it('formats a real date as YYYY-MM-DDTHH:mm, zero-padded', () => {
		const d = new Date(2026, 2, 5, 9, 7); // local time, 5 Mar 2026 09:07
		expect(toDatetimeLocal(d.toISOString())).toBe('2026-03-05T09:07');
	});
});

describe('endOfDayIso', () => {
	it('returns an ISO string at 23:59:00 local time, offset by the given days', () => {
		const iso = endOfDayIso(0);
		const d = new Date(iso);
		expect(d.getHours()).toBe(23);
		expect(d.getMinutes()).toBe(59);
		expect(d.getSeconds()).toBe(0);
	});
	it('moves the day forward by offsetDays', () => {
		const today = new Date(endOfDayIso(0));
		const tomorrow = new Date(endOfDayIso(1));
		expect(tomorrow.getDate()).toBe(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getDate());
	});
});
