import { formatPoints } from '../../../shared/curriculum/module-switch';
import { DESCRIPTION_MAX, DESCRIPTION_MIN, NAME_MAX, NAME_MIN, parsePoints, passMarkError, POINTS_MAX } from './curriculum-node-logic';
import { SPECIAL_CHARACTERS } from './curriculum-settings-logic';
import { ContentLearning, ContentPlan } from './curriculum-media-logic';
import { TierLabels, TreeNode, questionsText } from './curriculum-tree-logic';

/**
 * The lesson page of the Curricula workspace as plain functions (no Angular): where a lesson sits ("Lesson 2 of 5 in Module one"),
 * what its card edits and what a save sends, the checks made before it, the points split as central worked it out, the words of
 * the visibility switch and of the delete, and the read-only overview of the lesson's four sections. Tested in Node
 * (e2e/smoke/curriculum-lesson-logic.spec.ts); the components stay thin.
 */

// ---- What `GET lesson/content/:lessonid` answers (the parts the page reads) -------------------------------

/** One question link of a practice or a quiz, with what the question says about itself (nulls when it is another organisation's or gone). */
export interface ApiContentQuestion {
  id?: string;
  questionid?: string;
  status?: boolean | number | null;
  order?: number | null;
  questionidentifier?: string | null;
  questiontext?: string | null;
  templatetypeid?: number | null;
  questionstatus?: boolean | number | null;
  isdeleted?: boolean | number | null;
}
export interface ApiLessonContent {
  lessonid: string;
  levelid?: string;
  levelname?: string | null;
  lessonname: string;
  lessondescription?: string | null;
  lessonstatus?: boolean | number;
  total_points?: number | null;
  passing_points?: number | null;
  learning_points?: number | null;
  practices_points?: number | null;
  quizzes_points?: number | null;
  learnings?: ContentLearning[];
  practices?: Array<{ lessonpracticeid: string; lessonpracticename: string; lessonpracticestatus?: boolean | number; lessonpracticeorder?: number | null; points?: number | null; questions?: ApiContentQuestion[] }>;
  quizzes?: Array<{ lessonquizid: string; lessonquizname: string; lessonquizstatus?: boolean | number; lessonquizorder?: number | null; points?: number | null; questions?: ApiContentQuestion[] }>;
  plans?: ContentPlan[];
}

// ---- Where the lesson sits ----------------------------------------------------------------------------------

/** "Lesson 2 of 5 in Module one": the lesson's place among its module's lessons (the module's quiz row is not one). */
export function lessonPlace(root: TreeNode, lesson: TreeNode, labels: TierLabels): string {
  const parent = lesson.parentKey === null ? null : findParent(root, lesson.parentKey);
  const siblings = parent === null ? [lesson] : parent.children.filter((c) => c.tier === 'lesson');
  const at = Math.max(0, siblings.findIndex((s) => s.key === lesson.key)) + 1;
  const where = parent === null ? '' : ` in ${parent.name}`;
  return `${labels.lesson.one} ${at} of ${siblings.length}${where}`;
}

function findParent(root: TreeNode, key: string): TreeNode | null {
  if (root.key === key) return root;
  for (const child of root.children) {
    const hit = findParent(child, key);
    if (hit) return hit;
  }
  return null;
}

// ---- The card: fields, what a save sends, the checks --------------------------------------------------------

export const TOTAL_MIN = 1;

/** What the card edits, as typed: so "" and "12x" can be refused rather than read as a number. */
export interface LessonValues {
  name: string;
  description: string;
  total: string;
  pass: string;
}

const show = (n: number | null | undefined): string => (typeof n === 'number' && Number.isFinite(n) ? String(n) : '');

export const lessonValuesOf = (c: ApiLessonContent): LessonValues => ({
  name: c.lessonname ?? '',
  description: c.lessondescription ?? '',
  total: show(c.total_points),
  pass: show(c.passing_points ?? 0),
});

/** A whole number from 1 to 100000 as typed; null for anything else. */
export function parseTotal(text: string): number | null {
  const n = parsePoints(text);
  return n !== null && n >= TOTAL_MIN ? n : null;
}

/** The body of `PATCH lesson/:id`: `lessonname`, `lessondescription`, `total_points`, `passing_points`. */
export type LessonPatch = Record<string, string | number>;

/**
 * What a save sends: the fields that differ from what was loaded, and nothing else. A name or description is compared and sent
 * trimmed; points are compared as numbers. A points field that is not a number is not sent (the form refuses it first).
 */
export function changedLessonFields(original: LessonValues, now: LessonValues): LessonPatch {
  const out: LessonPatch = {};
  if (now.name.trim() !== original.name.trim()) out['lessonname'] = now.name.trim();
  if (now.description.trim() !== original.description.trim()) out['lessondescription'] = now.description.trim();
  const total = parseTotal(now.total);
  if (total !== null && total !== parseTotal(original.total)) out['total_points'] = total;
  const pass = parsePoints(now.pass);
  if (pass !== null && pass !== parsePoints(original.pass)) out['passing_points'] = pass;
  return out;
}

export type LessonField = 'name' | 'description' | 'total' | 'pass';
export type LessonErrors = Partial<Record<LessonField, string>>;

const differs = (a: string, b: string): boolean => a.trim() !== b.trim();

export const TOTAL_RANGE = `Enter a whole number from ${TOTAL_MIN} to ${formatPoints(POINTS_MAX)}.`;
export const PASS_RANGE = `Enter a whole number from 0 to ${formatPoints(POINTS_MAX)}.`;

/**
 * The checks made before anything is sent, with central's limits, and only for the fields the person changed: a name 3 to 50 long
 * with no special characters, a description empty or 3 to 500 long, a total from 1 to 100000, a pass mark from 0 to 100000 and not
 * above the total. A stored value that was never touched cannot block a save. Changing the total checks the pass mark against the
 * new total, since that is the field being changed.
 */
export function validateLesson(original: LessonValues, values: LessonValues, tierWord = 'lesson'): LessonErrors {
  const out: LessonErrors = {};
  if (differs(values.name, original.name)) {
    const name = values.name.trim();
    if (name === '') out.name = 'Enter a name.';
    else if (name.length < NAME_MIN || name.length > NAME_MAX) out.name = `A name needs ${NAME_MIN} to ${NAME_MAX} characters.`;
    else if (SPECIAL_CHARACTERS.test(name)) out.name = 'Special characters are not allowed.';
  }
  if (differs(values.description, original.description)) {
    const description = values.description.trim();
    if (description !== '' && (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX)) {
      out.description = `A description needs ${DESCRIPTION_MIN} to ${DESCRIPTION_MAX} characters, or leave it empty.`;
    }
  }
  const totalChanged = differs(values.total, original.total);
  const total = parseTotal(values.total);
  if (totalChanged && total === null) out.total = TOTAL_RANGE;
  const passChanged = differs(values.pass, original.pass);
  const pass = parsePoints(values.pass);
  if (passChanged && pass === null) out.pass = PASS_RANGE;
  else if ((passChanged || totalChanged) && pass !== null) {
    // the total the lesson would have: the typed one when it is a number, else the stored one
    const effective = totalChanged ? total : parseTotal(original.total);
    if (effective !== null) {
      const over = passMarkError(pass, effective, tierWord);
      if (over) out.pass = over;
    }
  }
  return out;
}

/** "0 (80% of the total)": what a pass mark of 0 means. Nothing for any other value. */
export function passMarkHint(pass: string): string {
  return parsePoints(pass) === 0 ? '0 (80% of the total)' : '';
}

// ---- The points split (read-only: shared out automatically) ---------------------------------------------------

export const SPLIT_NOTE = 'Shared out automatically. Changing the total shares it out again.';

export interface SplitPart {
  key: 'learning' | 'practice' | 'quiz';
  label: string;
  points: number | null;
}

/** Learning, Practice and Quiz points as the content read gives them; null when the read has none. */
export function splitOf(c: ApiLessonContent): SplitPart[] {
  const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return [
    { key: 'learning', label: 'Learning', points: n(c.learning_points) },
    { key: 'practice', label: 'Practice', points: n(c.practices_points) },
    { key: 'quiz', label: 'Quiz', points: n(c.quizzes_points) },
  ];
}

export const splitText = (part: SplitPart): string => (part.points === null ? '—' : formatPoints(part.points));

/** The bar's segments as shares of the total (whole percent, none above 100); a total of 0 or less draws nothing. */
export function splitShares(parts: SplitPart[], total: number | null): number[] {
  if (total === null || !(total > 0)) return parts.map(() => 0);
  return parts.map((p) => Math.max(0, Math.min(100, ((p.points ?? 0) / total) * 100)));
}

// ---- The visibility switch ------------------------------------------------------------------------------------

/** The question the switch's confirmation asks. Central's own refusals (a grade left with no points, a pass mark out of reach) are shown once when they come. */
export function lessonConfirmText(name: string, direction: 'on' | 'off', tierWord: string): string {
  const word = tierWord.toLowerCase();
  return direction === 'off'
    ? `Switch off ${name}? After you publish, learners won't see this ${word}.`
    : `Switch on ${name}? After you publish, learners will see this ${word}.`;
}

export const lessonSuccessText = (name: string, direction: 'on' | 'off', reminder: string): string => `${name} is switched ${direction}. ${reminder}`;

// ---- Delete -----------------------------------------------------------------------------------------------------

/** What the delete confirmation says is lost, in the organisation's word for a lesson. */
export const lessonDeleteConsequence = (): string =>
  'Its learning, practice, quiz and teacher plan go with it. Learners stop seeing it after the next publish.';

// ---- The four sections (their headers and counts) ---------------------------------------------------------------------------------

export type SectionKey = 'learning' | 'practice' | 'quiz' | 'plan';

export interface SectionRow {
  id: string;
  name: string;
  /** Practice and quiz rows: "3 questions" (deleted questions are not counted). */
  meta: string;
  off: boolean;
}

export interface Section {
  key: SectionKey;
  title: string;
  subline: string;
  /** "2 items" or "3 questions", as the design's section header counts. */
  count: string;
  rows: SectionRow[];
}

const isOff = (status: unknown): boolean => status === false || status === 0 || status === '0';
const liveQuestions = (qs: ApiContentQuestion[] | undefined): number => (qs ?? []).filter((q) => !(q.isdeleted === true || q.isdeleted === 1)).length;
const itemsText = (n: number): string => `${n} ${n === 1 ? 'item' : 'items'}`;

export const SECTION_SUBLINES: Readonly<Record<SectionKey, string>> = {
  learning: 'Media learners watch or read',
  practice: 'Ungraded · unlimited retries',
  quiz: 'Graded · counts toward the pass mark',
  plan: 'For the facilitator, not shown to learners',
};

/**
 * The lesson's four sections in the design's order, each with its rows. Every practice and every quiz is listed, however many
 * there are. A row's questions count leaves out the deleted ones; the section header counts items (learning, teacher plan) or
 * questions (practice, quiz).
 */
export function sectionsOf(c: ApiLessonContent): Section[] {
  const id = c.lessonid;
  const practices = (c.practices ?? []).map((p): SectionRow => ({ id: p.lessonpracticeid, name: p.lessonpracticename, meta: questionsText(liveQuestions(p.questions)), off: isOff(p.lessonpracticestatus) }));
  const quizzes = (c.quizzes ?? []).map((q): SectionRow => ({ id: q.lessonquizid, name: q.lessonquizname, meta: questionsText(liveQuestions(q.questions)), off: isOff(q.lessonquizstatus) }));
  const learnings = (c.learnings ?? []).map((l): SectionRow => ({ id: l.lessonlearningid, name: l.lessonlearningname, meta: '', off: isOff(l.lessonlearningstatus) }));
  const plans = (c.plans ?? []).map((p): SectionRow => ({ id: p.lessonplanid, name: p.lessonplanname, meta: '', off: isOff(p.lessonplanstatus) }));
  const sumQuestions = (qs: Array<{ questions?: ApiContentQuestion[] }> | undefined) => (qs ?? []).reduce((n, x) => n + liveQuestions(x.questions), 0);
  return [
    { key: 'learning', title: 'Learning', subline: SECTION_SUBLINES.learning, count: itemsText(learnings.length), rows: learnings },
    { key: 'practice', title: 'Practice', subline: SECTION_SUBLINES.practice, count: questionsText(sumQuestions(c.practices)), rows: practices },
    { key: 'quiz', title: 'Quiz', subline: SECTION_SUBLINES.quiz, count: questionsText(sumQuestions(c.quizzes)), rows: quizzes },
    { key: 'plan', title: 'Teacher plan', subline: SECTION_SUBLINES.plan, count: itemsText(plans.length), rows: plans },
  ];
}

/**
 * A lesson with nothing a learner would open: no learning row that is on, and no practice or quiz that is on with a question in
 * it. (A teacher plan is for teachers, so it does not count.) Switched on, such a lesson reaches learners as an empty page.
 */
export function lessonIsEmpty(c: ApiLessonContent): boolean {
  const learnings = (c.learnings ?? []).some((l) => !isOff(l.lessonlearningstatus));
  const practices = (c.practices ?? []).some((p) => !isOff(p.lessonpracticestatus) && liveQuestions(p.questions) > 0);
  const quizzes = (c.quizzes ?? []).some((q) => !isOff(q.lessonquizstatus) && liveQuestions(q.questions) > 0);
  return !learnings && !practices && !quizzes;
}
