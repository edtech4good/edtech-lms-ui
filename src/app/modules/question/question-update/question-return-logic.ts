/**
 * Where saving a question goes back to, as a plain function (no Angular). The question screen is opened from somewhere with one
 * matrix parameter that says where from: `lesson` (a lesson's page in the Curricula workspace), `link` (a quiz's question
 * links), `practice` (a practice's), or `level` (a module's quiz); with none of them, or more than one, it is the question
 * list. The old lesson addresses redirect to the lesson's page. Tested in Node (e2e/smoke/question-return-logic.spec.ts).
 */
export interface ReturnParams {
  lesson?: string | null;
  link?: string | null;
  practice?: string | null;
  level?: string | null;
}

export function returnTarget(params: ReturnParams): string[] {
  const given = (['lesson', 'link', 'practice', 'level'] as const).filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '');
  if (given.length !== 1) return ['question', 'index'];
  switch (given[0]) {
    case 'lesson':
      return ['/lesson', 'update', params.lesson as string];
    case 'link':
      return ['/lesson', 'quiz', 'question', params.link as string];
    case 'practice':
      return ['/lesson', 'practice', 'question', params.practice as string];
    default:
      return ['/level', 'quiz', params.level as string];
  }
}

/** Shown on the question form when it was opened from a lesson's page: a question is shared, so a change is not the lesson's alone. */
export const LESSON_NOTE = 'Changes apply everywhere this question is used.';
export const BACK_TO_LESSON = 'Back to the lesson';
