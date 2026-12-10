// The beta of the app (10 Dec 2026, Lou: "a draft version just for the admins … and a button in this
// beta version to push it for all users"). The PC gives the beta to the devices where an admin chose it,
// at the same address, with the same tasks (tools/serve_app.py, tools/beta.py). Everyone else gets the
// live version, and nothing in their app mentions the beta: the PC answers {admin: false}.
import { getToken } from '../api/config';
import { renewTokenIfNeeded } from '../api/client';

export type BetaStatus = {
	admin: boolean;
	/** Version everyone has (the build's ISO date). */
	live?: string;
	/** Version waiting, '' when there is nothing newer than the live one. */
	beta?: string;
	/** This device asked for the beta. */
	chosen?: boolean;
	/** The PC is installing an update. */
	installing?: boolean;
	can_go_back?: boolean;
};

export const beta = $state({ status: null as BetaStatus | null, busy: '' });

/** The build running on this device, in the form of a version ("2026-12-10 11:30"). */
const short = (v = '') => v.slice(0, 16).replace('T', ' ');
/** This device is running the beta now. */
export const onBeta = () => !!beta.status?.beta && short(beta.status.beta) === __APP_BUILD__;
/** There is a beta this device is not running. */
export const betaWaiting = () => !!beta.status?.admin && !!beta.status.beta && !onBeta();
export const versionText = (v = '') => {
	const d = new Date(v);
	return isNaN(d.getTime()) ? v : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const auth = () => ({ Authorization: `Bearer ${getToken() ?? ''}` });

export async function refreshBeta(): Promise<void> {
	if (!getToken()) return;
	try {
		await renewTokenIfNeeded().catch(() => {});
		const res = await fetch('/beta', { cache: 'no-store', headers: auth() });
		// An older app server answers this address with the app's page.
		if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return;
		beta.status = (await res.json()) as BetaStatus;
	} catch {
		/* offline: keep the last one */
	}
}

async function post(action: string, version = ''): Promise<{ ok: boolean; message: string }> {
	try {
		await renewTokenIfNeeded().catch(() => {});
		const res = await fetch(`/beta/${action}`, { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ version }) });
		const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
		return { ok: res.ok, message: body.message ?? body.error ?? (res.ok ? '' : `the PC refused (${res.status})`) };
	} catch {
		return { ok: false, message: 'the PC cannot be reached' };
	}
}

/** Installs the version the PC now gives this device, then opens it. */
async function reloadOnto(): Promise<void> {
	const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
	// Without the service worker's copy, the next page comes from the PC. The tasks are not in it.
	await reg?.unregister().catch(() => false);
	location.href = '/';
}

async function run<T>(name: string, fn: () => Promise<T>): Promise<T> {
	beta.busy = name;
	try {
		return await fn();
	} finally {
		beta.busy = '';
	}
}

export const enterBeta = () =>
	run('enter', async () => {
		const r = await post('enter');
		if (r.ok) await reloadOnto();
		return r;
	});
export const leaveBeta = () =>
	run('leave', async () => {
		const r = await post('leave');
		if (r.ok) await reloadOnto();
		return r;
	});

/** Waits until the live version is another one (the PC installs within a minute or two). */
async function waitForLive(test: (live: string) => boolean): Promise<boolean> {
	for (let i = 0; i < 48; i++) {
		await new Promise((r) => setTimeout(r, 5000));
		await refreshBeta();
		if (beta.status?.live && test(beta.status.live)) return true;
	}
	return false;
}

export const publishBeta = () =>
	run('publish', async () => {
		const v = beta.status?.beta ?? '';
		const r = await post('publish', v);
		if (!r.ok) return r;
		return (await waitForLive((live) => live === v))
			? { ok: true, message: 'Published: everyone has this version now' }
			: { ok: false, message: 'the PC has not installed it yet: look again in a few minutes' };
	});

export const goBackLive = () =>
	run('go-back', async () => {
		const v = beta.status?.live ?? '';
		const r = await post('go-back', v);
		if (!r.ok) return r;
		return (await waitForLive((live) => live !== v))
			? { ok: true, message: 'The previous version is back for everyone' }
			: { ok: false, message: 'the PC has not done it yet: look again in a few minutes' };
	});

export function initBeta(): void {
	if (import.meta.env.DEV) return;
	setTimeout(() => void refreshBeta(), 3000);
	setInterval(() => void refreshBeta(), 10 * 60 * 1000);
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') void refreshBeta();
	});
}
