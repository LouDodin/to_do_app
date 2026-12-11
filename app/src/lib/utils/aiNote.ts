// A task's "To review" row (home page) shows only its title: Lou has to open each one to see what
// Claude actually did before Accept / Take back. The Night shift and the away shift both leave that
// note as the last line of the description, written by orga_cli.py's `review` command:
//   <p>AI (11 Dec): did such and such.</p>
// latestAiNote() pulls out the most recent one (several can build up across review rounds) as plain
// text, short enough for a one-line preview (12 Dec 2026).

const AI_NOTE = /<p>AI \([^)]*\):\s*([\s\S]*?)<\/p>/g;

function decodeEntities(s: string): string {
	return s
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#x27;/g, "'")
		.replace(/&amp;/g, '&');
}

export function latestAiNote(description: string | undefined | null, maxLength = 140): string | null {
	if (!description) return null;
	let last: string | null = null;
	for (const m of description.matchAll(AI_NOTE)) last = m[1];
	if (!last) return null;
	const text = decodeEntities(last.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
	if (!text) return null;
	return text.length > maxLength ? text.slice(0, maxLength - 1).trimEnd() + '…' : text;
}
