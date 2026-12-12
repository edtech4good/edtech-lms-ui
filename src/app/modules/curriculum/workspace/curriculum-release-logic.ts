import { TRANSLATABLE_FIELDS, textsOf } from '../../../shared/translations/translations.model';

/**
 * The words of safe live editing in the Curricula workspace, as plain functions (no Angular): the note after a save of text that
 * has a translation, and the warnings before a points change and for an empty lesson that is on. Tested in Node
 * (e2e/smoke/curriculum-release-logic.spec.ts); the components stay thin.
 */

// ---- A save of text that has a translation -------------------------------------------------------------

/** The name of a language in English ("km" is "Khmer"); the code itself when the browser does not know it. */
export function languageName(code: string): string {
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
    return name && name.toLowerCase() !== code.toLowerCase() ? name : code;
  } catch {
    return code;
  }
}

const joinNames = (names: string[]): string => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** The translatable fields of a table that a save body carries (the name and description of a row; the texts of a question). */
export const textFieldsIn = (table: string, body: Record<string, unknown>): string[] => Object.keys(body).filter((k) => (TRANSLATABLE_FIELDS[table] ?? []).includes(k));

/** The part of a translations answer this reads. */
export interface TranslationsRead {
  contentlanguage?: string | null;
  translations?: ReadonlyArray<{ field: string; language: string }> | null;
}

/**
 * "Update the Khmer too. Until you do, learners see the new text in English." when the save changed a text that has a translation
 * in some language; null otherwise (nothing changed, or no translation of what changed). The languages are named, not coded, and
 * the base language is the organisation's own.
 */
export function translationNote(changed: readonly string[], read: TranslationsRead | null | undefined): string | null {
  if (changed.length === 0 || !read || !Array.isArray(read.translations)) return null;
  const languages: string[] = [];
  for (const t of read.translations) {
    if (changed.includes(t.field) && !languages.includes(t.language)) languages.push(t.language);
  }
  if (languages.length === 0) return null;
  const base = read.contentlanguage ? languageName(read.contentlanguage) : 'English';
  return `Update the ${joinNames(languages.map(languageName))} too. Until you do, learners see the new text in ${base}.`;
}

/** The success notice with the note after it, when there is one. */
export const withNote = (text: string, note: string | null): string => (note ? `${text}. ${note}` : text);

/** The translatable fields of a question with a text that differs between what was loaded and what is saved (an option or a heading counts under its field). */
export function changedQuestionTexts(before: object | null | undefined, after: object | null | undefined): string[] {
  const read = (row: object | null | undefined) => new Map(textsOf('questions', row as Record<string, unknown> | null | undefined).map((i) => [i.key, i] as const));
  const was = read(before);
  const now = read(after);
  const out = new Set<string>();
  for (const key of new Set([...was.keys(), ...now.keys()])) {
    if ((was.get(key)?.base ?? '') !== (now.get(key)?.base ?? '')) out.add((now.get(key) ?? was.get(key))!.field);
  }
  return [...out];
}

// ---- A change of points ----------------------------------------------------------------------------------

/** What a lesson's total or pass mark change asks before it is saved. */
export const LESSON_POINTS_WARNING = "After you publish, learners' percentages are worked out of the new total. Learners who already finished may show as unfinished.";

/** The same for a module's quiz points or pass mark, in the module's own word. */
export const modulePointsWarning = (moduleWord: string): string =>
  `After you publish, learners' percentages are worked out of the new points. Learners who already finished this ${moduleWord.toLowerCase()} may show as unfinished.`;

/** A lesson's save changes what percentages are worked out of when it sends a new total or pass mark. */
export const lessonPointsChanged = (body: Record<string, unknown>): boolean => 'total_points' in body || 'passing_points' in body;

/** A module's save does when it sends new quiz points or a new pass mark (a grade's points are not asked about). */
export const modulePointsChanged = (body: Record<string, unknown>): boolean => 'quiz_points' in body || 'passing_points' in body;

// ---- An empty lesson that is switched on -----------------------------------------------------------------

export const EMPTY_LESSON_ON = 'Learners will see an empty lesson after the next publish. Switch it off until it is ready.';

// ---- Deleting a curriculum -------------------------------------------------------------------------------

export const DELETE_CURRICULUM_NOW = "Learners lose it now, without a publish. This can't be undone.";
