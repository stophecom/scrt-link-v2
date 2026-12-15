// Last line of defense for the MCP server's one rule: nothing secret reaches the model.
// Every tool result passes through `assertNoLeak` with the values that call handled
// (plaintext, links, link keys); if any of them appears in the result, the result is
// replaced by an error. The tools are written not to include them in the first place.

/** Shorter values are skipped: they collide with ordinary words and paths. */
const MIN_TAINT_LENGTH = 8;

export class LeakError extends Error {
	constructor() {
		super('Refusing to return a result that contains secret material.');
	}
}

/** Throws LeakError if the serialized `result` contains any of `tainted`. */
export const assertNoLeak = (result: unknown, tainted: Iterable<string | undefined | null>) => {
	const serialized = JSON.stringify(result) ?? '';
	// JSON escapes quotes, backslashes and newlines: check both forms.
	for (const value of tainted) {
		if (!value || value.length < MIN_TAINT_LENGTH) continue;
		const escaped = JSON.stringify(value).slice(1, -1);
		if (serialized.includes(value) || serialized.includes(escaped)) throw new LeakError();
	}
};

/**
 * Strips control and bidirectional-override characters and caps the length of text that
 * came from outside (server error messages), so it can't smuggle formatting or hidden
 * instructions into the model's context.
 */
export const sanitizeExternalText = (text: string, max = 200) =>
	text
		// eslint-disable-next-line no-control-regex
		.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, max);
