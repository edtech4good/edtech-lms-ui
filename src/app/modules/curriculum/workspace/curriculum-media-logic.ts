import { FileType } from '../../../models/enums/filetype.enum';
import { VIDEO_DOCUMENT_TYPE_ID, escapeHtml } from '../../../models/media-library';
import { formatPoints } from '../../../shared/curriculum/module-switch';
import { refusalFieldText } from '../../../interceptors/refusal-text';

/**
 * The Learning and Teacher plan sections of the lesson page, and the media picker that fills them, as plain functions (no
 * Angular): the rows of a section, which documents a picker offers and which are already in, the requests that adding makes,
 * the reorder list, the words said when a row is removed or switched, and how a refusal is worded. Tested in Node
 * (e2e/smoke/curriculum-media-logic.spec.ts); the components stay thin.
 */

export type MediaKind = 'learning' | 'plan';

/** The permissions of the two sections: central guards the teacher plan's routes with the learning permissions too. */
export const MEDIA_PERMISSION = {
  create: 'create_lessonlearning',
  update: 'update_lessonlearning',
  delete: 'delete_lessonlearning',
} as const;

/** The lesson's learning and plan rows as `GET lesson/content/:lessonid` answers them (the parts these sections read). */
export interface ContentLearning {
  lessonlearningid: string;
  lessonlearningname: string;
  lessonlearningstatus?: boolean | number;
  lessonlearningorder?: number | null;
  points?: number | null;
  documentid?: string | null;
  documentname?: string | null;
  documenttitle?: string | null;
  documenttypeid?: number | null;
}
export interface ContentPlan {
  lessonplanid: string;
  lessonplanname: string;
  lessonplanstatus?: boolean | number;
  lessonplanorder?: number | null;
  documentid?: string | null;
  documentname?: string | null;
  documenttitle?: string | null;
  documenttypeid?: number | null;
}
export interface MediaContent {
  learnings?: ContentLearning[];
  plans?: ContentPlan[];
}

// ---- Rows ------------------------------------------------------------------------------------------------

/** One row of a section as drawn: its name, what it holds, its state and where it sits. */
export interface MediaRow {
  id: string;
  name: string;
  /** What the row holds, "Video · intro.mp4", and for a learning row that is on its points: "Video · intro.mp4 · 20 points". */
  meta: string;
  off: boolean;
  order: number;
  documentid: string | null;
  /** The short word in the row's tile: "VID", "PDF"... */
  tile: string;
}

const isOff = (status: unknown): boolean => status === false || status === 0 || status === '0';

const TILES: Readonly<Record<number, string>> = {
  [FileType.AUDIO]: 'AUD',
  [FileType.VIDEO]: 'VID',
  [FileType.HTML]: 'WEB',
  [FileType.TEXT]: 'TXT',
  [FileType.PDF]: 'PDF',
  [FileType.IMAGE]: 'IMG',
  [FileType.ZIP]: 'ZIP',
  [FileType.SLIDES]: 'SLD',
  [FileType.DOCUMENT]: 'DOC',
  [FileType.SPREADSHEET]: 'XLS',
};
export const tileOf = (typeId: number | null | undefined): string => (typeId != null && TILES[typeId]) || 'FILE';

const TYPE_WORDS: Readonly<Record<number, string>> = {
  [FileType.AUDIO]: 'Audio',
  [FileType.VIDEO]: 'Video',
  [FileType.HTML]: 'Web page',
  [FileType.TEXT]: 'Text',
  [FileType.PDF]: 'PDF',
  [FileType.IMAGE]: 'Image',
  [FileType.ZIP]: 'Archive',
  [FileType.SLIDES]: 'Slides',
  [FileType.DOCUMENT]: 'Document',
  [FileType.SPREADSHEET]: 'Spreadsheet',
};
export const typeWord = (typeId: number | null | undefined): string => (typeId != null && TYPE_WORDS[typeId]) || 'File';

export const pointsWord = (n: number): string => `${formatPoints(n)} ${n === 1 ? 'point' : 'points'}`;

const present = (text: string | null | undefined): string => (typeof text === 'string' ? text.trim() : '');

/** The key an upload is stored under: a uuid and an extension. It means nothing to a person, so it is not shown beside a title. */
const KEY_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\./i;

/** The file name to show second: always when there is no title (it is the label's fallback elsewhere), never a bare uuid key when a title exists. */
export function fileNameShown(title: string | null | undefined, name: string | null | undefined): string {
  const file = present(name);
  return present(title) !== '' && KEY_NAME.test(file) ? '' : file;
}

/** What a row or card says it holds: the file's type and its file name ("Video · intro.mp4"). */
export const holdsText = (typeId: number | null | undefined, title: string | null | undefined, name: string | null | undefined): string =>
  [typeWord(typeId), fileNameShown(title, name)].filter((p) => p !== '').join(' · ');

/** The rows of one section in the order central answered them (it sorts by each row's order), switched-off ones included. */
export function mediaRowsOf(content: MediaContent, kind: MediaKind): MediaRow[] {
  if (kind === 'learning') {
    return (content.learnings ?? []).map((l, i) => {
      const off = isOff(l.lessonlearningstatus);
      const points = !off && typeof l.points === 'number' && Number.isFinite(l.points) ? pointsWord(l.points) : '';
      return {
        id: l.lessonlearningid,
        name: l.lessonlearningname,
        meta: [holdsText(l.documenttypeid, l.documenttitle, l.documentname), points].filter((p) => p !== '').join(' · '),
        off,
        order: typeof l.lessonlearningorder === 'number' ? l.lessonlearningorder : i + 1,
        documentid: l.documentid ?? null,
        tile: tileOf(l.documenttypeid),
      };
    });
  }
  return (content.plans ?? []).map((p, i) => ({
    id: p.lessonplanid,
    name: p.lessonplanname,
    meta: holdsText(p.documenttypeid, p.documenttitle, p.documentname),
    off: isOff(p.lessonplanstatus),
    order: typeof p.lessonplanorder === 'number' ? p.lessonplanorder : i + 1,
    documentid: p.documentid ?? null,
    tile: tileOf(p.documenttypeid),
  }));
}

/** The documents a section already holds (a document is in a lesson's learning, or its plan, once). */
export const documentsIn = (rows: readonly MediaRow[]): Set<string> => new Set(rows.map((r) => r.documentid).filter((d): d is string => d !== null && d !== ''));

/** The full list a reorder sends: every row of the section in its shown order, switched-off ones included. */
export const reorderIds = (rows: readonly MediaRow[]): string[] => rows.map((r) => r.id);

/** Rows in a pending order (a drop or a held row); a row the order does not know goes last. */
export function inOrder(rows: readonly MediaRow[], ids: readonly string[] | null): MediaRow[] {
  if (ids === null) return [...rows];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const sorted = ids.map((id) => byId.get(id)).filter((r): r is MediaRow => r !== undefined);
  const seen = new Set(sorted.map((r) => r.id));
  return [...sorted, ...rows.filter((r) => !seen.has(r.id))];
}

// ---- The picker ----------------------------------------------------------------------------------------------

/** A document of the library as the list answers it. */
export interface PickerDoc {
  documentid: string;
  documentname: string;
  documenttitle?: string | null;
  documenttypeid?: number | null;
}

export const PICKER_PAGE_SIZE = 12;

/** What a document is called: its title, else its file name. */
export const docLabel = (d: PickerDoc): string => present(d.documenttitle) || present(d.documentname);

/** The type filter's options, "" being every type. */
export const TYPE_FILTER_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'All types' },
  ...Object.keys(TYPE_WORDS).map((id) => ({ value: id, label: TYPE_WORDS[Number(id)] })),
];

/**
 * The library request's filter: the name or title typed (central matches either), and the type. Learning only ever offers
 * videos; the plan offers the chosen type, or every type. The tag search is not used: central's finds nothing.
 */
export function pickerFilter(kind: MediaKind, search: string, typeId: string, organisationId: string | null = null): Array<{ key: string; value: string }> {
  const out: Array<{ key: string; value: string }> = [];
  // the documents of the lesson's owner only: a platform user sees every organisation's otherwise
  if (organisationId) out.push({ key: 'organisationid', value: organisationId });
  const text = search.trim();
  if (text !== '') out.push({ key: 'documentname', value: text });
  if (kind === 'learning') out.push({ key: 'documenttypeid', value: String(VIDEO_DOCUMENT_TYPE_ID) });
  else if (typeId !== '') out.push({ key: 'documenttypeid', value: typeId });
  return out;
}

/** The pages a total makes (at least one). */
export const pageCount = (total: number, size: number = PICKER_PAGE_SIZE): number => Math.max(1, Math.ceil(total / size));

/** A selection in the order the files were picked. */
export function toggled(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
}

export const addButtonText = (n: number): string => (n === 0 ? 'Add files' : n === 1 ? 'Add 1 file' : `Add ${n} files`);
export const addedText = (n: number): string => (n === 1 ? 'Added 1 file.' : `Added ${n} files.`);
export const ALREADY_IN = 'Already in this lesson';
export const NOT_A_VIDEO = 'Only video files can be added to Learning.';

export const pickerTitle = (kind: MediaKind): string => (kind === 'learning' ? 'Add media to Learning' : 'Add media to Teacher plan');

// ---- Adding ------------------------------------------------------------------------------------------------------

export const NAME_MIN = 3;
export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 500;
export const FALLBACK_NAME = 'Media file';

/** `text` cut to at most `max` characters, never in the middle of a surrogate pair. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  const end = code >= 0xd800 && code <= 0xdbff ? max - 1 : max;
  return text.slice(0, end).trimEnd();
}

/**
 * The name a new row gets: the document's title, else its file name, cut to 100. Central wants 3 to 100 characters, so a
 * title of one or two characters falls back to the file name, and a file name that short too to a plain word.
 */
export function mediaName(doc: PickerDoc): string {
  for (const candidate of [present(doc.documenttitle), present(doc.documentname)]) {
    const text = cut(candidate, NAME_MAX);
    if (text.length >= NAME_MIN) return text;
  }
  return FALLBACK_NAME;
}

/** One request of adding: `POST lesson/learning/<lesson>` or `POST lesson/plan/<lesson>` with these (the body's keys are the service's). */
export interface MediaCreate {
  documentid: string;
  name: string;
  description: string;
  order: number;
}

/**
 * The requests that adding the chosen documents makes, in the order they were chosen: each named after its document, with the
 * same words as its description (central needs one), one place after the section's last (switched-off rows count). A document
 * the section already holds is left out.
 */
export function addPlan(docs: readonly PickerDoc[], rows: readonly MediaRow[]): MediaCreate[] {
  const held = documentsIn(rows);
  const seen = new Set<string>();
  let order = rows.reduce((top, r) => Math.max(top, r.order), 0);
  const out: MediaCreate[] = [];
  for (const doc of docs) {
    if (held.has(doc.documentid) || seen.has(doc.documentid)) continue;
    seen.add(doc.documentid);
    order += 1;
    const name = mediaName(doc);
    out.push({ documentid: doc.documentid, name, description: cut(name, DESCRIPTION_MAX), order });
  }
  return out;
}

// ---- Words -------------------------------------------------------------------------------------------------------------

export const removeQuestion = (name: string): string => `Remove "${name}" from this lesson?`;
export const REMOVE_KEEPS = 'The file stays in the media library.';
export const removeConsequence = (kind: MediaKind): string =>
  kind === 'learning' ? "The lesson's points are shared out again over its other steps." : 'Learners never see the teacher plan; facilitators stop seeing it after the next publish.';
export const removedText = (name: string): string => `${name} was removed from the lesson.`;
export const switchedText = (name: string, direction: 'on' | 'off'): string => `${name} is switched ${direction}.`;
/** The switch's name is the row's; whether it is on is `aria-checked`'s to say. */
export const switchLabel = (name: string): string => name;
export const removeLabel = (name: string): string => `Remove ${name} from lesson`;
/** The line a refused add says: the file's name, then central's reason ("Intro video: That file is already in this lesson."). */
export const refusalLine = (name: string, status: number | undefined, body: unknown): string => `${escapeHtml(name)}: ${refusalSentence(status, body)}`;
export const UPLOAD_RUNNING = 'An upload is in progress. You can close this when it finishes.';
export const SECTION_REREAD_FAILED = 'The lesson could not be read again. Reload the page.';

/**
 * The one sentence a refused or failed add says (the adds opt out of the interceptor, so this is the only notice): central's own
 * words for a refusal, a plain line for a missing permission, and a connection line for anything else. Escaped, since the
 * notice renders HTML.
 */
export function refusalSentence(status: number | undefined, body: unknown): string {
  const said = typeof body === 'object' && body !== null ? (body as { errormessage?: unknown }).errormessage : undefined;
  const own = typeof said === 'string' && said.trim() !== '' ? said.trim() : '';
  if (status === 403) return "You don't have permission to do that.";
  if (status === 400) {
    const fields = refusalFieldText(body);
    return escapeHtml(fields ?? (own || "Some of the information isn't valid."));
  }
  if (status === 404 || status === 409) return escapeHtml(own || (status === 409 ? 'That file is already in this lesson.' : 'That record was not found. It may have been removed, or it may not be yours to see.'));
  return 'Something went wrong. Check the connection and try again.';
}

// ---- Replacing a file -----------------------------------------------------------------------------------------------

export const REPLACE_LABEL = 'Replace file';
export const replaceName = (name: string): string => `Replace the file of ${name}`;
export const replaceTitle = (kind: MediaKind): string => (kind === 'learning' ? 'Replace the file in this Learning item' : 'Replace the file in this Teacher plan item');
export const replacedText = (name: string): string => `The file of ${name} was replaced.`;
/** Central's update route needs a description, and an item the importer wrote may have none: it is not given one that nobody wrote. */
export const replaceNeedsDescription = (name: string): string => `${name} has no description, so its file can't be replaced here yet.`;

/** What the route needs of the stored item: its lesson, its name and its description (which it writes back as they are). */
export interface StoredItem {
  lessonid: string;
  name: string;
  description: string;
}

/** The stored item out of `GET lesson/learning/:lesson/:id` or `GET lesson/plan/:lesson/:id`; null when the answer is not one. */
export function storedItemOf(kind: MediaKind, data: unknown): StoredItem | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  const name = d[kind === 'learning' ? 'lessonlearningname' : 'lessonplanname'];
  const description = d[kind === 'learning' ? 'lessonlearningdescription' : 'lessonplandescription'];
  const lessonid = d['lessonid'];
  if (typeof lessonid !== 'string' || typeof name !== 'string') return null;
  return { lessonid, name, description: typeof description === 'string' ? description : '' };
}

/**
 * The body of the update: the new document with the item's own lesson, name and description, as stored. Nothing else is sent, so
 * its order, status, points, type and translations stay as they are (the route writes only the name, the description and the file,
 * and leaves the type, the body and the order alone when they are not named).
 */
export function replaceBody(kind: MediaKind, item: StoredItem, documentid: string): Record<string, string> {
  return kind === 'learning'
    ? { lessonid: item.lessonid, documentid, lessonlearningname: item.name, lessonlearningdescription: item.description }
    : { lessonid: item.lessonid, documentid, lessonplanname: item.name, lessonplandescription: item.description };
}
