import { expect, test } from '@playwright/test';
import {
  addPlanFor,
  addRowsFor,
  blockedCaption,
  blockedTitle,
  createdId,
  deleteBlockers,
  gradeNameFromCurriculum,
  newNameError,
  nextOrder,
} from '../../src/app/modules/curriculum/workspace/curriculum-add-logic';
import { topTier } from '../../src/app/modules/curriculum/workspace/curriculum-settings-logic';
import { ApiCurriculum, TreeNode, buildTree, tierLabels, visibleRows, withAddRows } from '../../src/app/modules/curriculum/workspace/curriculum-tree-logic';

/** The workspace's add and delete rules (curriculum-add-logic.ts), in Node. Names are invented, in Khmer. */
const lesson = (id: string, order: number, extra: Record<string, unknown> = {}) => ({ lessonid: id, lessonname: `មេរៀន ${id}`, lessonorder: order, lessonstatus: true, ...extra });
const level = (id: string, order: number, lessons: unknown[] = [], extra: Record<string, unknown> = {}) => ({ levelid: id, levelname: `ម៉ូឌុល ${id}`, levelorder: order, levelstatus: true, lessons, ...extra });
const grade = (id: string, order: number, levels: unknown[] = [], extra: Record<string, unknown> = {}) => ({ gradeid: id, gradename: `ថ្នាក់ ${id}`, gradeorder: order, gradestatus: true, levels, ...extra });
const cur = (grades: unknown[], hide = false, name = 'ការថែទាំអតិថិជន'): ApiCurriculum =>
  ({ curriculumid: 'c1', curriculumname: name, grades, labels: { hideSingleItemTiers: hide } }) as ApiCurriculum;
const labels = tierLabels(undefined);
const find = (n: TreeNode, key: string): TreeNode => (n.key === key ? n : (n.children.map((c) => (c.key === key || c.children.length ? findOrNull(c, key) : null)).find(Boolean) as TreeNode));
const findOrNull = (n: TreeNode, key: string): TreeNode | null => (n.key === key ? n : n.children.map((c) => findOrNull(c, key)).find(Boolean) ?? null);

test.describe('the order a new row takes', () => {
  test('one more than the largest sibling, 1 for the first, gaps not filled', () => {
    expect(nextOrder([])).toBe(1);
    expect(nextOrder([{ order: 1 }, { order: 2 }, { order: 3 }])).toBe(4);
    expect(nextOrder([{ order: 1 }, { order: 2 }, { order: 5 }])).toBe(6);
    expect(nextOrder([{ order: 5 }, { order: 1 }])).toBe(6);
    expect(nextOrder([{ order: undefined }, { order: 0 }])).toBe(1);
  });
  test('a deleted sibling, which the tree leaves out, does not count', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1), level('m2', 2), level('m3', 9, [], { isdeleted: true })])]));
    expect(addPlanFor(t, find(t, 'grade:g1'), 'grade')?.order).toBe(3);
  });
  test('a lesson goes after the lessons, not after the quiz row', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1, [lesson('s1', 1), lesson('s2', 4)], { levelquiz: { questioncount: 3 } })])]));
    expect(addPlanFor(t, find(t, 'level:m1'), 'grade')?.order).toBe(5);
  });
});

test.describe('where an Add goes', () => {
  test('under the curriculum: a grade in the next order', () => {
    const t = buildTree(cur([grade('g1', 1), grade('g2', 2)]));
    expect(addPlanFor(t, t, 'grade')).toMatchObject({ tier: 'grade', order: 3, curriculumId: 'c1', gradeFirst: false });
  });
  test('under a grade: a module in that grade; under a module: a lesson in that module', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1)]), grade('g2', 2)]));
    expect(addPlanFor(t, find(t, 'grade:g1'), 'grade')).toMatchObject({ tier: 'level', gradeId: 'g1', order: 2 });
    expect(addPlanFor(t, find(t, 'level:m1'), 'grade')).toMatchObject({ tier: 'lesson', levelId: 'm1', order: 1 });
  });
  test('a hidden single grade: the module goes in that grade', () => {
    const c = cur([grade('g9', 1, [level('m1', 1), level('m2', 2)])], true);
    const t = buildTree(c);
    expect(topTier(c)).toBe('level');
    expect(addPlanFor(t, t, topTier(c))).toMatchObject({ tier: 'level', gradeId: 'g9', gradeFirst: false, order: 3 });
  });
  test('no grade at all and single tiers hidden: the grade is made first, named for the curriculum, then the module', () => {
    const c = cur([], true);
    const t = buildTree(c);
    expect(topTier(c)).toBe('level');
    expect(addPlanFor(t, t, 'level')).toMatchObject({ tier: 'level', gradeId: null, gradeFirst: true, gradeFirstName: 'ការថែទាំអតិថិជន', order: 1 });
  });
  test('a grade made by an earlier try is reused rather than made again', () => {
    const t = buildTree(cur([], true));
    expect(addPlanFor(t, t, 'level', 'g-made')).toMatchObject({ gradeId: 'g-made', gradeFirst: false });
  });
  test('a deleted grade does not count as a grade', () => {
    const c = cur([grade('g1', 1, [], { isdeleted: true })], true);
    expect(addPlanFor(buildTree(c), buildTree(c), topTier(c))?.gradeFirst).toBe(true);
  });
  test('a lesson or a quiz row takes no Add', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1, [lesson('s1', 1)], { levelquiz: { questioncount: 1 } })])]));
    expect(addPlanFor(t, find(t, 'lesson:s1'), 'grade')).toBeNull();
    expect(addPlanFor(t, find(t, 'quiz:m1'), 'grade')).toBeNull();
  });
  test('the grade made first is named for the curriculum, cut at a whole character to 50', () => {
    const long = 'ការថែទាំអតិថិជនដែលមានគុណភាពខ្ពស់បំផុតសម្រាប់អង្គការទាំងអស់នៅក្នុងពិភពលោក';
    const cut = gradeNameFromCurriculum(long);
    expect(cut.length).toBeLessThanOrEqual(50);
    expect(cut.length).toBeGreaterThan(30);
    expect(long.startsWith(cut)).toBe(true);
    expect(gradeNameFromCurriculum('Short name')).toBe('Short name');
  });
  test('which parents get a row: only the tiers the person may create', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1, [lesson('s1', 1)])])]));
    const all = addRowsFor(t, 'grade', { grade: true, level: true, lesson: true }, labels);
    expect([...all.keys()]).toEqual(['cur:c1', 'grade:g1', 'level:m1']);
    expect(all.get('cur:c1')).toBe('+ Add grade');
    expect(all.get('level:m1')).toBe('+ Add lesson');
    expect([...addRowsFor(t, 'grade', { grade: false, level: true, lesson: false }, labels).keys()]).toEqual(['grade:g1']);
    expect(addRowsFor(t, 'grade', { grade: false, level: false, lesson: false }, labels).size).toBe(0);
  });
  test('the Add row is the last child, after the module quiz row, and is left out while filtering', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1, [lesson('s1', 1)], { levelquiz: { questioncount: 2 } })])]));
    const decorated = withAddRows(t, new Map([['level:m1', '+ Add lesson'], ['cur:c1', '+ Add grade']]));
    const keys = (n: TreeNode): string[] => [n.key, ...n.children.flatMap(keys)];
    expect(keys(decorated)).toEqual(['cur:c1', 'grade:g1', 'level:m1', 'lesson:s1', 'quiz:m1', 'add:level:m1', 'add:cur:c1']);
    const all = new Set(keys(decorated));
    expect(visibleRows(decorated, all, '', labels).some((r) => r.node.tier === 'add')).toBe(true);
    expect(visibleRows(decorated, all, 'add', labels)).toHaveLength(0);
    expect(visibleRows(decorated, all, 'មេរៀន', labels).some((r) => r.node.tier === 'add')).toBe(false);
  });
});

test.describe('topTier', () => {
  test('an organisation that hides single tiers says module for at most one grade', () => {
    expect(topTier(cur([], true))).toBe('level');
    expect(topTier(cur([grade('a', 1)], true))).toBe('level');
    expect(topTier(cur([grade('a', 1), grade('b', 2)], true))).toBe('grade');
    expect(topTier(cur([], false))).toBe('grade');
  });
});

test.describe('the new name and the created id', () => {
  test('3 to 50 characters, no special characters, Khmer allowed', () => {
    expect(newNameError('')).toBe('Enter a name.');
    expect(newNameError('  ')).toBe('Enter a name.');
    expect(newNameError('ab')).toBe('A name needs 3 to 50 characters.');
    expect(newNameError('x'.repeat(51))).toBe('A name needs 3 to 50 characters.');
    expect(newNameError('a#b')).toBe('Special characters are not allowed.');
    expect(newNameError('ម៉ូឌុលមួយ')).toBeNull();
    expect(newNameError('x'.repeat(50))).toBeNull();
  });
  test('the id comes from data or from the row itself', () => {
    expect(createdId({ data: { gradeid: 'g1' } }, 'gradeid')).toBe('g1');
    expect(createdId({ gradeid: 'g2' }, 'gradeid')).toBe('g2');
    expect(createdId({ data: {} }, 'levelid')).toBeNull();
    expect(createdId(null, 'lessonid')).toBeNull();
  });
});

test.describe('what blocks a delete', () => {
  test('a grade is blocked by its modules, switched-off ones included; deleted ones do not count', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1), level('m2', 2, [], { levelstatus: false }), level('m3', 3, [], { isdeleted: true })])]));
    const g = find(t, 'grade:g1');
    expect(deleteBlockers(g).map((n) => n.key)).toEqual(['level:m1', 'level:m2']);
    expect(blockedTitle(g)).toBe('"ថ្នាក់ g1" can\'t be deleted yet');
    expect(blockedCaption(g, labels)).toBe('Levels · 2');
  });
  test('a module is blocked by its lessons, off ones included, but not by its quiz row', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1, [lesson('s1', 1), lesson('s2', 2, { lessonstatus: false })], { levelquiz: { questioncount: 2 } })])]));
    const m = find(t, 'level:m1');
    expect(deleteBlockers(m).map((n) => n.key)).toEqual(['lesson:s1', 'lesson:s2']);
    expect(blockedTitle(m)).toBe('"ម៉ូឌុល m1" can\'t be deleted yet');
    expect(blockedCaption(m, labels)).toBe('Lessons · 2');
  });
  test('a grade or module with nothing in it has no blockers; the caption counts what is in the way', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1, [lesson('s1', 1)]), level('m2', 2)])]));
    expect(deleteBlockers(find(t, 'level:m2'))).toEqual([]);
    expect(blockedCaption(find(t, 'level:m1'), labels)).toBe('Lessons · 1');
  });
});
