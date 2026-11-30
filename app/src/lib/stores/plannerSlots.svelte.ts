// The Planner's extra slots, weekly repeats and done ticks (30 Nov 2026), kept in the account's
// settings (frontend_settings.tasks_planner) so every device shows the same, and on the device for
// an instant start and offline use. Every change can be undone from its message.
import { api } from '../api/client';
import { isConfigured } from '../api/config';
import { setFrontendSetting } from '../api/userSettings';
import { toastStore } from './toast.svelte';
import { emptyPlanner, readPlanner, tidy, type PlannerData } from '../utils/plannerSlots';

const KEY = 'tasks_planner';
const LOCAL = 'tasks_planner_v1';

function readLocal(): PlannerData {
	try {
		return readPlanner(JSON.parse(localStorage.getItem(LOCAL) ?? 'null'));
	} catch {
		return emptyPlanner();
	}
}
export const planner = $state({ data: typeof localStorage === 'undefined' ? emptyPlanner() : readLocal() });

export async function loadPlanner(): Promise<void> {
	if (!isConfigured()) return;
	try {
		const user = await api.get<{ settings?: { frontend_settings?: Record<string, unknown> } }>('/api/v1/user');
		const v = user.settings?.frontend_settings?.[KEY];
		if (v !== undefined) {
			planner.data = readPlanner(v);
			try {
				localStorage.setItem(LOCAL, JSON.stringify(planner.data));
			} catch {
				/* storage unavailable */
			}
		}
	} catch {
		/* offline: the device's copy */
	}
}

let saving: Promise<void> = Promise.resolve();
/** Applies a change, saves it to the account and offers Undo in a message. */
export function changePlanner(what: string, change: (d: PlannerData) => void, toast = true): void {
	const before = $state.snapshot(planner.data) as PlannerData;
	const next = structuredClone(before);
	change(next);
	store(tidy(next));
	if (toast) toastStore.success(what, { label: 'Undo', onClick: () => store(before) });
}
function store(d: PlannerData) {
	planner.data = d;
	try {
		localStorage.setItem(LOCAL, JSON.stringify(d));
	} catch {
		/* kept for this visit */
	}
	saving = saving.then(() => setFrontendSetting(KEY, $state.snapshot(planner.data)).catch(() => undefined));
}

export const newSlotId = () => Math.random().toString(36).slice(2, 9);
