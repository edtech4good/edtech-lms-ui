import { TemplateType } from '../../../models/enums/templatetypes.enum';
import { escapeHtml } from '../../../models/media-library';
import { refusalFieldText } from '../../../interceptors/refusal-text';
import { ApiContentQuestion, ApiLessonContent } from './curriculum-lesson-logic';
import { cut, pointsWord } from './curriculum-media-logic';

/**
 * The Practice and Quiz sections of the lesson page, and the question picker that fills them, as plain functions (no Angular):
 * the groups (a practice or a quiz) and their question rows with what each link says about its question, which bank questions the
 * picker offers and which it shows as already added, the requests that adding makes (the practice or quiz first when the lesson has
 * none), the reorder list, and the words said. Tested in Node (e2e/smoke/curriculum-question-logic.spec.ts); the components stay thin.
 */

/** `level` is a module's own quiz: one group, no practice or quiz row to make, and a lesson tie on each link. */
export type QuestionKind = 'practice' | 'quiz' | 'level';

/** The permissions of the two sections: the links use the edit-question permission, the practice or quiz row its own. */
export const QUESTION_PERMISSION: Readonly<Record<QuestionKind, { link: string; create: string; update: string }>> = {
  practice: { link: 'edit_practice_question', create: 'create_lessonpractice', update: 'update_lessonpractice' },
  quiz: { link: 'edit_quiz_question', create: 'create_lessonquiz', update: 'update_lessonquiz' },
  // a module's quiz has its own permission per action (MODULE_QUIZ_PERMISSION); these are never read for it
  level: { link: 'create_level_quiz_question', create: '', update: '' },
};
/** Reading the question bank (the picker's list) and editing a question (the row's link to it). */
export const BANK_PERMISSION = 'view_question';
export const EDIT_QUESTION_PERMISSION = 'update_question';

export const kindTitle = (kind: QuestionKind): string => (kind === 'practice' ? 'Practice' : kind === 'level' ? 'Module quiz' : 'Quiz');
export const kindWord = (kind: QuestionKind): string => (kind === 'practice' ? 'practice' : 'quiz');
const kindPlural = (kind: QuestionKind): string => (kind === 'practice' ? 'practices' : 'quizzes');

// ---- What a link says about its question ----------------------------------------------------------------------

/**
 * `foreign`: the question is another organisation's, or gone (central answers nulls): the link can only be removed.
 * `removed`: the question was deleted in the bank. `off`: it is switched off in the bank. `ok`: learners can be given it.
 */
export type LinkState = 'ok' | 'removed' | 'off' | 'foreign';

const isOn = (v: unknown): boolean => v === true || v === 1 || v === '1';
const isOffValue = (v: unknown): boolean => v === false || v === 0 || v === '0';

export function linkStateOf(q: ApiContentQuestion): LinkState {
  // a question the caller cannot read comes back without its deleted flag, as well as without its words
  if (q.isdeleted === null || q.isdeleted === undefined) return 'foreign';
  if (isOn(q.isdeleted)) return 'removed';
  if (isOffValue(q.questionstatus)) return 'off';
  return 'ok';
}

export const NOT_AVAILABLE = 'Question not available';
export const REMOVED_IN_BANK = 'Removed from the bank';
export const OFF_IN_BANK = 'Off in the bank';

export const stateNote = (state: LinkState): string => (state === 'removed' ? REMOVED_IN_BANK : state === 'off' ? OFF_IN_BANK : '');

/** The reason a link's switch cannot be turned on (or at all), for its tooltip and description; empty when it can. */
export function switchReason(state: LinkState, linkOff: boolean): string {
  if (state === 'foreign') return 'This question is not available, so it can only be removed.';
  if (!linkOff) return '';
  if (state === 'removed') return "This question was removed from the bank, so it can't be switched on.";
  if (state === 'off') return 'This question is off in the bank. Switch it on there first.';
  return '';
}

/** Whether the link's switch can be moved: never for a question that is not available; on only for a question that is fine. */
export const switchEnabled = (state: LinkState, linkOff: boolean): boolean => (state === 'foreign' ? false : linkOff ? state === 'ok' : true);

// ---- Types --------------------------------------------------------------------------------------------------

/** A question type's short word for the row's tile. */
const TILE_OF = (id: number): string => (id >= 1 && id <= 4 ? 'MCQ' : id === 5 || id === 6 ? 'ORD' : id === 7 ? 'ASC' : id === 8 ? 'FIB' : 'Q&A');
export const tileOf = (typeId: number | null | undefined): string => (typeId != null && typeId in TemplateType ? TILE_OF(typeId) : 'Q');
export const typeWord = (typeId: number | null | undefined): string => (typeId != null && typeId in TemplateType ? (TemplateType as Record<number, { templatename: string }>)[typeId].templatename : 'Question');

/** The picker's type filter: "" is every type. */
export const TYPE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'All types' },
  ...Object.entries(TemplateType as Record<string, { templatename: string }>).map(([id, t]) => ({ value: id, label: t.templatename })),
];

// ---- Rows and groups ----------------------------------------------------------------------------------------

/** One question link as drawn. */
export interface QuestionRow {
  /** The link's id (the practice's or quiz's own id for this question). */
  id: string;
  questionid: string;
  /** The question's words; "Question not available" for one that is. */
  name: string;
  identifier: string;
  /** "Q-Text-A-Text · q-001". */
  meta: string;
  tile: string;
  /** The link is switched off. */
  off: boolean;
  state: LinkState;
  /** "Removed from the bank", "Off in the bank", or empty. */
  note: string;
  order: number;
  switchEnabled: boolean;
  switchReason: string;
  /** The question can be opened to edit (it is the caller's and not deleted). */
  editable: boolean;
  /** A module quiz link only: the lesson it is tied to. */
  lesson?: { id: string; name: string } | null;
}

const present = (t: string | null | undefined): string => (typeof t === 'string' ? t.trim() : '');

export function rowsOf(links: readonly ApiContentQuestion[] | undefined): QuestionRow[] {
  return (links ?? []).map((q, i) => {
    const state = linkStateOf(q);
    const identifier = present(q.questionidentifier);
    const off = isOffValue(q.status);
    const text = present(q.questiontext);
    return {
      id: q.id ?? '',
      questionid: q.questionid ?? '',
      name: state === 'foreign' ? NOT_AVAILABLE : text || identifier || 'Untitled question',
      identifier,
      meta: state === 'foreign' ? '' : [typeWord(q.templatetypeid), identifier].filter((p) => p !== '').join(' · '),
      tile: state === 'foreign' ? '?' : tileOf(q.templatetypeid),
      off,
      state,
      note: stateNote(state),
      order: typeof q.order === 'number' ? q.order : i + 1,
      switchEnabled: switchEnabled(state, off),
      switchReason: switchReason(state, off),
      editable: state !== 'foreign' && state !== 'removed',
    };
  });
}

/** One practice or quiz of the lesson, with its question rows. */
export interface QuestionGroup {
  id: string;
  name: string;
  off: boolean;
  /** "20 points" while it is on and the read gave its share; empty otherwise. */
  points: string;
  order: number;
  rows: QuestionRow[];
  /** It is on but holds no question learners can be given. */
  empty: boolean;
}

export const emptyWarning = (kind: QuestionKind): string => `Learners will see an empty ${kindWord(kind)}.`;

/** A switched-on group learners would see empty: no link that is on and whose question is fine. */
export const isEmptyGroup = (off: boolean, rows: readonly QuestionRow[]): boolean => !off && !rows.some((r) => !r.off && r.state === 'ok');

export function groupsOf(content: ApiLessonContent, kind: QuestionKind): QuestionGroup[] {
  const raw =
    kind === 'practice'
      ? (content.practices ?? []).map((p) => ({ id: p.lessonpracticeid, name: p.lessonpracticename, status: p.lessonpracticestatus, order: p.lessonpracticeorder, points: p.points, questions: p.questions }))
      : (content.quizzes ?? []).map((q) => ({ id: q.lessonquizid, name: q.lessonquizname, status: q.lessonquizstatus, order: q.lessonquizorder, points: q.points, questions: q.questions }));
  return raw.map((g, i) => {
    const off = isOffValue(g.status);
    const rows = rowsOf(g.questions);
    return {
      id: g.id,
      name: g.name,
      off,
      points: !off && typeof g.points === 'number' && Number.isFinite(g.points) ? pointsWord(g.points) : '',
      order: typeof g.order === 'number' ? g.order : i + 1,
      rows,
      empty: isEmptyGroup(off, rows),
    };
  });
}

/** The note shown when a lesson has more than one practice or quiz (none can be added). */
export const severalNote = (kind: QuestionKind, n: number): string => (n > 1 ? `This lesson has ${n} ${kindPlural(kind)}. New lessons get one.` : '');

/** The full list a reorder sends: every link of the group in its shown order, switched-off ones included. */
export const reorderIds = (rows: readonly QuestionRow[]): string[] => rows.map((r) => r.id);

/** Rows in a pending order (a drop or a held row); a row the order does not know goes last. */
export function inOrder(rows: readonly QuestionRow[], ids: readonly string[] | null): QuestionRow[] {
  if (ids === null) return [...rows];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const sorted = ids.map((id) => byId.get(id)).filter((r): r is QuestionRow => r !== undefined);
  const seen = new Set(sorted.map((r) => r.id));
  return [...sorted, ...rows.filter((r) => !seen.has(r.id))];
}

// ---- The picker -----------------------------------------------------------------------------------------------

/** A bank question as the list answers it (the parts the picker reads). */
export interface BankQuestion {
  questionid: string;
  questionidentifier: string;
  questiontext?: string | null;
  templatetypeid?: number | null;
  questiontags?: unknown;
  questionstatus?: boolean | number | null;
  isdeleted?: boolean | number | null;
}

export const BANK_PAGE_SIZE = 10;

/**
 * Whether the picker offers a Tag filter. Off for now: central matches a tag against the question's JSON list with a pattern that
 * wraps the tag in quotes and so never matches a stored ["tag"], and the filter returns nothing. The code stays, behind this one
 * constant, for when central is fixed.
 */
export const TAG_FILTER_ENABLED = false;

/**
 * The list request's filter. Central's list can narrow by identifier, tag, type and status (and not by the question's words), all
 * of them substring matches that must all hold. Only questions that are switched on are asked for. The type and the tag are
 * matched exactly on the answer too (`offered`), since a type "1" would also match 10, 11 and the rest.
 */
export function bankFilter(search: string, typeId: string, tag: string, organisationId: string | null = null): Array<{ key: string; value: string }> {
  const out: Array<{ key: string; value: string }> = [{ key: 'questionstatus', value: 'true' }];
  // the questions of the lesson's owner only: a platform user sees every organisation's otherwise
  if (organisationId) out.push({ key: 'organisationid', value: organisationId });
  const text = search.trim();
  if (text !== '') out.push({ key: 'questionidentifier', value: text });
  if (typeId !== '') out.push({ key: 'templatetypeid', value: typeId });
  if (tag !== '') out.push({ key: 'questiontags', value: tag });
  return out;
}

const tagsOf = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.filter((t): t is string => typeof t === 'string');
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
    } catch {
      return [];
    }
  }
  return [];
};

/** The questions of an answer the picker offers: not deleted, not switched off, and exactly the type and the tag asked for. */
export function offered(rows: readonly BankQuestion[], typeId: string, tag: string): BankQuestion[] {
  return rows.filter((q) => {
    if (isOn(q.isdeleted) || isOffValue(q.questionstatus)) return false;
    if (typeId !== '' && String(q.templatetypeid ?? '') !== typeId) return false;
    if (tag !== '' && !tagsOf(q.questiontags).includes(tag)) return false;
    return true;
  });
}

/** The ids of the questions a group already holds (a link to another organisation's question counts): the picker shows them disabled. */
export const linkedIds = (rows: readonly QuestionRow[]): Set<string> => new Set(rows.map((r) => r.questionid).filter((id) => id !== ''));

/** A type or a tag is asked for: central's match is on text, so its pages hold false matches and only the answer is exact. */
export const isNarrowed = (typeId: string, tag: string): boolean => typeId !== '' || tag !== '';

/**
 * The page's label. With a type or tag on, the pages central counted are not the pages of the exact matches, so no total is
 * claimed: "Page 2". Without, "Page 2 of 5".
 */
export const pageLabel = (index: number, pages: number, narrowed: boolean): string => (narrowed ? `Page ${index}` : `Page ${index} of ${pages}`);

/** Next is allowed while there are more pages: by the total, or, with a type or tag on, while central's page came back full. */
export const hasNextPage = (index: number, pages: number, narrowed: boolean, rawCount: number, pageSize: number = BANK_PAGE_SIZE): boolean => (narrowed ? rawCount >= pageSize : index < pages);

/** What an empty list says: with a type or tag on and central having sent rows that were not exact matches, only this page has none. */
export function emptyText(typeId: string, tag: string, rawCount: number): string {
  if (!isNarrowed(typeId, tag) || rawCount === 0) return NOTHING_MATCHES;
  if (typeId !== '') return `No ${typeWord(Number(typeId))} question on this page.`;
  return `No question with the tag "${tag}" on this page.`;
}

export const pageCount = (total: number, size: number = BANK_PAGE_SIZE): number => Math.max(1, Math.ceil(total / size));

/** A selection in the order the questions were picked. */
export function toggled(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
}

export const ALREADY_ADDED = 'Already added';
export const pickerTitle = (kind: QuestionKind): string => `Add questions to ${kindTitle(kind)}`;
export const pickerSubtitle = (lessonName: string, kind: QuestionKind): string => `${lessonName} · ${kind === 'practice' ? 'ungraded' : 'graded'}`;
export const addButtonText = (n: number): string => (n === 0 ? 'Add questions' : n === 1 ? 'Add 1 question' : `Add ${n} questions`);
export const addedText = (n: number): string => (n === 1 ? 'Added 1 question.' : `Added ${n} questions.`);
export const selectedText = (n: number): string => (n === 0 ? '' : `${n} selected`);
export const UPLOAD_NOTE = '';

// ---- Adding ----------------------------------------------------------------------------------------------------

export const NAME_MAX = 100;
export const NAME_MIN = 3;

/**
 * The name a practice or quiz made for a lesson that has none gets: the lesson's name cut to 100, and " (2)" (then " (3)") when a
 * practice or quiz of that lesson already has it. A lesson name shorter than central's 3 characters falls back to the plain word.
 */
export function newGroupName(lessonName: string, kind: QuestionKind, taken: readonly string[]): string {
  const base = cut(present(lessonName), NAME_MAX);
  const root = base.length >= NAME_MIN ? base : kindTitle(kind);
  if (!taken.includes(root)) return root;
  for (let n = 2; n < 1000; n += 1) {
    const suffix = ` (${n})`;
    const name = `${cut(root, NAME_MAX - suffix.length)}${suffix}`;
    if (!taken.includes(name)) return name;
  }
  return root;
}

/** The practice or quiz that adding makes first: central needs a name, a description, an order and its points (it shares them out). */
export interface GroupCreate {
  name: string;
  description: string;
  order: number;
  points: number;
}
/** One question link to make. */
export interface LinkAdd {
  questionid: string;
  identifier: string;
  order: number;
}
export interface AddPlan {
  /** Set when the lesson has no practice (or quiz) yet: it is made, then the links go in it. */
  create: GroupCreate | null;
  links: LinkAdd[];
}

/**
 * The requests that adding the chosen questions makes, in the order they were chosen. Into a group the lesson has: one link each
 * one place after the group's last (switched-off links count), leaving out a question it already holds. Into none: the group is
 * made first (named after the lesson, order 1 or after the lesson's other groups, 0 points since central shares them out), then
 * the links from place 1.
 */
export function addPlan(kind: QuestionKind, target: QuestionGroup | null, groups: readonly QuestionGroup[], lessonName: string, picked: readonly BankQuestion[]): AddPlan {
  const held = target === null ? new Set<string>() : linkedIds(target.rows);
  const seen = new Set<string>();
  let order = target === null ? 0 : target.rows.reduce((top, r) => Math.max(top, r.order), 0);
  const links: LinkAdd[] = [];
  for (const q of picked) {
    if (held.has(q.questionid) || seen.has(q.questionid)) continue;
    seen.add(q.questionid);
    order += 1;
    links.push({ questionid: q.questionid, identifier: q.questionidentifier, order });
  }
  if (target !== null) return { create: null, links };
  const name = newGroupName(lessonName, kind, groups.map((g) => g.name));
  return { create: { name, description: name, order: groups.reduce((top, g) => Math.max(top, g.order), 0) + 1, points: 0 }, links };
}

// ---- Words ---------------------------------------------------------------------------------------------------------

export const removeAsk = (kind: QuestionKind): string => `Remove this question from the ${kindWord(kind)}?`;
export const REMOVE_STAYS = 'It stays in the question bank.';
export const removedText = (kind: QuestionKind): string => `The question was removed from the ${kindWord(kind)}.`;
export const switchedText = (label: string, direction: 'on' | 'off'): string => `${label} is switched ${direction}.`;
export const removeLabel = (name: string, kind: QuestionKind): string => `Remove ${name} from the ${kindWord(kind)}`;
export const editLabel = (name: string): string => `Edit question ${name}`;
/** The practice's or quiz's switch name: both are named after the lesson when imported, so the kind comes first. */
export const groupSwitchLabel = (kind: QuestionKind, name: string): string => `${kindTitle(kind)}: ${name}`;
export const SECTION_REREAD_FAILED = 'The lesson could not be read again. Reload the page.';
export const BANK_FAILED = 'The question bank could not be loaded. Try again.';
export const NOTHING_MATCHES = 'No question in the bank matches.';
export const NO_QUESTIONS_YET = 'Nothing here yet.';

/** The line a refused add says: the question's identifier (or the new group's name), then central's reason. Escaped, since the notice renders HTML. */
export const refusalLine = (label: string, status: number | undefined, body: unknown): string => `${escapeHtml(label)}: ${refusalSentence(status, body)}`;

/** The one sentence a refused or failed add says (the adds opt out of the interceptor): central's own words, a line for a missing permission, or a connection line. Escaped. */
export function refusalSentence(status: number | undefined, body: unknown): string {
  const said = typeof body === 'object' && body !== null ? (body as { errormessage?: unknown }).errormessage : undefined;
  const own = typeof said === 'string' && said.trim() !== '' ? said.trim() : '';
  if (status === 403) return "You don't have permission to do that.";
  if (status === 400) return escapeHtml(refusalFieldText(body) ?? (own || "Some of the information isn't valid."));
  if (status === 404 || status === 409) return escapeHtml(own || (status === 409 ? 'That question is already there.' : 'That record was not found. It may have been removed, or it may not be yours to see.'));
  return 'Something went wrong. Check the connection and try again.';
}

// ---- "Write a new one" -------------------------------------------------------------------------------------------

/** The picker's two tabs: the bank, and the question form. */
export type PickerTab = 'bank' | 'write';
export const BANK_TAB = 'Pick from the bank';
export const WRITE_TAB = 'Write a new one';
export const NEW_QUESTION = '+ New question';
export const WRITE_SUBMIT = 'Create and add';
export const CREATED_AND_ADDED = 'Question created and added.';
export const IDENTIFIER_TAKEN = 'A question with this identifier already exists.';

/** The tabs the picker shows: the bank needs the right to read it, the form the right to make a question. */
export const tabsOf = (canBank: boolean, canWrite: boolean): PickerTab[] => [...(canBank ? (['bank'] as const) : []), ...(canWrite ? (['write'] as const) : [])];

/** The tab the picker opens on: the one asked for when it is there, else the first there is. */
export function startTabOf(wanted: PickerTab, available: readonly PickerTab[]): PickerTab {
  return available.includes(wanted) ? wanted : available[0] ?? 'bank';
}

/** The sentence under the identifier when central says it is taken: central's own words, else ours. Plain text (a field, not a notice). */
export function identifierTakenText(body: unknown): string {
  const said = typeof body === 'object' && body !== null ? (body as { errormessage?: unknown }).errormessage : undefined;
  return typeof said === 'string' && said.trim() !== '' ? said.trim() : IDENTIFIER_TAKEN;
}

/** The sentence with a full stop, unless it already ends in one (an English or a Khmer one). */
const stopped = (sentence: string): string => (/[.!?។]$/.test(sentence) ? sentence : `${sentence}.`);

/** The notice when the question is in the bank but is not in the practice or quiz: say what was done and what was not. */
export const createdNotAddedText = (reasonSentence: string): string => `The question was created in the bank but could not be added: ${stopped(reasonSentence)}`;

/** What came of writing a question and adding it: the facts of each step, as the page saw them. */
export interface WriteSteps {
  identifier: string;
  /** The status and body of the refused question create; undefined when it went through. */
  create?: { status: number | undefined; body: unknown };
  /** The id central answered for the new question; null when it did not say. */
  questionid: string | null;
  /** The first failure of making the practice or quiz or of linking the question; null when both went through. */
  link: { status: number | undefined; body: unknown } | null;
}
export type WriteOutcome =
  /** The identifier is taken: the dialog stays on the form, the words go against the field, everything typed stays. */
  | { kind: 'identifier-taken'; message: string }
  /** Another refusal of the create: one notice, the dialog stays on the form. */
  | { kind: 'create-refused'; notice: string }
  /** The question is in the bank but not in the practice or quiz: one notice, and the picker goes to the bank searching for it. */
  | { kind: 'created-not-added'; notice: string; search: string }
  | { kind: 'done'; notice: string };

export function writeOutcome(s: WriteSteps): WriteOutcome {
  if (s.create) {
    if (s.create.status === 409) return { kind: 'identifier-taken', message: identifierTakenText(s.create.body) };
    return { kind: 'create-refused', notice: refusalLine(s.identifier, s.create.status, s.create.body) };
  }
  if (s.questionid === null || s.questionid === '') {
    return { kind: 'created-not-added', notice: createdNotAddedText('Its place in the bank could not be read.'), search: s.identifier };
  }
  if (s.link) return { kind: 'created-not-added', notice: createdNotAddedText(refusalSentence(s.link.status, s.link.body)), search: s.identifier };
  return { kind: 'done', notice: CREATED_AND_ADDED };
}

/** The requests after the question exists: the same plan as picking it from the bank (the practice or quiz first when there is none). */
export function writePlan(kind: QuestionKind, target: QuestionGroup | null, groups: readonly QuestionGroup[], lessonName: string, created: { questionid: string; identifier: string }): AddPlan {
  return addPlan(kind, target, groups, lessonName, [{ questionid: created.questionid, questionidentifier: created.identifier }]);
}

/** The permission to write a question into the bank. */
export const WRITE_PERMISSION = 'create_question';
