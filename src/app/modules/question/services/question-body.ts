import { Question } from 'src/app/models/question.model';

/**
 * The fields central's question update writes (it reads these from the body and writes them to the stored question): the
 * identifier, text, type, correct value, heading, options, distractors, file and feedback. The question's id is the path's, its
 * organisation never changes (central refuses it in a body), and its tags, status, deleted flag and stamps are not changed by an
 * edit, so none of them is sent. The body is built from this list, never from the whole row the read answered.
 */
export const QUESTION_UPDATE_KEYS = [
  'questionidentifier',
  'questiontext',
  'templatetypeid',
  'questioncorrectvalue',
  'questionheading',
  'questionoptions',
  'questiondistractors',
  'questionfile',
  'questionfeedback',
] as const;

export function questionUpdateBody(question: Partial<Question>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of QUESTION_UPDATE_KEYS) {
    const value = (question as Record<string, unknown>)[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}
