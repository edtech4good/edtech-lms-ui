import { expect, test } from '@playwright/test';
import {
  ApiLessonContent,
  changedLessonFields,
  lessonConfirmText,
  lessonPlace,
  lessonValuesOf,
  parseTotal,
  passMarkHint,
  sectionsOf,
  splitOf,
  splitShares,
  splitText,
  validateLesson,
} from '../../src/app/modules/curriculum/workspace/curriculum-lesson-logic';
import { breadcrumbFor } from '../../src/app/modules/curriculum/workspace/curriculum-node-logic';
import { ApiCurriculum, buildTree, tierLabels } from '../../src/app/modules/curriculum/workspace/curriculum-tree-logic';
import { LIST_URL, levelIdOfLesson, legacyParam, lookupFailedText, workspaceTarget } from '../../src/app/modules/curriculum/legacy-redirect-logic';

/** The lesson page's rules (curriculum-lesson-logic.ts), in Node. Names are invented and in Khmer. */
const lesson = (id: string, order: number, extra: Record<string, unknown> = {}) => ({ lessonid: id, lessonname: `មេរៀន ${id}`, lessonorder: order, ...extra });
const cur = (): ApiCurriculum =>
  ({
    curriculumid: 'c1',
    curriculumname: 'កម្មវិធីសិក្សា',
    grades: [
      {
        gradeid: 'g1',
        gradename: 'ថ្នាក់ទីមួយ',
        gradeorder: 1,
        levels: [
          { levelid: 'l1', levelname: 'ម៉ូឌុលមួយ', levelorder: 1, lessons: [lesson('a', 1), lesson('gone', 2, { isdeleted: true }), lesson('b', 3), lesson('c', 4)], levelquiz: { questioncount: 2 } },
        ],
      },
    ],
  }) as ApiCurriculum;

const content = (extra: Partial<ApiLessonContent> = {}): ApiLessonContent => ({
  lessonid: 'b',
  lessonname: 'មេរៀនទីពីរ',
  lessondescription: 'ពិពណ៌នាមេរៀន',
  total_points: 100,
  passing_points: 60,
  learning_points: 20,
  practices_points: 30,
  quizzes_points: 50,
  ...extra,
});

test.describe('where the lesson sits', () => {
  const root = buildTree(cur());
  const labels = tierLabels(undefined);
  test('"Lesson n of m in <module>" counts the live lessons only, not the deleted one or the quiz row', () => {
    const l1 = root.children[0].children[0];
    expect(lessonPlace(root, l1.children[0], labels)).toBe('Lesson 1 of 3 in ម៉ូឌុលមួយ');
    expect(lessonPlace(root, l1.children[1], labels)).toBe('Lesson 2 of 3 in ម៉ូឌុលមួយ');
    expect(lessonPlace(root, l1.children[2], labels)).toBe('Lesson 3 of 3 in ម៉ូឌុលមួយ');
  });
  test('the organisation\'s word for a lesson is used', () => {
    const word = tierLabels({ labelsresolved: { lesson: { en: { one: 'Session', other: 'Sessions' } } } });
    const l1 = root.children[0].children[0];
    expect(lessonPlace(root, l1.children[0], word)).toBe('Session 1 of 3 in ម៉ូឌុលមួយ');
  });
  test('the breadcrumb adds the lesson, the earlier crumbs linking to their nodes', () => {
    expect(breadcrumbFor(root, 'lesson:b')).toEqual([
      { label: 'Content' },
      { label: 'Curricula', list: true },
      { label: 'កម្មវិធីសិក្សា', node: null },
      { label: 'ថ្នាក់ទីមួយ', node: 'grade:g1' },
      { label: 'ម៉ូឌុលមួយ', node: 'level:l1' },
      { label: 'មេរៀន b' },
    ]);
  });
});

test.describe('what a save sends', () => {
  const original = lessonValuesOf(content());
  test('the values start from the stored lesson; a missing pass mark is 0', () => {
    expect(original).toEqual({ name: 'មេរៀនទីពីរ', description: 'ពិពណ៌នាមេរៀន', total: '100', pass: '60' });
    expect(lessonValuesOf(content({ passing_points: null, lessondescription: null })).pass).toBe('0');
    expect(lessonValuesOf(content({ lessondescription: null })).description).toBe('');
  });
  test('only the fields that differ are sent, trimmed', () => {
    expect(changedLessonFields(original, original)).toEqual({});
    expect(changedLessonFields(original, { ...original, name: '  មេរៀនថ្មី ' })).toEqual({ lessonname: 'មេរៀនថ្មី' });
    expect(changedLessonFields(original, { ...original, description: '' })).toEqual({ lessondescription: '' });
    expect(changedLessonFields(original, { ...original, total: '200' })).toEqual({ total_points: 200 });
    expect(changedLessonFields(original, { ...original, pass: '0' })).toEqual({ passing_points: 0 });
    expect(changedLessonFields(original, { ...original, name: 'abc', total: '90', pass: '10' })).toEqual({ lessonname: 'abc', total_points: 90, passing_points: 10 });
  });
  test('a points field that is not a number is not sent', () => {
    expect(changedLessonFields(original, { ...original, total: '12x', pass: '' })).toEqual({});
  });
});

test.describe('the checks before a save', () => {
  const original = lessonValuesOf(content());
  test('an untouched form has no errors, even with a stored pass mark above the total', () => {
    expect(validateLesson(original, original)).toEqual({});
    const odd = lessonValuesOf(content({ passing_points: 500 }));
    expect(validateLesson(odd, { ...odd, name: 'មេរៀនថ្មី' })).toEqual({});
  });
  test('the name: 3 to 50, no special characters, Khmer allowed', () => {
    expect(validateLesson(original, { ...original, name: '' }).name).toBe('Enter a name.');
    expect(validateLesson(original, { ...original, name: 'ab' }).name).toBe('A name needs 3 to 50 characters.');
    expect(validateLesson(original, { ...original, name: 'a'.repeat(51) }).name).toBe('A name needs 3 to 50 characters.');
    expect(validateLesson(original, { ...original, name: 'a/b!' }).name).toBe('Special characters are not allowed.');
    expect(validateLesson(original, { ...original, name: 'មេរៀនថ្មី' })).toEqual({});
  });
  test('the description is empty or 3 to 500 long', () => {
    expect(validateLesson(original, { ...original, description: 'ab' }).description).toBe('A description needs 3 to 500 characters, or leave it empty.');
    expect(validateLesson(original, { ...original, description: '' })).toEqual({});
  });
  test('the total is a whole number from 1 to 100000', () => {
    for (const bad of ['', '0', '-5', '1.5', '12x', '100001']) expect(validateLesson(original, { ...original, total: bad }).total, bad).toBe('Enter a whole number from 1 to 100,000.');
    expect(validateLesson(original, { ...original, total: '1', pass: '0' })).toEqual({});
    expect(parseTotal('100000')).toBe(100000);
    expect(parseTotal('0')).toBeNull();
  });
  test('the pass mark is a whole number from 0, and not above the total', () => {
    expect(validateLesson(original, { ...original, pass: '-1' }).pass).toBe('Enter a whole number from 0 to 100,000.');
    expect(validateLesson(original, { ...original, pass: '101' }).pass).toBe("The pass mark can't be more than the lesson's 100 points.");
    expect(validateLesson(original, { ...original, pass: '100' })).toEqual({});
    expect(validateLesson(original, { ...original, pass: '0' })).toEqual({});
  });
  test('lowering the total checks the stored pass mark against the new total', () => {
    expect(validateLesson(original, { ...original, total: '50' }).pass).toBe("The pass mark can't be more than the lesson's 50 points.");
    expect(validateLesson(original, { ...original, total: '50', pass: '40' })).toEqual({});
  });
  test('a pass mark of 0 is explained, nothing else is', () => {
    expect(passMarkHint('0')).toBe('0 (80% of the total)');
    expect(passMarkHint('60')).toBe('');
    expect(passMarkHint('')).toBe('');
  });
});

test.describe('the points split and the switch', () => {
  test('the split is read from the content; a missing figure is a dash', () => {
    expect(splitOf(content()).map((p) => [p.label, splitText(p)])).toEqual([['Learning', '20'], ['Practice', '30'], ['Quiz', '50']]);
    expect(splitText(splitOf(content({ learning_points: null }))[0])).toBe('—');
  });
  test('the bar shares the total, and draws nothing for a total of 0', () => {
    expect(splitShares(splitOf(content()), 100)).toEqual([20, 30, 50]);
    expect(splitShares(splitOf(content()), 0)).toEqual([0, 0, 0]);
    expect(splitShares(splitOf(content()), null)).toEqual([0, 0, 0]);
  });
  test('the confirmation says what learners see after the next publish', () => {
    expect(lessonConfirmText('មេរៀន', 'off', 'Lesson')).toBe("Switch off មេរៀន? After you publish, learners won't see this lesson.");
    expect(lessonConfirmText('មេរៀន', 'on', 'Lesson')).toBe('Switch on មេរៀន? After you publish, learners will see this lesson.');
  });
});

test.describe('the four sections', () => {
  const full = content({
    lessonid: 'b',
    learnings: [{ lessonlearningid: 'ln1', lessonlearningname: 'វីដេអូ', lessonlearningstatus: true }, { lessonlearningid: 'ln2', lessonlearningname: 'អត្ថបទ', lessonlearningstatus: false }],
    practices: [
      { lessonpracticeid: 'p1', lessonpracticename: 'អនុវត្តមួយ', lessonpracticestatus: true, questions: [{ questionid: 'q1' }, { questionid: 'q2', isdeleted: true }, { questionid: 'q3' }] },
      { lessonpracticeid: 'p2', lessonpracticename: 'អនុវត្តពីរ', lessonpracticestatus: false, questions: [] },
    ],
    quizzes: [{ lessonquizid: 'z1', lessonquizname: 'ប្រលងមួយ', lessonquizstatus: true, questions: [{ questionid: 'q9' }] }],
    plans: [],
  });
  const sections = sectionsOf(full);
  test('the order, the names, the counts and the design\'s sublines', () => {
    expect(sections.map((s) => [s.title, s.count, s.subline])).toEqual([
      ['Learning', '2 items', 'Media learners watch or read'],
      ['Practice', '2 questions', 'Ungraded · unlimited retries'],
      ['Quiz', '1 question', 'Graded · counts toward the pass mark'],
      ['Teacher plan', '0 items', 'For the facilitator, not shown to learners'],
    ]);
  });
  test('every practice and every quiz is listed, with its name, state and live question count', () => {
    expect(sections[1].rows.map((r) => [r.name, r.meta, r.off])).toEqual([['អនុវត្តមួយ', '2 questions', false], ['អនុវត្តពីរ', '0 questions', true]]);
    expect(sections[0].rows.map((r) => [r.name, r.meta, r.off])).toEqual([['វីដេអូ', '', false], ['អត្ថបទ', '', true]]);
  });
  test('each section links to its old screen; a practice or quiz row to its own questions', () => {
    expect(sections.map((s) => s.editRoute)).toEqual([
      ['/lesson', 'learning', 'b'],
      ['/lesson', 'practice', 'b'],
      ['/lesson', 'quiz', 'b'],
      ['/lesson', 'teacher-plan', 'b'],
    ]);
    expect(sections[1].rows.map((r) => r.questionsRoute)).toEqual([['/lesson', 'practice', 'question', 'p1'], ['/lesson', 'practice', 'question', 'p2']]);
    expect(sections[2].rows[0].questionsRoute).toEqual(['/lesson', 'quiz', 'question', 'z1']);
    expect(sections[0].rows[0].questionsRoute).toBeNull();
  });
  test('a lesson with nothing in it has four empty sections', () => {
    expect(sectionsOf(content()).map((s) => s.rows.length)).toEqual([0, 0, 0, 0]);
  });
});

test.describe('the old lesson address', () => {
  test('goes to the curriculum\'s workspace with ?node=lesson:<id>', () => {
    expect(workspaceTarget('c-school', 'lesson', 's1')).toEqual({ commands: ['/curriculum', 'workspace', 'c-school'], queryParams: { node: 'lesson:s1' } });
    expect(legacyParam('lesson')).toBe('lessonid');
    expect(LIST_URL).toBe('/curriculum/index');
  });
  test('the lookup reads the module id; a notice names a lesson', () => {
    expect(levelIdOfLesson({ data: { lessonid: 's1', levelid: 'm1' } })).toBe('m1');
    for (const bad of [null, {}, { data: {} }, { data: { levelid: '' } }, { data: { levelid: 3 } }]) expect(levelIdOfLesson(bad)).toBeNull();
    expect(lookupFailedText('lesson', 404)).toBe('That lesson could not be found.');
    expect(lookupFailedText('lesson', 403)).toBe("You don't have access to that lesson.");
    expect(lookupFailedText('lesson', 500)).toBe('That lesson could not be opened. Check the connection and try again.');
  });
});
