// The Bibliography page's settings (7 Dec 2026, Lou), in the account (frontend_settings.tasks_bibliography)
// so that every device, and the Mac's night sync, see the same. Each account sets its own: anyone can
// use the page for their own subject.
//   topics      [{name, keywords, proposed?}]  what the account follows; "proposed": added by the night watch
//   focus       what the user works on now: the article of the day is the best one for it
//   focusByUser true once the user wrote the focus (the night watch then leaves it alone)
//   statuses    the statuses an article can have
//   watch       the daily watch: new articles on the topics, searched once a day from the device
//   watchedOn   the last day the watch ran (on any device)
//   requests    subjects asked with "Ask" that found nothing good: the night watch searches them
//   recent      the last articles of the day (so the next days bring others)
//   filter      the filter the page opens with
//   removedTopics topics the user took off (the watch does not propose them again)
import { api } from '../api/client';
import { updateFrontendSettings } from '../api/userSettings';
import { isConfigured } from '../api/config';
import { BIB_KEY, cleanBib, type BibSettings } from '../utils/bibSettings';
export { BIB_KEY, cleanBib, topicsToText, textToTopics, type BibSettings, type BibFilter, type BibRequest } from '../utils/bibSettings';

const LOCAL = 'tasks_bibliography';
function readLocal(): BibSettings {
	try {
		return cleanBib(JSON.parse(localStorage.getItem(LOCAL) ?? 'null'));
	} catch {
		return cleanBib(null);
	}
}
function writeLocal(s: BibSettings) {
	try {
		localStorage.setItem(LOCAL, JSON.stringify(s));
	} catch {
		/* kept for this visit */
	}
}

export const bib = $state({ s: readLocal(), loaded: false });

export async function loadBibliography(): Promise<void> {
	if (!isConfigured()) return;
	try {
		const user = await api.get<{ settings?: { frontend_settings?: Record<string, unknown> } }>('/api/v1/user');
		const remote = user.settings?.frontend_settings?.[BIB_KEY];
		if (remote !== undefined) {
			bib.s = cleanBib(remote);
			writeLocal(bib.s);
		}
	} catch {
		/* offline: the device's copy */
	}
	bib.loaded = true;
}

/**
 * Changes the settings: `change` gets the account's current copy (read just before saving, since the
 * Mac's sync may have added topics meanwhile) and returns the new one. Applied on the device at once.
 */
export async function changeBib(change: (s: BibSettings) => BibSettings): Promise<void> {
	bib.s = cleanBib(change(bib.s));
	writeLocal(bib.s);
	await updateFrontendSettings((fs) => {
		const next = cleanBib(change(cleanBib(fs[BIB_KEY])));
		bib.s = next;
		writeLocal(next);
		return { ...fs, [BIB_KEY]: next };
	}).catch(() => undefined);
}

