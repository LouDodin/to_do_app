import { describe, it, expect } from 'vitest';
import { parseTaskDescription, buildTaskDescription, withTaskMeta, userDescription } from './taskMeta';

describe('task meta lines (30 Nov 2026)', () => {
	it('waiting for: who/what and a follow-up day, kept above the user text', () => {
		const d = withTaskMeta('My notes\nline 2', { waiting: { what: 'Bob, the signed quote', on: '2026-12-05' } });
		expect(d).toBe('[waiting-for:2026-12-05] Bob, the signed quote\nMy notes\nline 2');
		expect(parseTaskDescription(d).meta.waiting).toEqual({ what: 'Bob, the signed quote', on: '2026-12-05' });
		expect(userDescription(d)).toBe('My notes\nline 2');
		expect(parseTaskDescription('[waiting-for] the bank').meta.waiting).toEqual({ what: 'the bank', on: null });
		expect(withTaskMeta(d, { waiting: null })).toBe('My notes\nline 2');
	});
	it('library info as one JSON line, cleaned; both lines together', () => {
		const d = buildTaskDescription({ waiting: null, library: { source: 'Paul', status: 'Want', link: 'javascript:x' } as never }, '');
		expect(d).toBe('[library] {"source":"Paul","status":"Want"}\n');
		const both = withTaskMeta(d, { waiting: { what: 'x', on: null } });
		expect(parseTaskDescription(both).meta).toEqual({ waiting: { what: 'x', on: null }, library: { source: 'Paul', status: 'Want' } });
		expect(parseTaskDescription('[library] {broken').meta.library).toBe(null);
		expect(parseTaskDescription('[library] {broken}').meta.library).toEqual({});
	});
	it('ordinary text that only looks similar is left alone', () => {
		expect(parseTaskDescription('Some [waiting-for] text').meta.waiting).toBe(null);
	});
});
