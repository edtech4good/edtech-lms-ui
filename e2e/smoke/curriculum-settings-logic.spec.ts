import { expect, test } from '@playwright/test';
import {
  SettingsValues,
  changedFields,
  changesWaiting,
  conflictNotice,
  changesWaitingText,
  emptyBody,
  filterSubjects,
  isEmptyTree,
  mergeCountries,
  offersAddSubject,
  publishReady,
  topTier,
  validateSettings,
} from '../../src/app/modules/curriculum/workspace/curriculum-settings-logic';
import { ApiCurriculum, buildTree, tierLabels } from '../../src/app/modules/curriculum/workspace/curriculum-tree-logic';

/** The workspace's settings, publish and new-curriculum rules (curriculum-settings-logic.ts), in Node. Names are invented, in Khmer. */
const base: SettingsValues = {
  curriculumname: 'ការថែទាំអតិថិជន',
  curriculumdescription: 'ជំនាញមូលដ្ឋាន',
  countryid: ['c-1', 'c-2'],
  subjectid: 's-1',
  levelrecognition: 'award',
  graderecognition: 'certificate',
  curriculumrecognition: 'none',
};

test.describe('changedFields: a save sends only what changed', () => {
  test('nothing changed is empty', () => {
    expect(changedFields(base, { ...base })).toEqual({});
  });
  test('a name alone', () => {
    expect(changedFields(base, { ...base, curriculumname: 'ការថែទាំថ្មី' })).toEqual({ curriculumname: 'ការថែទាំថ្មី' });
  });
  test('a name that differs only by surrounding spaces is not a change; a changed one is sent trimmed', () => {
    expect(changedFields(base, { ...base, curriculumname: ` ${base.curriculumname} ` })).toEqual({});
    expect(changedFields(base, { ...base, curriculumname: '  ថ្មី ថ្មី ' })).toEqual({ curriculumname: 'ថ្មី ថ្មី' });
  });
  test('a description cleared is sent empty; unchanged is not sent', () => {
    expect(changedFields(base, { ...base, curriculumdescription: '' })).toEqual({ curriculumdescription: '' });
    expect(changedFields({ ...base, curriculumdescription: '' }, { ...base, curriculumdescription: '  ' })).toEqual({});
  });
  test('countries compare as a set: a reorder is no change, an addition sends the whole list', () => {
    expect(changedFields(base, { ...base, countryid: ['c-2', 'c-1'] })).toEqual({});
    expect(changedFields(base, { ...base, countryid: ['c-1', 'c-2', 'c-3'] })).toEqual({ countryid: ['c-1', 'c-2', 'c-3'] });
    expect(changedFields(base, { ...base, countryid: ['c-1'] })).toEqual({ countryid: ['c-1'] });
  });
  test('a subject only when one is chosen and it differs', () => {
    expect(changedFields(base, { ...base, subjectid: 's-2' })).toEqual({ subjectid: 's-2' });
    expect(changedFields(base, { ...base, subjectid: null })).toEqual({});
  });
  test('recognition: only a tier with a value that differs; an unknown stored tier is sent once chosen', () => {
    expect(changedFields(base, { ...base, levelrecognition: 'certificate' })).toEqual({ levelrecognition: 'certificate' });
    expect(changedFields(base, { ...base, graderecognition: null })).toEqual({});
    expect(changedFields({ ...base, curriculumrecognition: null }, { ...base, curriculumrecognition: 'certificate' })).toEqual({ curriculumrecognition: 'certificate' });
  });
});

test.describe('validateSettings', () => {
  const ok = { curriculumname: 'ការថែទាំអតិថិជន', curriculumdescription: '', countryid: ['c-1'], subjectid: 's-1' };
  test('a valid form has no errors', () => expect(validateSettings(ok, true)).toEqual({}));
  test('the name: required, 3 to 50, no special characters; Khmer passes', () => {
    expect(validateSettings({ ...ok, curriculumname: '  ' }, true).name).toBe('Enter a name.');
    expect(validateSettings({ ...ok, curriculumname: 'ab' }, true).name).toBe('A name needs 3 to 50 characters.');
    expect(validateSettings({ ...ok, curriculumname: 'x'.repeat(51) }, true).name).toBe('A name needs 3 to 50 characters.');
    expect(validateSettings({ ...ok, curriculumname: 'x'.repeat(50) }, true).name).toBeUndefined();
    expect(validateSettings({ ...ok, curriculumname: 'Skills & more' }, true).name).toBe('Special characters are not allowed.');
    expect(validateSettings({ ...ok, curriculumname: 'ការអាន។' }, true).name).toBeUndefined();
  });
  test('the description: empty, or 3 to 500', () => {
    expect(validateSettings({ ...ok, curriculumdescription: 'ab' }, true).description).toMatch(/3 to 500/);
    expect(validateSettings({ ...ok, curriculumdescription: 'abc' }, true).description).toBeUndefined();
    expect(validateSettings({ ...ok, curriculumdescription: 'x'.repeat(501) }, true).description).toMatch(/3 to 500/);
  });
  test('countries: at least one; subject: required only when expected', () => {
    expect(validateSettings({ ...ok, countryid: [] }, true).countries).toBe('Choose at least one country.');
    expect(validateSettings({ ...ok, subjectid: null }, true).subject).toBe('Choose a subject.');
    expect(validateSettings({ ...ok, subjectid: null }, false).subject).toBeUndefined();
  });
});

test('mergeCountries keeps a held country the list lacks, and does not double one it has', () => {
  const merged = mergeCountries([{ id: 'c-1', name: 'កម្ពុជា' }], ['c-1', 'c-9']);
  expect(merged.map((c) => c.id)).toEqual(['c-1', 'c-9']);
  expect(merged[0].outside).toBeUndefined();
  expect(merged[1].outside).toBe(true);
});

test.describe('the subject picker rules', () => {
  const subjects = [
    { id: 'a', name: 'ភាសាខ្មែរ' },
    { id: 'b', name: 'Leadership' },
  ];
  test('filter by substring, case-insensitively, Khmer included; all for no text', () => {
    expect(filterSubjects(subjects, '').map((s) => s.id)).toEqual(['a', 'b']);
    expect(filterSubjects(subjects, 'LEAD').map((s) => s.id)).toEqual(['b']);
    expect(filterSubjects(subjects, 'ខ្មែរ').map((s) => s.id)).toEqual(['a']);
    expect(filterSubjects(subjects, 'zzz')).toEqual([]);
  });
  test('add is offered only with permission, a usable name and no exact match', () => {
    expect(offersAddSubject(subjects, 'Coaching', true)).toBe(true);
    expect(offersAddSubject(subjects, 'Coaching', false)).toBe(false);
    expect(offersAddSubject(subjects, 'leadership', true)).toBe(false);
    expect(offersAddSubject(subjects, 'ab', true)).toBe(false);
    expect(offersAddSubject(subjects, 'x'.repeat(26), true)).toBe(false);
    expect(offersAddSubject(subjects, '   ', true)).toBe(false);
  });
});

const lesson = (id: string, extra: Record<string, unknown> = {}) => ({ lessonid: id, lessonname: id, lessonorder: 1, ...extra });
const level = (id: string, lessons: unknown[], extra: Record<string, unknown> = {}) => ({ levelid: id, levelname: id, levelorder: 1, lessons, ...extra });
const grade = (id: string, levels: unknown[], extra: Record<string, unknown> = {}) => ({ gradeid: id, gradename: id, gradeorder: 1, levels, ...extra });
const cur = (grades: unknown[], labels: unknown = {}): ApiCurriculum => ({ curriculumid: 'c', curriculumname: 'គម្រោង', grades, labels } as ApiCurriculum);

test.describe('publishReady: a live lesson somewhere in the tree', () => {
  test('no grades, no lessons, only deleted lessons: not ready', () => {
    expect(publishReady(buildTree(cur([])))).toBe(false);
    expect(publishReady(buildTree(cur([grade('g', [level('l', [])])])))).toBe(false);
    expect(publishReady(buildTree(cur([grade('g', [level('l', [lesson('x', { isdeleted: true })])])])))).toBe(false);
    expect(publishReady(buildTree(cur([grade('g', [level('l', [lesson('x')])], { isdeleted: true })])))).toBe(false);
  });
  test('a live lesson, even under a hidden single grade: ready', () => {
    expect(publishReady(buildTree(cur([grade('g', [level('l', [lesson('x')])])])))).toBe(true);
    expect(publishReady(buildTree(cur([grade('g', [level('l', [lesson('x')])])], { hideSingleItemTiers: true })))).toBe(true);
  });
  test('a module quiz alone is not a lesson', () => {
    expect(publishReady(buildTree(cur([grade('g', [level('l', [], { levelquiz: { questioncount: 3 } })])])))).toBe(false);
  });
});

test('changesWaiting sums every table of pending, and is null when there is nothing to count', () => {
  const pending = { previous: null, counts: {}, affected: { lessons: { added: [], removed: [], changed: [] }, questions: { added: [], removed: [], changed: [] }, truncated: false }, shared: [] };
  expect(changesWaiting({ pending: { ...pending, changes: { lessons: { added: 1, changed: 2, removed: 0 }, questions: { added: 0, changed: 0, removed: 3 } } } })).toBe(6);
  expect(changesWaiting({ pending: { ...pending, changes: { lessons: { added: 0, changed: 0, removed: 0 } } } })).toBeNull();
  expect(changesWaiting({ pending: null })).toBeNull();
  expect(changesWaiting(null)).toBeNull();
  expect(changesWaitingText(1)).toBe('1 change waiting');
  expect(changesWaitingText(12)).toBe('12 changes waiting');
});

test.describe('the empty curriculum', () => {
  test('the top tier is the grade, or the level when the single grade is hidden', () => {
    expect(topTier(cur([]))).toBe('grade');
    // an organisation that hides single tiers says "module" for none or one grade, and "grade" from two
    expect(topTier(cur([], { hideSingleItemTiers: true }))).toBe('level');
    expect(topTier(cur([grade('g1', []), grade('g2', [])], { hideSingleItemTiers: true }))).toBe('grade');
    expect(topTier(cur([grade('g', [])], { hideSingleItemTiers: true }))).toBe('level');
    expect(topTier(cur([grade('g', [])]))).toBe('grade');
  });
  test('isEmptyTree, and the words in the organisation\'s tier labels', () => {
    expect(isEmptyTree(buildTree(cur([])))).toBe(true);
    expect(isEmptyTree(buildTree(cur([grade('g', [level('l', [])])])))).toBe(false);
    const company = tierLabels({ labelsresolved: { level: { en: { one: 'Module', other: 'Modules' } }, lesson: { en: { one: 'Lesson', other: 'Lessons' } } } });
    expect(emptyBody(company, 'level')).toBe('Start with a module, then add lessons inside it. You can publish once there is at least one lesson.');
    expect(emptyBody(tierLabels(undefined), 'grade')).toBe('Start with a grade. Inside it you add levels, and inside those, lessons. You can publish once there is at least one lesson.');
  });
});

test('conflictNotice words only a 409, with the API\'s sentence or a plain one', () => {
  expect(conflictNotice(409, { errormessage: 'That curriculum already exists.' })).toBe('That curriculum already exists.');
  expect(conflictNotice(409, {})).toBe('That curriculum already exists.');
  expect(conflictNotice(409, null)).toBe('That curriculum already exists.');
  expect(conflictNotice(409, {}, 'That subject already exists.')).toBe('That subject already exists.');
  expect(conflictNotice(400, { errormessage: 'x' })).toBeNull();
  expect(conflictNotice(500, undefined)).toBeNull();
  expect(conflictNotice(undefined, undefined)).toBeNull();
});
