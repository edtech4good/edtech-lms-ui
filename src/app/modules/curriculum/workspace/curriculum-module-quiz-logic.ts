import { ApiContentQuestion } from './curriculum-lesson-logic';
import { QuestionGroup, QuestionRow, rowsOf } from './curriculum-question-logic';

/**
 * The module quiz page of the Curricula workspace as plain functions (no Angular): what `GET level/quiz/content/:levelid`
 * answers, the one group of question rows it makes, the "From lesson" chip of each row and its options, the notes of the card and
 * the permissions of each action. Tested in Node (e2e/smoke/curriculum-module-quiz-logic.spec.ts); the components stay thin.
 */

export interface ApiModuleQuizQuestion extends ApiContentQuestion {
  lesson?: { lessonid: string; lessonname: string } | null;
}
export interface ApiModuleQuizLesson {
  lessonid: string;
  lessonname: string;
  lessonorder?: number;
  lessonstatus?: boolean | number;
}
export interface ApiModuleQuizContent {
  levelid: string;
  levelname: string;
  levelstatus?: boolean | number;
  quiz_points?: number | null;
  passing_points?: number | null;
  points?: number | null;
  gradeid?: string;
  gradename?: string | null;
  curriculumid?: string | null;
  curriculumname?: string | null;
  questions?: ApiModuleQuizQuestion[];
  lessons?: ApiModuleQuizLesson[];
}

/** The permission of each action on the page (central's own keys). */
export const MODULE_QUIZ_PERMISSION = {
  add: 'create_level_quiz_question',
  toggle: 'deactivate_level_quiz_question',
  remove: 'delete_level_quiz_question',
  reorder: 'reorder_level_quiz_question',
  /** Tying a question to a lesson is central's reorder permission too. */
  setLesson: 'reorder_level_quiz_question',
} as const;

// ---- Words -------------------------------------------------------------------------------------------------------

export const quizEyebrow = (moduleName: string): string => `QUIZ FOR ${moduleName}`.toLocaleUpperCase();
export const quizTitle = (moduleName: string): string => `${moduleName} quiz`;
export const VISIBILITY_NOTE = 'Learners see this quiz when the module is switched on and at least one question is switched on.';
export const NONE_ON_NOTE = "No question is switched on, so learners don't see this quiz yet.";
export const SCORE_NOTE = 'Learners see their score at the end, not after each question, because this quiz counts toward a certificate.';
export const LESSON_TIE_NOTE = "The lesson tie lets a learner's results point them back to the lesson to review. It doesn't change who sees the question.";
export const NO_QUESTIONS = 'No questions yet.';
export const QUESTIONS_HEADING = 'Questions';

/** "Pass mark 80%. Marked by the server. Counts toward the <curriculum> certificate." and the quiz points when central sent them. */
export function ruleText(curriculumName: string | null | undefined): string {
  const name = typeof curriculumName === 'string' && curriculumName.trim() !== '' ? curriculumName.trim() : 'curriculum';
  return `Pass mark 80%. Marked by the server. Counts toward the ${name} certificate.`;
}
export const pointsNote = (points: number | null | undefined): string => (typeof points === 'number' && Number.isFinite(points) ? `· ${points} ${points === 1 ? 'point' : 'points'}` : '');

/** True while no link is switched on (an empty quiz counts): learners do not see the quiz. */
export const noneSwitchedOn = (rows: readonly QuestionRow[]): boolean => !rows.some((r) => !r.off);

// ---- The rows and their lesson chip -------------------------------------------------------------------------------

/** The module's quiz as the one group the question section draws: its id is the module's. */
export function moduleGroup(c: ApiModuleQuizContent): QuestionGroup {
  const rows = rowsOf(c.questions).map((row, i) => ({ ...row, lesson: lessonOf(c.questions?.[i]) }));
  return { id: c.levelid, name: c.levelname, off: false, points: '', order: 1, rows, empty: noneSwitchedOn(rows) };
}

function lessonOf(q: ApiModuleQuizQuestion | undefined): { id: string; name: string } | null {
  const l = q?.lesson;
  return l && typeof l.lessonid === 'string' && l.lessonid !== '' ? { id: l.lessonid, name: l.lessonname } : null;
}

export const NOT_SET = 'Not set';
/** The tie names a lesson that is not among the module's (another module's, or a deleted one). */
export const NOT_IN_MODULE = "not in this module's lessons";

export interface ChipOption {
  /** '' is "Not set". */
  value: string;
  label: string;
}
export interface Chip {
  /** The chip's words: "From lesson: <name>" or "From lesson: not set". */
  text: string;
  /** Not set, or tied to a lesson of another module: drawn in the warning style. */
  warn: boolean;
  /** The lesson id the select shows ('' for not set). */
  value: string;
  options: ChipOption[];
  /** The warning words, when the tie names a lesson that is not among the module's: the chip says them too. */
  note: string;
  label: string;
}

/**
 * The chip of a row: a select of the module's lessons with "Not set" first. A tie to a lesson that is not among them (another
 * module's) is shown as the current value with a warning, so the author can choose a lesson here or Not set.
 */
export function chipOf(row: Pick<QuestionRow, 'identifier' | 'name'> & { lesson?: { id: string; name: string } | null }, lessons: readonly ApiModuleQuizLesson[]): Chip {
  const options: ChipOption[] = [{ value: '', label: NOT_SET }, ...lessons.map((l) => ({ value: l.lessonid, label: l.lessonname }))];
  const tied = row.lesson ?? null;
  const among = tied !== null && lessons.some((l) => l.lessonid === tied.id);
  if (tied !== null && !among) options.push({ value: tied.id, label: `${tied.name} · ${NOT_IN_MODULE}` });
  const label = `From lesson for ${row.identifier || row.name}`;
  if (tied === null) return { text: 'From lesson: not set', warn: true, value: '', options, note: '', label };
  return { text: `From lesson: ${tied.name}${among ? '' : ` · ${NOT_IN_MODULE}`}`, warn: !among, value: tied.id, options, note: among ? '' : NOT_IN_MODULE, label };
}

/** The body's lesson of a pick: '' clears the tie. */
export const lessonValueOf = (picked: string): string | null => (picked === '' ? null : picked);

/** The tree node key and the address of the page. */
export const quizNodeKey = (levelid: string): string => `quiz:${levelid}`;
