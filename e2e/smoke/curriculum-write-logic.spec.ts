import { expect, test } from '@playwright/test';
import { ApiLessonContent } from '../../src/app/modules/curriculum/workspace/curriculum-lesson-logic';
import {
  CREATED_AND_ADDED,
  IDENTIFIER_TAKEN,
  NEW_QUESTION,
  WRITE_PERMISSION,
  WRITE_SUBMIT,
  createdNotAddedText,
  groupsOf,
  identifierTakenText,
  startTabOf,
  tabsOf,
  writeOutcome,
  writePlan,
} from '../../src/app/modules/curriculum/workspace/curriculum-question-logic';

/**
 * "Write a new one" as plain functions: which tabs the picker shows and opens on, what a refused or half-done create says, and the
 * requests that follow a created question (the practice or quiz first when the lesson has none, then the link at the end).
 * Names and words are invented, in Khmer.
 */
const content = (practices: unknown[], quizzes: unknown[] = []): ApiLessonContent => ({ lessonid: 's1', lessonname: 'មេរៀនទីមួយ', practices, quizzes }) as ApiLessonContent;
const practiceWith = (orders: number[]) =>
  groupsOf(
    content([{ lessonpracticeid: 'p1', lessonpracticename: 'អនុវត្តមួយ', lessonpracticestatus: true, lessonpracticeorder: 1, points: 0, questions: orders.map((o, i) => ({ id: `l${i}`, questionid: `q${i}`, status: true, order: o, questionidentifier: `សំណួរ-${i}`, questiontext: 'អត្ថបទ', templatetypeid: 1, questionstatus: true, isdeleted: false })) }]),
    'practice',
  );
const NEW = { questionid: 'qw1', identifier: 'សំណួរថ្មី-១' };

test.describe('the picker\'s tabs', () => {
  test('the bank needs the right to read it and the form the right to write; none, one or both', () => {
    expect(tabsOf(true, true)).toEqual(['bank', 'write']);
    expect(tabsOf(true, false)).toEqual(['bank']);
    expect(tabsOf(false, true)).toEqual(['write']);
    expect(tabsOf(false, false)).toEqual([]);
  });
  test('it opens on the tab asked for when it is there, else the first there is', () => {
    expect(startTabOf('write', ['bank', 'write'])).toBe('write');
    expect(startTabOf('bank', ['bank', 'write'])).toBe('bank');
    expect(startTabOf('write', ['bank'])).toBe('bank');
    expect(startTabOf('bank', ['write'])).toBe('write');
    expect(startTabOf('write', [])).toBe('bank');
  });
  test('the words and the permission', () => {
    expect(NEW_QUESTION).toBe('+ New question');
    expect(WRITE_SUBMIT).toBe('Create and add');
    expect(CREATED_AND_ADDED).toBe('Question created and added.');
    expect(WRITE_PERMISSION).toBe('create_question');
  });
});

test.describe('what writing a question says', () => {
  test('a taken identifier: central\'s words when it gave any, else ours; nothing escaped (it goes in a field)', () => {
    expect(identifierTakenText({ error: true, errormessage: 'សំណួរនេះមានរួចហើយ & <b>' })).toBe('សំណួរនេះមានរួចហើយ & <b>');
    expect(identifierTakenText({ error: true })).toBe(IDENTIFIER_TAKEN);
    expect(identifierTakenText(null)).toBe(IDENTIFIER_TAKEN);
    expect(identifierTakenText({ errormessage: '   ' })).toBe(IDENTIFIER_TAKEN);
  });
  test('409 stays in the form against the identifier', () => {
    expect(writeOutcome({ identifier: NEW.identifier, create: { status: 409, body: { errormessage: 'ស្ទួន' } }, questionid: null, link: null })).toEqual({ kind: 'identifier-taken', message: 'ស្ទួន' });
  });
  test('any other refusal of the create is one notice with the identifier; nothing is said to have been made', () => {
    const out = writeOutcome({ identifier: 'a<b', create: { status: 403, body: null }, questionid: null, link: null });
    expect(out).toEqual({ kind: 'create-refused', notice: "a&lt;b: You don't have permission to do that." });
    const lost = writeOutcome({ identifier: NEW.identifier, create: { status: 500, body: null }, questionid: null, link: null });
    expect(lost.kind).toBe('create-refused');
  });
  test('made and linked: the one success line', () => {
    expect(writeOutcome({ identifier: NEW.identifier, questionid: 'qw1', link: null })).toEqual({ kind: 'done', notice: 'Question created and added.' });
  });
  test('made but the link or the practice was refused: say both facts, and search the bank for the identifier', () => {
    const out = writeOutcome({ identifier: NEW.identifier, questionid: 'qw1', link: { status: 403, body: null } });
    expect(out).toEqual({ kind: 'created-not-added', notice: "The question was created in the bank but could not be added: You don't have permission to do that.", search: NEW.identifier });
    const said = writeOutcome({ identifier: NEW.identifier, questionid: 'qw1', link: { status: 400, body: { errormessage: 'មិនអាច។' } } });
    expect(said).toMatchObject({ kind: 'created-not-added', notice: 'The question was created in the bank but could not be added: មិនអាច។' });
  });
  test('made but central did not say which question it made: it is in the bank, so the bank is searched', () => {
    for (const questionid of [null, '']) {
      const out = writeOutcome({ identifier: NEW.identifier, questionid, link: null });
      expect(out).toMatchObject({ kind: 'created-not-added', search: NEW.identifier });
    }
  });
  test('a sentence that already ends in a stop (English or Khmer) gets no second one', () => {
    expect(createdNotAddedText('Try again.')).toBe('The question was created in the bank but could not be added: Try again.');
    expect(createdNotAddedText('សូមព្យាយាមម្តងទៀត។')).toBe('The question was created in the bank but could not be added: សូមព្យាយាមម្តងទៀត។');
    expect(createdNotAddedText('Try again')).toBe('The question was created in the bank but could not be added: Try again.');
  });
});

test.describe('the requests after the question exists', () => {
  test('into a practice the lesson has: one link, one place after the last (switched-off links count)', () => {
    const groups = practiceWith([1, 2, 5]);
    expect(writePlan('practice', groups[0], groups, 'មេរៀនទីមួយ', NEW)).toEqual({ create: null, links: [{ questionid: 'qw1', identifier: NEW.identifier, order: 6 }] });
  });
  test('into an empty practice: place 1', () => {
    const groups = practiceWith([]);
    expect(writePlan('practice', groups[0], groups, 'មេរៀនទីមួយ', NEW).links).toEqual([{ questionid: 'qw1', identifier: NEW.identifier, order: 1 }]);
  });
  test('into a lesson with no quiz: the quiz is made first, named after the lesson, order 1, 0 points; then the link at place 1', () => {
    expect(writePlan('quiz', null, [], 'មេរៀនទីមួយ', NEW)).toEqual({
      create: { name: 'មេរៀនទីមួយ', description: 'មេរៀនទីមួយ', order: 1, points: 0 },
      links: [{ questionid: 'qw1', identifier: NEW.identifier, order: 1 }],
    });
  });
  test('a question the group already holds is not linked twice', () => {
    const groups = practiceWith([1]);
    expect(writePlan('practice', groups[0], groups, 'មេរៀនទីមួយ', { questionid: 'q0', identifier: 'សំណួរ-0' }).links).toEqual([]);
  });
});
