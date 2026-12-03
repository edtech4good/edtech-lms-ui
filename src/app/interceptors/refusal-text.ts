import { escapeHtml } from '../models/media-library';

/** The catalogue's generic sentence for a refused change (`INVALID_INPUT`); the API's top-level `errormessage` when it has nothing more specific. */
export const GENERIC_INVALID_MESSAGE = "Some of the information isn't valid.";

/** The most messages one notice lists; any more are counted ("(and 2 more)"). */
export const MAX_REFUSAL_MESSAGES = 3;

/**
 * Joi's default wording for a failed pattern check quotes the submitted value (`... with value "..." fails to match ...`).
 * A message like that is never shown, so a value the person typed in a private field cannot reach a notice.
 */
const QUOTES_SUBMITTED_VALUE = /\swith value\s+["'“‘]/i;

/** How a sentence ends: a full stop, an exclamation or question mark, or the Khmer full stop. */
const SENTENCE_END = /[.!?\u17D4]$/;

/**
 * The words for a 400 whose top-level message is the generic one. The API puts the real sentence ("This question is used in
 * the quiz of ... Remove it there first.") on `fields[].message`, and the generic line told the author nothing. Returns the
 * field messages as plain text (each different one once, at most MAX_REFUSAL_MESSAGES, then "(and <n> more)"), or null when
 * the body is not that case or has no readable message: the caller then shows the API's own `errormessage` as before.
 * Never throws, whatever the body is (null, a string, a proxy's page).
 */
export function refusalFieldText(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as { code?: unknown; errormessage?: unknown; fields?: unknown };
  if (b.code !== 'INVALID_INPUT' || b.errormessage !== GENERIC_INVALID_MESSAGE) return null;
  if (!Array.isArray(b.fields)) return null;
  const said: string[] = [];
  for (const f of b.fields) {
    const m = typeof f === 'object' && f !== null ? (f as { message?: unknown }).message : undefined;
    if (typeof m !== 'string') continue;
    const text = m.trim();
    if (!text || QUOTES_SUBMITTED_VALUE.test(text) || said.includes(text)) continue;
    said.push(text);
  }
  if (said.length === 0) return null;
  // One message is shown exactly as sent. Several run together, so each ends like a sentence (a full stop is added to one that
  // has no ending mark; the Khmer full stop counts) and the rest are counted in brackets.
  if (said.length === 1) return said[0];
  const shown = said.slice(0, MAX_REFUSAL_MESSAGES).map((m) => (SENTENCE_END.test(m) ? m : `${m}.`));
  const more = said.length - shown.length;
  return more > 0 ? `${shown.join(' ')} (and ${more} more)` : shown.join(' ');
}

/** What the notice for a 400 says: the field messages when the top line is the generic one, else the API's own `errormessage`, else the generic line. */
export function badRequestNotice(body: unknown): string {
  const fields = refusalFieldText(body);
  if (fields !== null) return escapeHtml(fields);
  const said = typeof body === 'object' && body !== null ? (body as { errormessage?: unknown }).errormessage : undefined;
  // Escaped too: a message can carry a name somebody typed, and the notice renders HTML.
  return escapeHtml(typeof said === 'string' && said.trim() ? said : GENERIC_INVALID_MESSAGE);
}
