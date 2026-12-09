import { describe, it, expect } from 'vitest';
import { parseMorning, morningHtml, encodeMorning, jobHistory, type MorningData } from './morningData';

const data: MorningData = {
	v: 1,
	day: '2026-12-10',
	checks: [{ text: 'Réunion avec Marc — préparer les figures', kind: 'phd' }],
	article: { title: 'Growth of cells', authors: 'A. Smith', year: 2024 },
	automations: [{ job: 'Mail check', ok: true }, { job: 'Bibliography', ok: false, problem: 'PC off' }]
};

describe('Morning data', () => {
	it('reads back what was written, accents included', () => {
		const desc = `<p><b>To check today</b></p><ul><li>x</li></ul>${encodeMorning(data)}`;
		expect(parseMorning(desc)).toEqual(data);
		expect(morningHtml(desc)).toBe('<p><b>To check today</b></p><ul><li>x</li></ul>');
	});

	it('gives null for an older page or a damaged block', () => {
		expect(parseMorning('<p>Old page</p>')).toBeNull();
		expect(parseMorning('<pre data-orga-json="morning/1">%%%</pre>')).toBeNull();
		expect(parseMorning(null)).toBeNull();
	});

	it('survives line breaks and an escaped plus sign in the block', () => {
		const block = encodeMorning(data);
		const b64 = block.replace(/^<pre[^>]*>|<\/pre>$/g, '');
		const mangled = `<pre class="x" data-orga-json="morning/1">${b64.slice(0, 20)}\n${b64.slice(20).replace(/\+/g, '&#43;')}</pre>`;
		expect(parseMorning(mangled)).toEqual(data);
	});

	it('lists failing automations first, with their history', () => {
		const h = jobHistory([
			{ day: '2026-12-10', data },
			{ day: '2026-12-09', data: { v: 1, automations: [{ job: 'Mail check', ok: false }] } },
			{ day: '2026-12-08', data: null }
		]);
		expect(h.map((r) => r.job)).toEqual(['Bibliography', 'Mail check']);
		expect(h[1].days.map((d) => d.ok)).toEqual([true, false, null]);
		expect(h[1].failures).toBe(1);
	});
});
