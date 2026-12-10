// The Morning data (9 Dec 2026, Lou: "rebuild Orga so the Morning page, the automation feedback, the
// article of the day and the bibliography are first-class"). The Mac writes one task a day in the project
// "Morning"; its description is a readable page (shown as it is for the days before this change, and in
// Vikunja's own screens) followed by one block that carries the same content as data:
//     <pre data-orga-json="morning/1">BASE64 of the UTF-8 JSON</pre>
// Base64 so that no HTML clean-up on the way can change the JSON. Every field is optional: what is missing
// is simply not shown.

export interface MorningCheck {
	text: string;
	kind?: 'mail' | 'file' | 'phd' | 'orga' | 'other' | string;
	path?: string;
}
export interface MorningArticle {
	title: string;
	authors?: string;
	year?: string | number;
	journal?: string;
	url?: string;
	why?: string;
	task_id?: number;
}
export interface MorningJob {
	job: string;
	ok: boolean;
	problem?: string;
	/** What it did last time, in one line ("12 files placed", "3 e-mails flagged"). */
	did?: string;
	/** What it needs from Lou to work, when something is missing. */
	needs?: string;
	last?: string;
	log?: string;
}
/** A reading: the one of the day, and the related ones (each with why it is worth it). */
export interface MorningReading extends MorningArticle {
	key?: string;
}
/** Something that blocks: an automation that needs Lou (a sign-in, a permission, a missing file) or anything else. */
export interface MorningBlocker {
	text: string;
	kind?: 'automation' | 'general' | string;
	/** What Lou should do to unblock it, in one line. */
	fix?: string;
	since?: string;
	task_id?: number;
}
/** A big piece of work and its next steps (each may be an Orga task). */
export interface MorningFocus {
	title: string;
	task_id?: number;
	why?: string;
	steps?: { text: string; task_id?: number; minutes?: number }[];
}
/** Someone to contact, chase or wish a happy birthday. */
export interface MorningPerson {
	name: string;
	why?: 'contact' | 'follow-up' | 'birthday' | string;
	note?: string;
	when?: string;
	task_id?: number;
}
export interface AwayCredit {
	caps?: { max?: number; week?: number };
	start?: { five_hour?: number; week?: number };
	end?: { five_hour?: number; week?: number };
	spent5?: number;
	spentw?: number;
}
/** "5-hour window 16 → 27 % (11 % of 30 % cap) · week 68 → 70 %" */
export function creditLine(c?: AwayCredit): string {
	if (!c) return '';
	const r = (n?: number) => (typeof n === 'number' ? Math.round(n) : undefined);
	const part = (name: string, a?: number, b?: number, spent?: number, cap?: number) =>
		a === undefined && b === undefined ? '' : `${name} ${r(a) ?? '?'} → ${r(b) ?? '?'} %${spent !== undefined ? ` (${r(spent)} %${cap !== undefined ? ` of ${r(cap)} % cap` : ''})` : ''}`;
	return [part('5-hour window', c.start?.five_hour, c.end?.five_hour, c.spent5, c.caps?.max), part('week', c.start?.week, c.end?.week, c.spentw, c.caps?.week)].filter(Boolean).join(' · ');
}
export interface ClaudeWork {
	title: string;
	area?: 'PhD' | 'Orga' | 'Mac' | 'Personal' | 'Other' | string;
	summary?: string;
	done: string[];
	decided: string[];
	todo: { text: string; task_id?: number }[];
}
/** The work to count in a view: PhD is Pro, the rest Perso (Orga and the Mac too); "Other" only in All. */
export function workInView(work: ClaudeWork[] | undefined, view: string): ClaudeWork[] {
	if (view !== 'Pro' && view !== 'Perso') return work ?? [];
	return (work ?? []).filter((w) => (w.area === 'PhD' ? view === 'Pro' : !!w.area && w.area !== 'Other' && view === 'Perso'));
}
export const doneCount = (work: ClaudeWork[]) => work.reduce((n, w) => n + w.done.length, 0);
export interface MorningReminder {
	task_id?: number;
	title: string;
	note?: string;
	kind?: 'action' | 'habit' | string;
	state?: 'new' | 'later' | 'routine' | string;
	every_days?: number;
}
export interface MorningData {
	v: number;
	day?: string;
	built?: string;
	/** The very first thing to do, in one sentence. */
	start?: string;
	blockers?: MorningBlocker[];
	focus?: MorningFocus[];
	reading_more?: MorningReading[];
	people?: MorningPerson[];
	checks?: MorningCheck[];
	night?: {
		lines?: string[];
		report?: string;
		proposals?: { text: string }[];
		planned?: number[];
		handled?: { id: number; did: string }[];
	};
	article?: MorningArticle | null;
	mail?: { account?: string; from?: string; subject?: string; why?: string }[];
	files?: { where?: string; name: string }[];
	yesterday?: {
		day?: string;
		commits?: number;
		phd_files?: number;
		meetings?: number;
		notes?: number;
		mails_sent?: number;
		tasks_done?: number;
	};
	/** work: the conversations of the previous day (yesterday.day), summarised by the night. */
	claude?: { sessions?: string[]; tips?: string[]; work?: ClaudeWork[] };
	/** From the Orga project "Reminders": things to remember to do (action) or keep doing (habit). */
	reminders?: MorningReminder[];
	/** Claude use of the previous day, automated vs Lou's own, by kind (usage_split.json "latest", budget.py). */
	usage?: { day?: string; units?: { automated?: number; manual?: number }; automated?: Record<string, number>; manual?: Record<string, number>; week_pct_est?: { automated?: number; manual?: number; unattributed?: number }; fit?: { reliable?: boolean; note?: string } };
	/** Claude credit used when the page was built (budget.py), in %. */
	credit_now?: { five_hour?: number; week?: number; at?: string; five_hour_resets_at?: string; week_resets_at?: string };
	/** The last on-demand away shift (task "Away HH:MM-HH:MM" or label ctx:away), when it ran less than 2 days ago. */
	away?: { auto?: boolean; why_started?: string; why_stopped?: string; credit?: AwayCredit; window?: string; start?: string; end?: string; report?: string; lines?: string[]; proposals?: { text: string }[]; planned?: number[]; handled?: { id: number; did: string }[] };
	automations?: MorningJob[];
}

const BLOCK = /<pre[^>]*data-orga-json="morning\/(\d+)"[^>]*>([\s\S]*?)<\/pre>/i;

function fromBase64(b64: string): string {
	const clean = b64.replace(/\s+/g, '').replace(/&#43;|&#x2B;/gi, '+').replace(/&#61;|&#x3D;/gi, '=');
	const bin = atob(clean);
	const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
	return new TextDecoder().decode(bytes);
}

/** The data block of a Morning description, or null (older days, or a damaged block). */
export function parseMorning(description: string | null | undefined): MorningData | null {
	const m = BLOCK.exec(description ?? '');
	if (!m) return null;
	try {
		const data = JSON.parse(fromBase64(m[2]));
		return data && typeof data === 'object' ? normalise(data) : null;
	} catch {
		return null;
	}
}

type Loose = Record<string, unknown>;
const str = (v: unknown): string => (Array.isArray(v) ? v.map(str).filter(Boolean).join(', ') : v === null || v === undefined ? '' : typeof v === 'object' ? String((v as Loose).title ?? (v as Loose).text ?? (v as Loose).name ?? '') : String(v));
const num = (v: unknown): number => (Array.isArray(v) ? v.length : typeof v === 'number' ? v : Number(v) || 0);
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Accepts the small variations of what the Mac writes (a day as YYMMDD, checks as plain text, lists where a
 *  number is expected, reasons as lists), so that the page never breaks on them. */
export function normalise(raw: Loose): MorningData {
	const d = { ...raw } as Loose;
	const day = str(d.day);
	if (/^\d{6}$/.test(day)) d.day = `20${day.slice(0, 2)}-${day.slice(2, 4)}-${day.slice(4, 6)}`;
	d.checks = arr<unknown>(d.checks).map((c) => (typeof c === 'string' ? { text: c } : c)).filter((c) => str((c as Loose).text));
	d.mail = arr<Loose>(d.mail).map((m) => ({ ...m, from: str(m.from), subject: str(m.subject), why: str(m.why), account: str(m.account) }));
	d.files = arr<unknown>(d.files).map((f) => (typeof f === 'string' ? { name: f } : f));
	if (d.yesterday && typeof d.yesterday === 'object') {
		const y = d.yesterday as Loose;
		const yd = str(y.day);
		d.yesterday = {
			day: /^\d{6}$/.test(yd) ? `20${yd.slice(0, 2)}-${yd.slice(2, 4)}-${yd.slice(4, 6)}` : yd,
			commits: num(y.commits),
			phd_files: num(y.phd_files ?? y.files),
			meetings: num(y.meetings),
			notes: num(y.notes),
			mails_sent: num(y.mails_sent ?? y.mail_sent),
			tasks_done: num(y.tasks_done)
		};
	}
	if (d.claude && typeof d.claude === 'object') {
		const c = d.claude as Loose;
		d.claude = { sessions: arr<unknown>(c.sessions).map(str).filter(Boolean), tips: arr<unknown>(c.tips).map(str).filter(Boolean), work: arr<Loose>(c.work).filter((w) => w && typeof w === 'object').map((w) => ({
			title: str(w.title) || 'Conversation',
			area: str(w.area) || undefined,
			summary: str(w.summary) || undefined,
			done: arr<unknown>(w.done).map(str).filter(Boolean),
			decided: arr<unknown>(w.decided).map(str).filter(Boolean),
			todo: arr<unknown>(w.todo).map((t) => ({ text: str(t), task_id: Number((t as Loose)?.task_id) || undefined })).filter((t) => t.text)
		})) };
	}
	d.automations = arr<Loose>(d.automations).map((j) => ({ ...j, job: str(j.job), ok: j.ok !== false, problem: str(j.problem) || undefined, did: str(j.did) && str(j.did) !== 'OK' ? str(j.did) : undefined, needs: str(j.needs) || undefined, last: str(j.last) || undefined, log: str(j.log) || undefined }));
	const n = (d.night && typeof d.night === 'object' ? d.night : {}) as Loose;
	d.night = { ...n, lines: arr<unknown>(n.lines).map(str).filter(Boolean), proposals: arr<unknown>(n.proposals).map((x) => (typeof x === 'string' ? { text: x } : x)), planned: arr<number>(n.planned), handled: arr(n.handled), report: str(n.report) || undefined };
	if (d.away && typeof d.away === 'object') {
		const a = d.away as Loose;
		d.away = { ...a, auto: a.auto === true, why_started: str(a.why_started) || undefined, why_stopped: str(a.why_stopped) || undefined, credit: a.credit && typeof a.credit === 'object' ? (a.credit as AwayCredit) : undefined, start: str(a.start) || undefined, end: str(a.end) || undefined, report: str(a.report) || undefined, lines: arr<unknown>(a.lines).map(str).filter(Boolean), proposals: arr<unknown>(a.proposals).map((x) => (typeof x === 'string' ? { text: x } : x)), planned: arr<number>(a.planned), handled: arr(a.handled) };
	} else delete d.away;
	d.reminders = arr<Loose>(d.reminders).map((r) => ({ ...r, title: str(r.title) })).filter((r) => r.title);
	d.reading_more = arr(d.reading_more);
	d.people = arr<Loose>(d.people).map((x) => (typeof x === 'string' ? { name: x } : x));
	d.blockers = arr<unknown>(d.blockers).map((b) => (typeof b === 'string' ? { text: b } : b));
	d.focus = arr(d.focus);
	return d as unknown as MorningData;
}

/** The readable part of the description, without the data block. */
export function morningHtml(description: string | null | undefined): string {
	return (description ?? '').replace(BLOCK, '').trim();
}

/** Writes the data block (used by the tests; the Mac does the same in Python). */
export function encodeMorning(data: MorningData): string {
	const bytes = new TextEncoder().encode(JSON.stringify(data));
	let bin = '';
	for (const b of bytes) bin += String.fromCharCode(b);
	return `<pre data-orga-json="morning/${data.v}">${btoa(bin)}</pre>`;
}

export interface JobHistory {
	job: string;
	/** Newest first: one entry per Morning day, null when the job was not listed that day. */
	days: { day: string; ok: boolean | null; problem?: string }[];
	failures: number;
}

/** One line per automation, with its result over the days given (newest first). */
export function jobHistory(days: { day: string; data: MorningData | null }[]): JobHistory[] {
	const names: string[] = [];
	for (const d of days) for (const j of d.data?.automations ?? []) if (!names.includes(j.job)) names.push(j.job);
	return names.map((job) => {
		const row = days.map((d) => {
			const j = d.data?.automations?.find((x) => x.job === job);
			return { day: d.day, ok: j ? j.ok : null, problem: j?.problem };
		});
		return { job, days: row, failures: row.filter((r) => r.ok === false).length };
	}).sort((a, b) => Number(a.days[0]?.ok !== false) - Number(b.days[0]?.ok !== false) || b.failures - a.failures || a.job.localeCompare(b.job));
}

/** A stable key for a check, so that ticking it on one day is remembered on this device. */
export function checkKey(day: string, c: MorningCheck): string {
	return `${day}|${c.kind ?? ''}|${c.text}`;
}
