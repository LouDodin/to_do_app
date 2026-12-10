<script lang="ts">
	// The beta, for the admins (stores/beta.svelte.ts). bar: the slim bar under the top bar, while this
	// device runs the beta or a new one waits; otherwise the section of Settings.
	import { beta, onBeta, betaWaiting, versionText, enterBeta, leaveBeta, publishBeta, goBackLive } from '../stores/beta.svelte';
	import { askConfirm } from '../stores/confirm.svelte';
	import { toastStore } from '../stores/toast.svelte';

	let { bar = false }: { bar?: boolean } = $props();
	const s = $derived(beta.status);
	let hidden = $state('');
	try {
		hidden = sessionStorage.getItem('beta_hidden') ?? '';
	} catch {
		/* shown */
	}
	function hide() {
		hidden = s?.beta ?? '';
		try {
			sessionStorage.setItem('beta_hidden', hidden);
		} catch {
			/* until the next reload */
		}
	}
	function say(r: { ok: boolean; message: string }) {
		if (!r.ok) toastStore.error(`Beta: ${r.message}`);
		else if (r.message) toastStore.success(r.message);
	}
	async function publish() {
		if (await askConfirm({ title: 'Publish to everyone?', text: `All users get the beta of ${versionText(s?.beta)} within a couple of minutes. You can put the previous version back from Settings.`, ok: 'Publish' })) say(await publishBeta());
	}
	async function back() {
		if (await askConfirm({ title: 'Put the previous version back?', text: `All users go back to the version before ${versionText(s?.live)}. No task is lost.`, ok: 'Put it back', danger: true })) say(await goBackLive());
	}
</script>

{#if s?.admin}
	{#if bar}
		{#if onBeta()}
			<div class="bar" role="status">
				<b>Beta</b> <span class="what">only admins see this version</span>
				<button class="act main" disabled={!!beta.busy} onclick={publish}>{beta.busy === 'publish' ? 'Publishing…' : 'Publish to everyone'}</button>
				<button class="act" disabled={!!beta.busy} onclick={async () => say(await leaveBeta())}>Leave</button>
			</div>
		{:else if betaWaiting() && hidden !== s.beta && !s.chosen}
			<div class="bar" role="status">
				<span class="what">A beta is ready ({versionText(s.beta)})</span>
				<button class="act main" disabled={!!beta.busy} onclick={async () => say(await enterBeta())}>Try the beta</button>
				<button class="act" onclick={hide}>Later</button>
			</div>
		{/if}
	{:else}
		<section>
			<h2>Beta (admins)</h2>
			<p>
				{#if onBeta()}This device runs the beta of {versionText(s.beta)}. Everyone else has the version of {versionText(s.live)}.
				{:else if s.beta}A beta of {versionText(s.beta)} is ready. Everyone has the version of {versionText(s.live)}.
				{:else}No beta waiting: everyone has the version of {versionText(s.live)}.{/if}
				{#if s.installing}The PC is installing an update.{/if}
			</p>
			<div class="row">
				{#if onBeta()}
					<button class="btn btn-primary" disabled={!!beta.busy} onclick={publish}>{beta.busy === 'publish' ? 'Publishing… (a minute or two)' : 'Publish to everyone'}</button>
				{/if}
				{#if s.chosen}
					<button class="btn btn-outline" disabled={!!beta.busy} onclick={async () => say(await leaveBeta())}>Leave the beta on this device</button>
				{:else}
					<button class="btn btn-outline" disabled={!!beta.busy} onclick={async () => say(await enterBeta())}>Use the beta on this device</button>
				{/if}
				{#if s.can_go_back && !s.installing}
					<button class="btn btn-outline" disabled={!!beta.busy} onclick={back}>{beta.busy === 'go-back' ? 'Going back…' : 'Put the previous version back'}</button>
				{/if}
			</div>
		</section>
	{/if}
{/if}

<style>
	.bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 10px; padding: 4px 12px; background: color-mix(in srgb, #7e57c2 12%, var(--bg)); border-bottom: 1px solid color-mix(in srgb, #7e57c2 35%, transparent); font-size: var(--fs-xs); flex-shrink: 0; }
	.what { color: var(--text-dim); }
	.act { padding: 2px 10px; border: 1px solid var(--border); border-radius: 999px; font-size: inherit; }
	.act.main { background: var(--text); color: var(--bg); border-color: var(--text); }
	.act:disabled { opacity: 0.6; }
	section { margin-bottom: 24px; }
	h2 { font-size: var(--fs-md); margin: 0 0 8px; }
	p { margin: 0 0 8px; font-size: var(--fs-sm); color: var(--text-dim); }
	.row { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
