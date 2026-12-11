import { describe, it, expect } from 'vitest';
import { latestAiNote } from './aiNote';

describe('latestAiNote (12 Dec 2026)', () => {
	it('no note: null', () => {
		expect(latestAiNote(undefined)).toBe(null);
		expect(latestAiNote(null)).toBe(null);
		expect(latestAiNote('')).toBe(null);
		expect(latestAiNote('<p>Some other text</p>')).toBe(null);
	});
	it('one note: its plain text', () => {
		expect(latestAiNote('<p>AI (11 Dec): booked the room for Thursday.</p>')).toBe('booked the room for Thursday.');
	});
	it('several rounds: the most recent one', () => {
		const d = '<p>AI (9 Dec): first pass.</p><p>Lou: not quite</p><p>AI (11 Dec): fixed it.</p>';
		expect(latestAiNote(d)).toBe('fixed it.');
	});
	it('decodes HTML entities and strips inner tags', () => {
		expect(latestAiNote('<p>AI (11 Dec): &lt;V10&gt; &amp; the <b>debris</b> state.</p>')).toBe('<V10> & the debris state.');
	});
	it('truncates long notes with an ellipsis', () => {
		const long = 'x'.repeat(200);
		const note = latestAiNote(`<p>AI (11 Dec): ${long}</p>`, 140);
		expect(note!.length).toBe(140);
		expect(note!.endsWith('…')).toBe(true);
	});
});
