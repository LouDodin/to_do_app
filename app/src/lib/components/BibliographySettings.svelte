<script lang="ts">
	// The Bibliography's settings (7 Dec 2026): what this account follows. Anyone can use the page for
	// their own subject: one topic per line ("Topic: keyword, keyword"), the current focus, the
	// statuses, and the daily watch.
	import Modal from './Modal.svelte';
	import { bib, changeBib, topicsToText, textToTopics } from '../stores/bibliography.svelte';
	import { toastStore } from '../stores/toast.svelte';

	let { onClose }: { onClose: () => void } = $props();
	let topics = $state(topicsToText(bib.s.topics));
	let focus = $state(bib.s.focus);
	let statuses = $state(bib.s.statuses.join(', '));
	let watch = $state(bib.s.watch);
	let mailto = $state(bib.s.mailto);
	const proposed = $derived(bib.s.topics.filter((t) => t.proposed));

	async function save(e: SubmitEvent) {
		e.preventDefault();
		const next = textToTopics(topics, bib.s.topics);
		const removed = bib.s.topics.filter((t) => !next.some((n) => n.name.toLowerCase() === t.name.toLowerCase())).map((t) => t.name);
		const focusChanged = focus.trim() !== bib.s.focus.trim();
		await changeBib((s) => ({
			...s,
			topics: next,
			removedTopics: [...new Set([...s.removedTopics, ...removed])],
			focus: focus.trim(),
			focusByUser: s.focusByUser || focusChanged,
			statuses: statuses.split(',').map((x) => x.trim()).filter(Boolean),
			watch,
			mailto: mailto.trim()
		}));
		toastStore.success('Bibliography settings saved');
		onClose();
	}
</script>

<Modal title="Bibliography settings" wide {onClose}>
	<form onsubmit={save} class="form">
		<label>
			<span class="section-title">What you work on now</span>
			<textarea rows="3" bind:value={focus} placeholder="e.g. fitting host–virus ODE models to coevolution data at several temperatures"></textarea>
			<small>The article of the day is the best one in your database for this.{#if !bib.s.focusByUser && bib.s.focus} Filled in by the night watch; change it to make it yours.{/if}</small>
		</label>
		<label>
			<span class="section-title">Topics you follow</span>
			<textarea rows="10" bind:value={topics} placeholder={'One per line, with keywords after a colon:\nHost–virus coevolution: coevolution, arms race, resistance\nThermal ecology: temperature, thermal performance'}></textarea>
			<small>Articles are put under a topic when its name or a keyword is in their title, abstract or keywords. The daily watch searches each topic.{#if proposed.length} Proposed by the night watch: {proposed.map((t) => t.name).join(', ')}.{/if}</small>
		</label>
		<label>
			<span class="section-title">Statuses</span>
			<input type="text" bind:value={statuses} />
			<small>Separated by commas. The first is for articles the watch suggests; the second for those you add.</small>
		</label>
		<label class="row"><input type="checkbox" bind:checked={watch} /> <span>Daily watch: each day, up to six new articles on your topics (from OpenAlex, a free public catalogue; only the topics' words are sent)</span></label>
		<label>
			<span class="section-title">E-mail for OpenAlex (optional)</span>
			<input type="email" bind:value={mailto} placeholder="you@example.org" />
			<small>OpenAlex answers faster to requests that give an address. It is sent to OpenAlex only.</small>
		</label>
		<div class="actions"><button type="button" class="btn" onclick={onClose}>Cancel</button><button class="btn btn-primary">Save</button></div>
	</form>
</Modal>

<style>
	.form {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	label.row {
		flex-direction: row;
		align-items: flex-start;
		gap: 8px;
		font-size: var(--fs-sm);
	}
	textarea,
	input[type='text'],
	input[type='email'] {
		width: 100%;
		box-sizing: border-box;
		padding: 6px 8px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font: inherit;
		font-size: var(--fs-sm);
	}
	small {
		color: var(--text-faint);
		font-size: var(--fs-xs);
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
</style>
