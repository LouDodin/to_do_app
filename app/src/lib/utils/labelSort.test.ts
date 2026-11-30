import { describe, it, expect } from 'vitest';
import { sortLabels } from './labelSort';
const L = (title: string, hex_color: string) => ({ id: 0, title, hex_color }) as never;
describe('label order (30 Nov 2026)', () => {
	it('colours outside the list stay together, colour by colour', () => {
		const out = sortLabels([L('<15', '00bcd4'), L('Home', 'e91e63'), L('1h-2h', '00bcd4'), L('<30', '00bcd4'), L('Pro', 'e91e63'), L('ctx', '000000')]);
		expect(out.map((l: { title: string }) => l.title)).toEqual(['ctx', '<15', '<30', '1h-2h', 'Home', 'Pro']);
	});
});
