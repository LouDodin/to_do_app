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
		expect(parseMorning(desc)).toMatchObject({ ...data, automations: [{ job: "Mail check", ok: true }, { job: "Bibliography", ok: false, problem: "PC off" }] });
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
		expect(parseMorning(mangled)?.article).toEqual(data.article);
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

describe('what the Mac really writes', () => {
	it('normalises a YYMMDD day, plain-text checks, lists for numbers and reasons as lists', () => {
		const raw = { v: 1, day: '261209', checks: ['3 e-mails to look at'], mail: [{ from: 'A', subject: 'B', why: ['sent to you'] }], yesterday: { day: '261208', files: 1, meetings: [], mail_sent: 0 }, claude: { sessions: [{ title: 'S' }], tips: ['T'] }, automations: [{ job: 'J', ok: true, did: 'OK', needs: '' }], night: { lines: [], proposals: [] }, reminders: [] };
		const d = parseMorning(encodeMorning(raw as unknown as MorningData))!;
		expect(d.day).toBe('2026-12-09');
		expect(d.checks).toEqual([{ text: '3 e-mails to look at' }]);
		expect(d.mail![0].why).toBe('sent to you');
		expect(d.yesterday).toMatchObject({ day: '2026-12-08', phd_files: 1, meetings: 0, mails_sent: 0 });
		expect(d.claude!.sessions).toEqual(['S']);
		expect(d.automations![0]).toMatchObject({ job: 'J', ok: true, did: undefined, needs: undefined });
	});
});

describe('credit line of an away shift', () => {
	it('reads like the Mac writes it', async () => {
		const { creditLine } = await import('./morningData');
		expect(creditLine({ caps: { max: 30 }, start: { five_hour: 16, week: 68 }, end: { five_hour: 27, week: 70 }, spent5: 11 })).toBe('5-hour window 16 → 27 % (11 % of 30 % cap) · week 68 → 70 %');
	});
});

describe('what was done with Claude', () => {
	it('reads the conversations, and nothing when the night has not written them', async () => {
		const { workInView, doneCount } = await import('./morningData');
		const raw = { v: 1, day: '261210', yesterday: { day: '261209' }, claude: { work: [{ title: 'Orga', area: 'Orga', done: [{ text: 'Beta' }, 'Labels'], decided: null, todo: [{ text: 'Run it', task_id: 12 }, { text: 'Later', task_id: null }] }, { title: 'Model', area: 'PhD', done: ['Fit'] }] } };
		const d = parseMorning(encodeMorning(raw as unknown as MorningData))!;
		expect(d.claude!.work![0]).toMatchObject({ done: ['Beta', 'Labels'], decided: [], todo: [{ text: 'Run it', task_id: 12 }, { text: 'Later' }] });
		expect(doneCount(d.claude!.work!)).toBe(3);
		expect(workInView(d.claude!.work, 'Pro').map((w) => w.title)).toEqual(['Model']);
		expect(workInView(d.claude!.work, 'Perso').map((w) => w.title)).toEqual(['Orga']);
		const none = parseMorning(encodeMorning({ v: 1, day: '261210', claude: {} } as unknown as MorningData))!;
		expect(none.claude!.work).toEqual([]);
	});
});
