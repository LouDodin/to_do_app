// Pages and features each account chooses to see (23 Nov 2026, Lou: "select which pages each user
// wants to see; by default, everything"). Kept on the device and in the account's settings
// (frontend_settings.tasks_hidden_features), so the choice follows the account to every device.
// Only what is switched OFF is stored: anything new appears by default.
import { setFrontendSetting } from '../api/userSettings';
import { api } from '../api/client';
import { isConfigured } from '../api/config';
import { isTaskPending, startsLater } from '../utils/context';

type UserSettings = { frontend_settings?: Record<string, unknown> } & Record<string, unknown>;
const KEY = 'tasks_hidden_features';

export type Feature =
	| 'page:morning'
	| 'page:tonight'
	| 'page:automations'
	| 'page:shopping'
	| 'page:library'
	| 'page:bibliography'
	| 'page:waiting'
	| 'page:tomorrow'
	| 'page:weekly'
	| 'page:bin'
	| 'page:completed'
	| 'page:planner'
	| 'meetings'
	| 'home:ongoing'
	| 'home:today'
	| 'home:week'
	| 'home:red'
	| 'home:available'
	| 'area-switch'
	| 'reminders'
	| 'ongoing'
	| 'wait-for-start';

export const FEATURE_GROUPS: { title: string; items: { key: Feature; label: string; hint?: string }[] }[] = [
	{
		title: 'Pages in the menu',
		items: [
			{ key: 'page:morning', label: 'Morning', hint: 'what to check today, built by the Mac at night' },
			{ key: 'page:tonight', label: 'Tonight', hint: 'the tasks you give the Night shift, and your wishes and questions' },
			{ key: 'page:automations', label: 'Automations', hint: 'every automation of the Mac, today and the last two weeks' },
			{ key: 'page:shopping', label: 'Shopping', hint: 'with the cart buttons' },
			{ key: 'page:library', label: 'Library', hint: 'books, films, series, with the book buttons' },
			{ key: 'page:bibliography', label: 'Bibliography', hint: 'scientific articles: article of the day, Ask, BibTeX export' },
			{ key: 'page:waiting', label: 'Waiting for' },
			{ key: 'page:tomorrow', label: 'Tomorrow' },
			{ key: 'page:weekly', label: 'Weekly review' },
			{ key: 'page:planner', label: 'Planner', hint: 'with its List of the days ahead' },
			{ key: 'page:completed', label: 'Completed' },
			{ key: 'page:bin', label: 'Bin' }
		]
	},
	{
		title: 'Home page',
		items: [
			{ key: 'home:ongoing', label: 'Ongoing' },
			{ key: 'home:today', label: 'Today' },
			{ key: 'home:week', label: 'This week' },
			{ key: 'home:red', label: 'Red' },
			{ key: 'home:available', label: 'Available' }
		]
	},
	{
		title: 'Features',
		items: [
			{ key: 'area-switch', label: 'All / Pro / Perso', hint: 'in the top bar' },
			{ key: 'ongoing', label: 'Ongoing tasks' },
			{ key: 'reminders', label: 'Reminders' },
			{ key: 'meetings', label: 'Meetings in the planner', hint: 'from your calendar links below' },
			{ key: 'wait-for-start', label: 'Tasks wait for their start date', hint: 'shown with Pending until then' }
		]
	}
];

/** The page each switchable menu page lives at. */
export const PAGE_PATHS: Partial<Record<Feature, string>> = {
	'page:morning': '/morning',
	'page:tonight': '/tonight',
	'page:automations': '/automations',
	'page:shopping': '/shopping',
	'page:library': '/library',
	'page:bibliography': '/bibliography',
	'page:waiting': '/waiting',
	'page:tomorrow': '/today-review',
	'page:weekly': '/weekly',
	'page:planner': '/planner',
	'page:completed': '/completed',
	'page:bin': '/bin'
};

function clean(v: unknown): Feature[] {
	const known = new Set(FEATURE_GROUPS.flatMap((g) => g.items.map((i) => i.key)));
	return Array.isArray(v) ? (v.filter((x) => typeof x === 'string' && known.has(x as Feature)) as Feature[]) : [];
}
function readLocal(): Feature[] {
	try {
		return clean(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
	} catch {
		return [];
	}
}
function writeLocal(hidden: Feature[]) {
	try {
		localStorage.setItem(KEY, JSON.stringify(hidden));
	} catch {
		/* storage unavailable: kept for this visit */
	}
}

export const features = $state({ hidden: readLocal() });

/** True unless the account switched it off. */
export function shown(f: Feature): boolean {
	return !features.hidden.includes(f);
}

/** On hold in lists: pending, or (unless switched off) starting on a later day (29 Nov 2026). */
export function heldBack(t: { labels?: { title: string }[]; start_date?: string | null; done?: boolean }): boolean {
	return isTaskPending(t) || (!t.done && shown('wait-for-start') && startsLater(t));
}

// The private iCal links of the account's calendars (29 Nov 2026): read by the PC every 15 min
// (automations/calendars.py) for the planner's meetings. Secrets: kept in the account only.
const CAL_KEY = 'tasks_calendar_urls';
export const calendarLinks = $state({ urls: [] as string[], loaded: false });

/** The device's choice at once, then the account's. */
export async function loadFeatures(): Promise<void> {
	if (!isConfigured()) return;
	try {
		const user = await api.get<{ settings?: UserSettings }>('/api/v1/user');
		const links = user.settings?.frontend_settings?.[CAL_KEY];
		calendarLinks.urls = Array.isArray(links) ? links.filter((u): u is string => typeof u === 'string') : [];
		calendarLinks.loaded = true;
		const remote = user.settings?.frontend_settings?.[KEY];
		if (remote !== undefined) {
			features.hidden = clean(remote);
			writeLocal(features.hidden);
		}
	} catch {
		/* offline or signed out: the device's choice */
	}
}

export async function setShown(f: Feature, on: boolean): Promise<void> {
	features.hidden = on ? features.hidden.filter((x) => x !== f) : [...new Set([...features.hidden, f])];
	writeLocal(features.hidden);
	try {
		await setFrontendSetting(KEY, features.hidden);
	} catch {
		/* offline: kept on this device, sent with the next change */
	}
}

/** Adds or removes a calendar link (https://, or webcal:// as Google and Outlook give them). */
export async function setCalendarLinks(urls: string[]): Promise<void> {
	const clean = [...new Set(urls.map((u) => u.trim()).filter((u) => /^(https|webcals?):\/\//i.test(u)))].slice(0, 6);
	await setFrontendSetting(CAL_KEY, clean);
	calendarLinks.urls = clean;
}
