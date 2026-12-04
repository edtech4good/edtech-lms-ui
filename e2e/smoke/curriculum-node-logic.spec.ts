import { expect, test } from '@playwright/test';
import {
  NodeValues,
  breadcrumbFor,
  changedNodeFields,
  gradeConfirmText,
  parsePoints,
  passMarkError,
  pathTo,
  resolveSelection,
  validateNode,
  valuesOf,
} from '../../src/app/modules/curriculum/workspace/curriculum-node-logic';
import { ApiCurriculum, buildTree } from '../../src/app/modules/curriculum/workspace/curriculum-tree-logic';

/** The grade and module node rules (curriculum-node-logic.ts), in Node. Names are invented and in Khmer. */
const lesson = (id: string, order: number) => ({ lessonid: id, lessonname: `មេរៀន ${id}`, lessonorder: order });
const level = (id: string, order: number, extra: Record<string, unknown> = {}) => ({
  levelid: id,
  levelname: `ម៉ូឌុល ${id}`,
  levelorder: order,
  leveldescription: 'ពិពណ៌នាម៉ូឌុល',
  points: 1200,
  quiz_points: 200,
  passing_points: 600,
  lessons: [lesson(`${id}-s1`, 1)],
  ...extra,
});
const grade = (id: string, order: number, levels: unknown[], extra: Record<string, unknown> = {}) => ({
  gradeid: id,
  gradename: `ថ្នាក់ ${id}`,
  gradeorder: order,
  gradedescription: 'ពិពណ៌នាថ្នាក់',
  points: 5000,
  passing_points: 2500,
  levels,
  ...extra,
});
const cur = (over: Partial<ApiCurriculum> = {}): ApiCurriculum =>
  ({ curriculumid: 'c1', curriculumname: 'កម្មវិធីសិក្សា', grades: [grade('g1', 1, [level('l1', 1), level('l2', 2)]), grade('g2', 2, [level('l3', 1)])], ...over }) as ApiCurriculum;

test.describe('selection', () => {
  const root = buildTree(cur());
  test('an absent, empty, unknown, deleted or lesson key selects the curriculum', () => {
    expect(resolveSelection(root, null)).toBe('cur:c1');
    expect(resolveSelection(root, undefined)).toBe('cur:c1');
    expect(resolveSelection(root, '')).toBe('cur:c1');
    expect(resolveSelection(root, 'grade:nope')).toBe('cur:c1');
    expect(resolveSelection(root, 'level:l1-gone')).toBe('cur:c1');
    expect(resolveSelection(root, 'lesson:l1-s1')).toBe('cur:c1');
    expect(resolveSelection(root, 'ថ្នាក់')).toBe('cur:c1');
  });
  test('a grade or a module key selects it', () => {
    expect(resolveSelection(root, 'grade:g2')).toBe('grade:g2');
    expect(resolveSelection(root, 'level:l3')).toBe('level:l3');
  });
  test('a deleted grade is not selectable', () => {
    const r = buildTree(cur({ grades: [grade('g1', 1, [level('l1', 1)], { isdeleted: 1 }), grade('g2', 2, [])] }));
    expect(resolveSelection(r, 'grade:g1')).toBe('cur:c1');
  });
});

test.describe('breadcrumb', () => {
  test('curriculum, grade and module, each but the last linking to its node', () => {
    const root = buildTree(cur());
    expect(breadcrumbFor(root, 'cur:c1')).toEqual([{ label: 'Content' }, { label: 'Curricula', list: true }, { label: 'កម្មវិធីសិក្សា' }]);
    expect(breadcrumbFor(root, 'level:l3')).toEqual([
      { label: 'Content' },
      { label: 'Curricula', list: true },
      { label: 'កម្មវិធីសិក្សា', node: null },
      { label: 'ថ្នាក់ g2', node: 'grade:g2' },
      { label: 'ម៉ូឌុល l3' },
    ]);
  });
  test('the grade crumb is left out when the single grade is hidden', () => {
    const root = buildTree(cur({ grades: [grade('g1', 1, [level('l1', 1)])], labels: { hideSingleItemTiers: true } }));
    expect(pathTo(root, 'level:l1').map((n) => n.key)).toEqual(['cur:c1', 'level:l1']);
    expect(breadcrumbFor(root, 'level:l1').map((c) => c.label)).toEqual(['Content', 'Curricula', 'កម្មវិធីសិក្សា', 'ម៉ូឌុល l1']);
  });
  test('the hidden grade keeps its id on the curriculum and its name and points on the module', () => {
    const root = buildTree(cur({ grades: [grade('g1', 1, [level('l1', 1)])], labels: { hideSingleItemTiers: true } }));
    expect(root.hiddenGradeId).toBe('g1');
    expect(root.children[0]).toMatchObject({ gradeId: 'g1', gradeName: 'ថ្នាក់ g1', gradePoints: 5000, points: 1200, quizPoints: 200, passingPoints: 600 });
    expect(buildTree(cur()).hiddenGradeId).toBeUndefined();
  });
});

test.describe('what a save sends', () => {
  const module = (over: Partial<NodeValues> = {}): NodeValues => ({ name: 'ម៉ូឌុលមួយ', description: 'ពិពណ៌នា', quiz: '200', pass: '600', ...over });
  test('nothing changed sends nothing', () => {
    expect(changedNodeFields('level', module(), module())).toEqual({});
    expect(changedNodeFields('level', module(), module({ name: '  ម៉ូឌុលមួយ  ', pass: '0600' }))).toEqual({});
  });
  test('only the changed fields, under the level names', () => {
    expect(changedNodeFields('level', module(), module({ name: 'ម៉ូឌុលថ្មី' }))).toEqual({ levelname: 'ម៉ូឌុលថ្មី' });
    expect(changedNodeFields('level', module(), module({ description: '', quiz: '300', pass: '10' }))).toEqual({ leveldescription: '', quiz_points: 300, passing_points: 10 });
  });
  test('a grade uses the grade names and never sends quiz points', () => {
    expect(changedNodeFields('grade', module(), module({ name: 'ថ្នាក់ថ្មី', quiz: '999', pass: '1' }))).toEqual({ gradename: 'ថ្នាក់ថ្មី', passing_points: 1 });
  });
  test('a points value that is not a number is not sent', () => {
    expect(changedNodeFields('level', module(), module({ pass: 'abc' }))).toEqual({});
  });
  test('values come from the node', () => {
    const root = buildTree(cur());
    expect(valuesOf(root.children[0].children[0])).toEqual({ name: 'ម៉ូឌុល l1', description: 'ពិពណ៌នាម៉ូឌុល', quiz: '200', pass: '600' });
    expect(valuesOf(root.children[0])).toEqual({ name: 'ថ្នាក់ g1', description: 'ពិពណ៌នាថ្នាក់', quiz: '', pass: '2500' });
  });
});

test.describe('the checks before a save', () => {
  const v = (over: Partial<NodeValues> = {}): NodeValues => ({ name: 'ម៉ូឌុលមួយ', description: '', quiz: '10', pass: '10', ...over });
  test('the pass mark may equal the points but not exceed them', () => {
    expect(passMarkError(1200, 1200, 'Module')).toBeNull();
    expect(passMarkError(1201, 1200, 'Module')).toBe("The pass mark can't be more than the module's 1,200 points.");
    expect(passMarkError(5, null, 'Module')).toBeNull();
    expect(validateNode('level', v({ pass: '1300' }), 1200, 'Module').pass).toBe("The pass mark can't be more than the module's 1,200 points.");
    expect(validateNode('level', v({ pass: '1200' }), 1200, 'Module')).toEqual({});
  });
  test('points are whole numbers from 0 to 100000', () => {
    for (const bad of ['', '-1', '1.5', '1e3', '100001', 'x', ' ']) expect(parsePoints(bad), bad).toBeNull();
    expect(parsePoints('0')).toBe(0);
    expect(parsePoints('100000')).toBe(100000);
    expect(validateNode('level', v({ quiz: '100001' }), null, 'Module').quiz).toBeTruthy();
    expect(validateNode('grade', v({ quiz: 'x' }), null, 'Track').quiz).toBeUndefined();
  });
  test('name and description limits, with Khmer', () => {
    expect(validateNode('grade', v({ name: 'ab' }), null, 'Track').name).toBe('A name needs 3 to 50 characters.');
    expect(validateNode('grade', v({ name: 'ថ្នាក់ថ្មី' }), null, 'Track').name).toBeUndefined();
    expect(validateNode('grade', v({ name: 'a&b c' }), null, 'Track').name).toBe('Special characters are not allowed.');
    expect(validateNode('grade', v({ description: 'ab' }), null, 'Track').description).toBeTruthy();
  });
});

test('the grade switch words say nothing of points', () => {
  expect(gradeConfirmText('ថ្នាក់ មួយ', 'off', 'Track')).toBe("Switch off ថ្នាក់ មួយ? After you publish, learners won't see this track or anything in it.");
  expect(gradeConfirmText('ថ្នាក់ មួយ', 'on', 'Track')).toBe('Switch on ថ្នាក់ មួយ? After you publish, learners will see this track.');
});
