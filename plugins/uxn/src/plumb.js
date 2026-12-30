// SPDX-License-Identifier: EUPL-1.2
/**
 * Plumb message codec for `sys/plumb` (launcher.md §2.8, reader.md §10;
 * the same one-write-one-message contract as solaros-uxn doc/uxn.md).
 *
 * One write is one message: `key: value` headers, one per line, an
 * optional blank line, then an optional free-form body that passes
 * through verbatim. The host dispatches at the next event boundary, and
 * a fresh write replaces the pending message. A message with no
 * destination, or one with a malformed header line, drops with a host
 * log; delivery stays fire-and-forget.
 */

/**
 * @typedef {Object} PlumbMessage
 * @property {Record<string, string>} headers
 * @property {string} body
 */

/**
 * Parse one plumb message. Returns null when the message breaks the
 * header rules (a line without a `key: value` shape before the blank
 * line); callers drop it with a host log.
 *
 * @param {string} text
 * @returns {PlumbMessage | null}
 */
export function parsePlumbMessage(text) {
	/** @type {Record<string, string>} */
	const headers = {};
	const lines = String(text).split("\n");
	let i = 0;
	let body = false;
	for (; i < lines.length; i++) {
		const line = lines[i];
		if (line === "") {
			i += 1;
			body = true;
			break;
		}
		const sep = line.indexOf(":");
		if (sep === -1) return null;
		const key = line.slice(0, sep).trim();
		if (key === "") return null;
		headers[key] = line.slice(sep + 1).trim();
	}
	const rest = lines.slice(i).join("\n").replace(/\n+$/, "");
	return { headers, body: body ? rest : "" };
}
