import { NODE_PARAM } from './workspace/curriculum-node-logic';

/**
 * Where the old Grade and Level addresses go, as plain functions (no Angular). The old screens were retired when the Curricula
 * workspace took over their editing: a list or create address goes to the curriculum list, and an edit address goes to the
 * workspace with that grade or module selected. Tested in Node (e2e/smoke/curriculum-legacy-redirect-logic.spec.ts).
 */
/** `modulequiz` is a module's own quiz (`/level/quiz/:levelid`); `quiz` is a lesson's quiz row. */
export type LegacyKind = 'grade' | 'level' | 'lesson' | 'practice' | 'quiz' | 'modulequiz';

/** The curriculum list: where the old lists and create forms go, and where a lookup that fails ends. */
export const LIST_URL = '/curriculum/index';
export const LIST_COMMANDS: readonly string[] = ['/curriculum', 'index'];

/** The route parameter that carries the id in the old edit address. */
export const legacyParam = (kind: LegacyKind): string =>
  kind === 'grade' ? 'gradeid' : kind === 'level' || kind === 'modulequiz' ? 'levelid' : kind === 'practice' ? 'lessonpracticeid' : kind === 'quiz' ? 'lessonquizid' : 'lessonid';

/** The address of the workspace with the grade or module selected: `/curriculum/workspace/<curriculum>?node=grade:<id>`. */
export function workspaceTarget(curriculumId: string, kind: LegacyKind, id: string): { commands: string[]; queryParams: Record<string, string> } {
  return { commands: ['/curriculum', 'workspace', curriculumId], queryParams: { [NODE_PARAM]: kind === 'modulequiz' ? `quiz:${id}` : `${kind}:${id}` } };
}

/** The id a read answer holds under `data.<field>`, or null. */
function idIn(answer: unknown, field: string): string | null {
  const hit = (answer as { data?: Record<string, unknown> } | null | undefined)?.data?.[field];
  return typeof hit === 'string' && hit !== '' ? hit : null;
}
export const curriculumIdOfGrade = (answer: unknown): string | null => idIn(answer, 'curriculumid');
export const levelIdOfLesson = (answer: unknown): string | null => idIn(answer, 'levelid');
export const gradeIdOfLevel = (answer: unknown): string | null => idIn(answer, 'gradeid');

/**
 * The lesson of a practice or a quiz, read from the list of its question links (every link says its lesson). A practice or quiz
 * with no question has no link to read it from: none.
 */
export function lessonIdOfLinks(answer: unknown): string | null {
  const rows = (answer as { data?: unknown } | null | undefined)?.data;
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    const id = (row as { lessonid?: unknown } | null)?.lessonid;
    if (typeof id === 'string' && id !== '') return id;
  }
  return null;
}

/** The status a lookup that found nothing to read the lesson from carries (a practice or quiz with no question). */
export const NO_LESSON_STATUS = 204;

/** The one notice of a lookup that failed: a missing grade or module is "not found" (400 or 404), a refused one says so (403); anything else could not be tried. */
export function lookupFailedText(kind: LegacyKind, status: number | undefined): string {
  const word = kind === 'grade' ? 'grade' : kind === 'level' || kind === 'modulequiz' ? 'module' : kind === 'practice' ? 'practice' : kind === 'quiz' ? 'quiz' : 'lesson';
  if (status === NO_LESSON_STATUS) return `That ${word} has no questions yet, so its lesson could not be found. Open the lesson from its curriculum.`;
  if (status === 403) return `You don't have access to that ${word}.`;
  return status === 400 || status === 404 ? `That ${word} could not be found.` : `That ${word} could not be opened. Check the connection and try again.`;
}
