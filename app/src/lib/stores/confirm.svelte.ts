// The app's own "Are you sure?" window (2 Dec 2026), instead of the browser's grey box: the same
// look as every other window, Enter confirms, Esc or a click outside cancels.
// Usage: if (await askConfirm({ text: 'Delete this?', ok: 'Delete', danger: true })) …
export type ConfirmAsk = { title?: string; text: string; ok?: string; danger?: boolean };
type Pending = ConfirmAsk & { resolve: (yes: boolean) => void };

class ConfirmStore {
	current = $state<Pending | null>(null);
	answer(yes: boolean) {
		const c = this.current;
		this.current = null;
		c?.resolve(yes);
	}
}
export const confirmStore = new ConfirmStore();

export function askConfirm(ask: ConfirmAsk): Promise<boolean> {
	confirmStore.current?.resolve(false);
	return new Promise((resolve) => (confirmStore.current = { ...ask, resolve }));
}
