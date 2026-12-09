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
	claude?: { sessions?: string[]; tips?: string[] };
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
		const data = JSON.parse(fromBase64(m[2])) as MorningData;
		return data && typeof data === 'object' ? data : null;
	} catch {
		return null;
	}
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
