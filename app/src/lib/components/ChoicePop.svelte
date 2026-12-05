<script lang="ts">
	// A small list to tick in (5 Dec 2026, the Library): one value (a type, a status) or several (themes,
	// the filters). Typing narrows the list; Enter on a name not in it adds it to the list (when
	// `onAdd` is given). Placed under its button, inside the screen; Esc or a click outside closes it.
	import { clickOutside } from '../actions/clickOutside';

	let {
		anchor,
		options,
		selected,
		multi = false,
		label,
		extra = [],
		onChange,
		onAdd,
		onClose
	}: {
		anchor: HTMLElement;
		options: string[];
		selected: string[];
		multi?: boolean;
		label: string;
		/** Choices shown first, apart from the list (e.g. "No status"): [value, text]. */
		extra?: [string, string][];
		onChange: (next: string[]) => void;
		onAdd?: (value: string) => Promise<string | null>;
		onClose: () => void;
	} = $props();

	let q = $state('');
	let box = $state<HTMLElement>();
	let pos = $state({ left: 0, top: 0, up: false });
	$effect(() => {
		const r = anchor.getBoundingClientRect();
		const w = Math.min(260, innerWidth - 16);
		const left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
		const up = r.bottom + 280 > innerHeight && r.top > 280;
		pos = { left, top: up ? r.top - 4 : r.bottom + 4, up };
	});
	const shown = $derived(options.filter((o) => o.toLowerCase().includes(q.trim().toLowerCase())));
	const exact = $derived(options.some((o) => o.toLowerCase() === q.trim().toLowerCase()));
	function pick(v: string) {
		if (!multi) {
			onChange(selected[0] === v ? [] : [v]);
			onClose();
			return;
		}
		onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
	}
	async function key(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			onClose();
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const v = q.trim();
			if (!v) return onClose();
			if (shown.length === 1 || exact) pick(exact ? options.find((o) => o.toLowerCase() === v.toLowerCase())! : shown[0]);
			else if (onAdd) {
				const added = await onAdd(v);
				if (added) pick(added);
			}
			q = '';
		}
	}
	function focus(n: HTMLInputElement) {
		setTimeout(() => n.focus(), 0);
	}
</script>

<div
	class="cpop"
	class:up={pos.up}
	role="dialog"
	aria-label={label}
	bind:this={box}
	style:left="{pos.left}px"
	style:top="{pos.top}px"
	use:clickOutside={onClose}
	onkeydown={key}
	tabindex="-1"
>
	<input type="text" bind:value={q} placeholder={onAdd ? 'Find or add…' : 'Find…'} aria-label="Find {label}" use:focus />
	<div class="opts">
		{#each extra as [v, text] (v)}
			<button class="opt" class:on={selected.includes(v)} onclick={() => pick(v)}><span class="box" class:multi></span>{text}</button>
		{/each}
		{#each shown as o (o)}
			<button class="opt" class:on={selected.includes(o)} onclick={() => pick(o)}><span class="box" class:multi></span>{o}</button>
		{/each}
		{#if onAdd && q.trim() && !exact}
			<button class="opt add" onclick={async () => { const a = await onAdd(q.trim()); if (a) pick(a); q = ''; }}>+ Add "{q.trim()}"</button>
		{/if}
		{#if !shown.length && !(onAdd && q.trim())}<p class="none">Nothing</p>{/if}
	</div>
</div>

<style>
	.cpop {
		position: fixed;
		z-index: 95;
		width: min(260px, calc(100vw - 16px));
		max-height: min(300px, calc(100dvh - 16px));
		display: flex;
		flex-direction: column;
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.14);
		padding: 6px;
		box-sizing: border-box;
	}
	.cpop.up {
		transform: translateY(-100%);
	}
	input {
		width: 100%;
		box-sizing: border-box;
		margin-bottom: 4px;
	}
	.opts {
		overflow-y: auto;
		min-height: 0;
	}
	.opt {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		text-align: left;
		padding: 5px 6px;
		border-radius: calc(var(--radius) - 2px);
		font-size: var(--fs-sm);
		overflow-wrap: anywhere;
	}
	.opt:hover {
		background: var(--bg-elevated);
	}
	.box {
		width: 12px;
		height: 12px;
		flex-shrink: 0;
		border: 1.5px solid var(--border-strong);
		border-radius: 50%;
	}
	.box.multi {
		border-radius: 3px;
	}
	.opt.on .box {
		background: var(--accent);
		border-color: var(--accent);
	}
	.add {
		color: var(--accent);
	}
	.none {
		margin: 6px;
		font-size: var(--fs-sm);
		color: var(--text-faint);
	}
</style>
