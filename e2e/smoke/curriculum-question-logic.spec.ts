import { expect, test } from '@playwright/test';
import { ApiLessonContent } from '../../src/app/modules/curriculum/workspace/curriculum-lesson-logic';
import {
  BankQuestion,
  addButtonText,
  addPlan,
  addedText,
  bankFilter,
  emptyText,
  groupSwitchLabel,
  hasNextPage,
  isNarrowed,
  pageLabel,
  TAG_FILTER_ENABLED,
  groupsOf,
  inOrder,
  isEmptyGroup,
  linkStateOf,
  linkedIds,
  newGroupName,
  offered,
  pageCount,
  pickerSubtitle,
  pickerTitle,
  refusalLine,
  removeAsk,
  reorderIds,
  rowsOf,
  severalNote,
  switchEnabled,
  switchReason,
  toggled,
} from '../../src/app/modules/curriculum/workspace/curriculum-question-logic';

/** The Practice and Quiz sections' rules (curriculum-question-logic.ts), in Node. Names are invented and in Khmer. */
const link = (id: string, questionid: string, extra: Record<string, unknown> = {}) => ({
  id,
  questionid,
  status: true,
  order: 1,
  questionidentifier: `សំណួរ-${questionid}`,
  questiontext: `តើ ${questionid} ជាអ្វី?`,
  templatetypeid: 1,
  questionstatus: true,
  isdeleted: false,
  ...extra,
});
const FOREIGN = { questionidentifier: null, questiontext: null, templatetypeid: null, questionstatus: null, isdeleted: null };

const content = (practices: unknown[], quizzes: unknown[] = []): ApiLessonContent => ({ lessonid: 's1', lessonname: 'មេរៀនទីមួយ', practices, quizzes }) as ApiLessonContent;

test.describe('what a link says about its question', () => {
  test('fine, deleted in the bank, off in the bank, and another organisation\'s', () => {
    expect(linkStateOf(link('a', 'q1'))).toBe('ok');
    expect(linkStateOf(link('a', 'q1', { isdeleted: true }))).toBe('removed');
    expect(linkStateOf(link('a', 'q1', { questionstatus: false }))).toBe('off');
    expect(linkStateOf(link('a', 'q1', FOREIGN))).toBe('foreign');
    // deleted wins over off
    expect(linkStateOf(link('a', 'q1', { isdeleted: true, questionstatus: false }))).toBe('removed');
  });
  test('a removed or off question cannot be switched on; one that is on can be switched off; a foreign one never', () => {
    expect(switchEnabled('ok', true)).toBe(true);
    expect(switchEnabled('removed', true)).toBe(false);
    expect(switchEnabled('off', true)).toBe(false);
    expect(switchEnabled('removed', false)).toBe(true);
    expect(switchEnabled('foreign', false)).toBe(false);
    expect(switchEnabled('foreign', true)).toBe(false);
    expect(switchReason('removed', true)).toBe("This question was removed from the bank, so it can't be switched on.");
    expect(switchReason('off', true)).toBe('This question is off in the bank. Switch it on there first.');
    expect(switchReason('foreign', false)).toBe('This question is not available, so it can only be removed.');
    expect(switchReason('ok', true)).toBe('');
  });
});

test.describe('rows and groups', () => {
  test('a row: the words, "type · identifier", the tile, the note, and whether it can be edited', () => {
    const rows = rowsOf([link('a', 'q1'), link('b', 'q2', { isdeleted: true, status: false }), link('c', 'q3', { questionstatus: false, templatetypeid: 8 }), link('d', 'q4', FOREIGN)]);
    expect(rows.map((r) => [r.name, r.meta, r.tile, r.note, r.off, r.editable, r.switchEnabled])).toEqual([
      ['តើ q1 ជាអ្វី?', 'MCQ (Single response) Text and Audio · សំណួរ-q1', 'MCQ', '', false, true, true],
      ['តើ q2 ជាអ្វី?', 'MCQ (Single response) Text and Audio · សំណួរ-q2', 'MCQ', 'Removed from the bank', true, false, false],
      ['តើ q3 ជាអ្វី?', 'Fill in the blanks · សំណួរ-q3', 'FIB', 'Off in the bank', false, true, true],
      ['Question not available', '', '?', '', false, false, false],
    ]);
  });
  test('a question with no words shows its identifier', () => {
    expect(rowsOf([link('a', 'q1', { questiontext: '  ' })])[0].name).toBe('សំណួរ-q1');
  });
  test('groups: name, state, points while on, question rows; every practice is listed', () => {
    const groups = groupsOf(content([
      { lessonpracticeid: 'p1', lessonpracticename: 'អនុវត្តមួយ', lessonpracticestatus: true, lessonpracticeorder: 1, points: 20, questions: [link('a', 'q1')] },
      { lessonpracticeid: 'p2', lessonpracticename: 'អនុវត្តពីរ', lessonpracticestatus: false, lessonpracticeorder: 2, points: 0, questions: [] },
    ]), 'practice');
    expect(groups.map((g) => [g.id, g.name, g.off, g.points, g.rows.length, g.empty])).toEqual([['p1', 'អនុវត្តមួយ', false, '20 points', 1, false], ['p2', 'អនុវត្តពីរ', true, '', 0, false]]);
  });
  test('a quiz is read from the quizzes', () => {
    const groups = groupsOf(content([], [{ lessonquizid: 'z1', lessonquizname: 'ប្រលង', lessonquizstatus: true, points: 1, questions: [] }]), 'quiz');
    expect(groups.map((g) => [g.id, g.points, g.empty])).toEqual([['z1', '1 point', true]]);
  });
  test('an empty warning: on, with no link that is on and fine', () => {
    expect(isEmptyGroup(false, [])).toBe(true);
    expect(isEmptyGroup(false, rowsOf([link('a', 'q1', { status: false })]))).toBe(true);
    expect(isEmptyGroup(false, rowsOf([link('a', 'q1', { questionstatus: false })]))).toBe(true);
    expect(isEmptyGroup(false, rowsOf([link('a', 'q1', { isdeleted: true })]))).toBe(true);
    expect(isEmptyGroup(false, rowsOf([link('a', 'q1', { status: false }), link('b', 'q2')]))).toBe(false);
    expect(isEmptyGroup(true, [])).toBe(false);
  });
  test('the note for several practices, and none for one', () => {
    expect(severalNote('practice', 3)).toBe('This lesson has 3 practices. New lessons get one.');
    expect(severalNote('quiz', 2)).toBe('This lesson has 2 quizzes. New lessons get one.');
    expect(severalNote('quiz', 1)).toBe('');
  });
  test('the reorder list is every link in the shown order, switched-off ones included; a pending order moves rows and keeps unknown ones last', () => {
    const rows = rowsOf([link('a', 'q1'), link('b', 'q2', { status: false }), link('c', 'q3')]);
    expect(reorderIds(rows)).toEqual(['a', 'b', 'c']);
    expect(inOrder(rows, ['c', 'a']).map((r) => r.id)).toEqual(['c', 'a', 'b']);
    expect(inOrder(rows, null).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });
});

test.describe('the picker', () => {
  const bank = (id: string, extra: Partial<BankQuestion> = {}): BankQuestion => ({ questionid: id, questionidentifier: `ស-${id}`, questiontext: `សំណួរ ${id}`, templatetypeid: 1, questiontags: ['ក'], questionstatus: true, isdeleted: false, ...extra });
  test('the disable set is every question the group holds, a foreign one too', () => {
    const rows = rowsOf([link('a', 'q1'), link('b', 'q2', FOREIGN), link('c', 'q3', { isdeleted: true })]);
    expect([...linkedIds(rows)].sort()).toEqual(['q1', 'q2', 'q3']);
  });
  test('the filter asks for questions that are on, by identifier, type and tag', () => {
    expect(bankFilter('', '', '')).toEqual([{ key: 'questionstatus', value: 'true' }]);
    expect(bankFilter(' ស-1 ', '8', 'ក')).toEqual([{ key: 'questionstatus', value: 'true' }, { key: 'questionidentifier', value: 'ស-1' }, { key: 'templatetypeid', value: '8' }, { key: 'questiontags', value: 'ក' }]);
  });
  test('deleted and switched-off questions are not offered; the type and the tag match exactly', () => {
    const rows = [bank('1'), bank('2', { isdeleted: true }), bank('3', { questionstatus: false }), bank('4', { templatetypeid: 10 }), bank('5', { questiontags: ['កក'] }), bank('6', { questiontags: '["ក","ខ"]' })];
    expect(offered(rows, '', '').map((q) => q.questionid)).toEqual(['1', '4', '5', '6']);
    expect(offered(rows, '1', '').map((q) => q.questionid)).toEqual(['1', '5', '6']);
    expect(offered(rows, '', 'ក').map((q) => q.questionid)).toEqual(['1', '4', '6']);
  });
  test('words: title, subtitle, the add button, the notice, selection, pages', () => {
    expect(pickerTitle('practice')).toBe('Add questions to Practice');
    expect(pickerTitle('quiz')).toBe('Add questions to Quiz');
    expect(pickerSubtitle('មេរៀនទីមួយ', 'practice')).toBe('មេរៀនទីមួយ · ungraded');
    expect(pickerSubtitle('មេរៀនទីមួយ', 'quiz')).toBe('មេរៀនទីមួយ · graded');
    expect([0, 1, 2].map(addButtonText)).toEqual(['Add questions', 'Add 1 question', 'Add 2 questions']);
    expect([1, 3].map(addedText)).toEqual(['Added 1 question.', 'Added 3 questions.']);
    expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
    expect([0, 1, 10, 11].map((n) => pageCount(n))).toEqual([1, 1, 1, 2]);
    expect(removeAsk('practice')).toBe('Remove this question from the practice?');
  });
});

test.describe('adding', () => {
  const pick = (...ids: string[]): BankQuestion[] => ids.map((id) => ({ questionid: id, questionidentifier: `ស-${id}` }));
  const group = (rows: unknown[], over: Record<string, unknown> = {}) => groupsOf(content([{ lessonpracticeid: 'p1', lessonpracticename: 'អនុវត្តមួយ', lessonpracticestatus: true, lessonpracticeorder: 1, points: 0, questions: rows, ...over }]), 'practice');
  test('into a group: one place after the last, in the order picked, leaving out what it holds and repeats', () => {
    const groups = group([link('a', 'q1', { order: 1 }), link('b', 'q2', { order: 4, status: false })]);
    const plan = addPlan('practice', groups[0], groups, 'មេរៀនទីមួយ', pick('q9', 'q1', 'q8', 'q9'));
    expect(plan.create).toBeNull();
    expect(plan.links).toEqual([{ questionid: 'q9', identifier: 'ស-q9', order: 5 }, { questionid: 'q8', identifier: 'ស-q8', order: 6 }]);
  });
  test('into none: the group is made first, named after the lesson with its description, order 1 and 0 points; the links start at 1', () => {
    const plan = addPlan('quiz', null, [], 'មេរៀនទីមួយ', pick('q1', 'q2'));
    expect(plan.create).toEqual({ name: 'មេរៀនទីមួយ', description: 'មេរៀនទីមួយ', order: 1, points: 0 });
    expect(plan.links.map((l) => [l.questionid, l.order])).toEqual([['q1', 1], ['q2', 2]]);
  });
  test('the name is cut to 100, takes " (2)" when taken, and falls back to the word for a lesson name that is too short', () => {
    const long = 'ក'.repeat(120);
    expect(newGroupName(long, 'practice', []).length).toBe(100);
    expect(newGroupName('មេរៀន', 'practice', ['មេរៀន'])).toBe('មេរៀន (2)');
    expect(newGroupName('មេរៀន', 'practice', ['មេរៀន', 'មេរៀន (2)'])).toBe('មេរៀន (3)');
    expect(newGroupName(long, 'quiz', [long.slice(0, 100)])).toMatch(/ \(2\)$/);
    expect(newGroupName(long, 'quiz', [long.slice(0, 100)]).length).toBe(100);
    expect(newGroupName('ab', 'quiz', [])).toBe('Quiz');
  });
  test('a refusal line names the question and escapes the words', () => {
    expect(refusalLine('ស-q1<b>', 400, { code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ message: 'That question is already there.' }] })).toBe('ស-q1&lt;b&gt;: That question is already there.');
    expect(refusalLine('ស-q1', 403, null)).toBe("ស-q1: You don't have permission to do that.");
    expect(refusalLine('ស-q1', 0, null)).toBe('ស-q1: Something went wrong. Check the connection and try again.');
  });
});

test.describe('paging with a type or a tag on', () => {
  test('only a type or a tag narrows', () => {
    expect([isNarrowed('', ''), isNarrowed('8', ''), isNarrowed('', 'ក'), isNarrowed('8', 'ក')]).toEqual([false, true, true, true]);
  });
  test('the label claims a total only when nothing narrows', () => {
    expect(pageLabel(2, 5, false)).toBe('Page 2 of 5');
    expect(pageLabel(2, 5, true)).toBe('Page 2');
  });
  test('Next follows the total when nothing narrows, and a full page from central when something does', () => {
    expect(hasNextPage(1, 3, false, 0)).toBe(true);
    expect(hasNextPage(3, 3, false, 10)).toBe(false);
    expect(hasNextPage(1, 1, true, 10)).toBe(true);
    expect(hasNextPage(1, 3, true, 9)).toBe(false);
    expect(hasNextPage(2, 2, true, 0)).toBe(false);
  });
  test('an empty list names the type or the tag when central sent rows that did not match exactly, else the plain words', () => {
    expect(emptyText('', '', 10)).toBe('No question in the bank matches.');
    expect(emptyText('8', '', 0)).toBe('No question in the bank matches.');
    expect(emptyText('8', '', 10)).toBe('No Fill in the blanks question on this page.');
    expect(emptyText('', 'ក្រុមក', 4)).toBe('No question with the tag "ក្រុមក" on this page.');
  });
  test('the filter names the owner organisation when there is one', () => {
    expect(bankFilter('', '', '', 'o-1')).toEqual([{ key: 'questionstatus', value: 'true' }, { key: 'organisationid', value: 'o-1' }]);
    expect(bankFilter('', '', '', null)).toEqual([{ key: 'questionstatus', value: 'true' }]);
  });
  test('a group switch is named with its kind first', () => {
    expect(groupSwitchLabel('practice', 'មេរៀន')).toBe('Practice: មេរៀន');
    expect(groupSwitchLabel('quiz', 'មេរៀន')).toBe('Quiz: មេរៀន');
  });
});

test('the Tag filter is off until central can match a tag', () => {
  expect(TAG_FILTER_ENABLED).toBe(false);
});
