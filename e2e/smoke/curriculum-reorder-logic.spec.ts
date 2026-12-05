import { expect, test } from '@playwright/test';
import {
  Grab,
  REORDER_PERMISSION,
  cancelGrab,
  cancelledText,
  canReorder,
  dropGrab,
  droppedText,
  edgeText,
  grab,
  grabbedText,
  moveGrab,
  moveId,
  movedText,
  orderedChildren,
  positionOf,
  reorderListFor,
  reorderRequest,
  sameOrder,
} from '../../src/app/modules/curriculum/workspace/curriculum-reorder-logic';
import { ApiCurriculum, TreeNode, buildTree } from '../../src/app/modules/curriculum/workspace/curriculum-tree-logic';

/** The workspace's reorder rules (curriculum-reorder-logic.ts), in Node. Names are invented, in Khmer. */
const lesson = (id: string, order: number, extra: Record<string, unknown> = {}) => ({ lessonid: id, lessonname: `មេរៀន ${id}`, lessonorder: order, lessonstatus: true, ...extra });
const level = (id: string, order: number, lessons: unknown[] = [], extra: Record<string, unknown> = {}) => ({ levelid: id, levelname: `ម៉ូឌុល ${id}`, levelorder: order, levelstatus: true, lessons, ...extra });
const grade = (id: string, order: number, levels: unknown[] = [], extra: Record<string, unknown> = {}) => ({ gradeid: id, gradename: `ថ្នាក់ ${id}`, gradeorder: order, gradestatus: true, levels, ...extra });
const cur = (grades: unknown[], hide = false): ApiCurriculum => ({ curriculumid: 'c1', curriculumname: 'ការថែទាំអតិថិជន', grades, labels: { hideSingleItemTiers: hide } }) as ApiCurriculum;
const findOrNull = (n: TreeNode, key: string): TreeNode | null => (n.key === key ? n : (n.children.map((c) => findOrNull(c, key)).find(Boolean) ?? null));
const find = (n: TreeNode, key: string): TreeNode => findOrNull(n, key) as TreeNode;
const ALL = { grade: true, level: true, lesson: true };

test.describe('the list a node can reorder', () => {
  test('a grade reorders its modules, switched-off ones in and deleted ones out', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1), level('m2', 2, [], { levelstatus: false }), level('m3', 3, [], { isdeleted: true }), level('m4', 4)]), grade('g2', 2)]));
    expect(reorderListFor(find(t, 'grade:g1'))).toEqual({ tier: 'level', parentKey: 'grade:g1', parentId: 'g1', ids: ['m1', 'm2', 'm4'] });
  });
  test('a module reorders its lessons: the quiz row is never in the list, deleted lessons are out, switched-off ones are in', () => {
    const t = buildTree(
      cur([grade('g1', 1, [level('m1', 1, [lesson('s1', 1), lesson('s2', 2, { lessonstatus: false }), lesson('s3', 3, { isdeleted: true }), lesson('s4', 4)], { levelquiz: { questioncount: 2 } })])]),
    );
    const m = find(t, 'level:m1');
    expect(m.children.map((c) => c.tier)).toEqual(['lesson', 'lesson', 'lesson', 'quiz']);
    expect(reorderListFor(m)).toEqual({ tier: 'lesson', parentKey: 'level:m1', parentId: 'm1', ids: ['s1', 's2', 's4'] });
  });
  test('the curriculum reorders its grades', () => {
    const t = buildTree(cur([grade('g1', 1), grade('g2', 2)]));
    expect(reorderListFor(t)).toEqual({ tier: 'grade', parentKey: t.key, parentId: 'c1', ids: ['g1', 'g2'] });
  });
  test('with the single grade hidden the curriculum reorders the hidden grade\'s modules, saved under that grade', () => {
    const t = buildTree(cur([grade('g9', 1, [level('m1', 1), level('m2', 2)])], true));
    expect(reorderListFor(t)).toEqual({ tier: 'level', parentKey: t.key, parentId: 'g9', ids: ['m1', 'm2'] });
  });
  test('nothing to reorder: an empty curriculum, a lesson or a quiz row', () => {
    const t = buildTree(cur([grade('g1', 1, [level('m1', 1, [lesson('s1', 1)], { levelquiz: { questioncount: 1 } })])]));
    expect(reorderListFor(buildTree(cur([])))).toBeNull();
    expect(reorderListFor(find(t, 'lesson:s1'))).toBeNull();
    expect(reorderListFor(find(t, 'quiz:m1'))).toBeNull();
  });
  test('the request: path and body key per tier', () => {
    expect(reorderRequest({ tier: 'grade', parentId: 'c1' })).toEqual({ path: 'grade/reorder/c1', bodyKey: 'gradeids' });
    expect(reorderRequest({ tier: 'level', parentId: 'g9' })).toEqual({ path: 'level/reorder/g9', bodyKey: 'levelids' });
    expect(reorderRequest({ tier: 'lesson', parentId: 'm1' })).toEqual({ path: 'lesson/reorder/m1', bodyKey: 'lessonids' });
  });
  test('the permission is the tier\'s own update permission', () => {
    expect(REORDER_PERMISSION).toEqual({ grade: 'update_grade', level: 'update_level', lesson: 'update_lesson' });
  });
});

test.describe('whether handles are drawn', () => {
  const list = { tier: 'level' as const, parentKey: 'k', parentId: 'p', ids: ['a', 'b'] };
  test('with the permission, no filter and two or more rows', () => {
    expect(canReorder(list, ALL, false)).toBe(true);
  });
  test('not without the permission, while filtering, with one row or no list', () => {
    expect(canReorder(list, { ...ALL, level: false }, false)).toBe(false);
    expect(canReorder(list, ALL, true)).toBe(false);
    expect(canReorder({ ...list, ids: ['a'] }, ALL, false)).toBe(false);
    expect(canReorder(null, ALL, false)).toBe(false);
  });
  test('only the list\'s own tier\'s permission counts', () => {
    expect(canReorder(list, { grade: false, level: true, lesson: false }, false)).toBe(true);
    expect(canReorder(list, { grade: true, level: false, lesson: true }, false)).toBe(false);
  });
});

test.describe('moving an id', () => {
  test('down, up, to the ends, and the input is left alone', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(moveId(ids, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveId(ids, 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveId(ids, 1, 1)).toEqual(ids);
    expect(ids).toEqual(['a', 'b', 'c', 'd']);
  });
  test('a place outside the list is clamped; a row that is not there changes nothing', () => {
    expect(moveId(['a', 'b', 'c'], 0, 9)).toEqual(['b', 'c', 'a']);
    expect(moveId(['a', 'b', 'c'], 2, -4)).toEqual(['c', 'a', 'b']);
    expect(moveId(['a', 'b', 'c'], 5, 0)).toEqual(['a', 'b', 'c']);
  });
  test('sameOrder compares length and each place', () => {
    expect(sameOrder(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameOrder(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameOrder(['a'], ['a', 'b'])).toBe(false);
  });
});

test.describe('the children as shown', () => {
  const t = buildTree(cur([grade('g1', 1, [level('m1', 1, [lesson('s1', 1), lesson('s2', 2), lesson('s3', 3)], { levelquiz: { questioncount: 1 } })])]));
  const kids = find(t, 'level:m1').children;
  test('no pending order: as they are', () => {
    expect(orderedChildren(kids, null, 'lesson').map((k) => k.key)).toEqual(['lesson:s1', 'lesson:s2', 'lesson:s3', 'quiz:m1']);
  });
  test('a pending order puts the lessons in it and the quiz row stays last', () => {
    expect(orderedChildren(kids, ['s3', 's1', 's2'], 'lesson').map((k) => k.key)).toEqual(['lesson:s3', 'lesson:s1', 'lesson:s2', 'quiz:m1']);
  });
  test('a lesson the pending order does not know goes after the known ones; one that has gone is dropped', () => {
    expect(orderedChildren(kids, ['s3', 'gone', 's1'], 'lesson').map((k) => k.key)).toEqual(['lesson:s3', 'lesson:s1', 'lesson:s2', 'quiz:m1']);
  });
});

test.describe('the keyboard model', () => {
  const ids = ['a', 'b', 'c'];
  test('grabbing a row that is in the list starts at its place; one that is not is refused', () => {
    expect(grab(ids, 'b')).toEqual({ id: 'b', original: ids, current: ids });
    expect(positionOf(grab(ids, 'b') as Grab)).toBe(2);
    expect(grab(ids, 'zz')).toBeNull();
  });
  test('the arrows move one place and stop at the ends', () => {
    let g = grab(ids, 'b') as Grab;
    g = moveGrab(g, -1);
    expect(g.current).toEqual(['b', 'a', 'c']);
    expect(moveGrab(g, -1)).toBe(g);
    g = moveGrab(moveGrab(g, 1), 1);
    expect(g.current).toEqual(['a', 'c', 'b']);
    expect(moveGrab(g, 1)).toBe(g);
    expect(positionOf(g)).toBe(3);
  });
  test('a drop reports the new order, and changed only when it differs from the start', () => {
    const g = moveGrab(grab(ids, 'a') as Grab, 1);
    expect(dropGrab(g)).toEqual({ ids: ['b', 'a', 'c'], changed: true });
    expect(dropGrab(moveGrab(g, -1))).toEqual({ ids, changed: false });
    expect(dropGrab(grab(ids, 'a') as Grab).changed).toBe(false);
  });
  test('Escape gives the order the row started from, however far it had moved', () => {
    const g = moveGrab(moveGrab(grab(ids, 'a') as Grab, 1), 1);
    expect(g.current).toEqual(['b', 'c', 'a']);
    expect(cancelGrab(g)).toEqual(ids);
  });
  test('the words said', () => {
    expect(grabbedText('ម៉ូឌុលមួយ', 2, 5)).toBe('ម៉ូឌុលមួយ grabbed. Position 2 of 5. Use the arrow keys to move, Space to drop, Escape to cancel.');
    expect(movedText('ម៉ូឌុលមួយ', 3, 5)).toBe('ម៉ូឌុលមួយ moved. Position 3 of 5.');
    expect(edgeText('ម៉ូឌុលមួយ', 1, 5)).toBe('ម៉ូឌុលមួយ cannot move further. Position 1 of 5.');
    expect(droppedText('ម៉ូឌុលមួយ', 3, 5)).toBe('ម៉ូឌុលមួយ dropped. Position 3 of 5.');
    expect(cancelledText('ម៉ូឌុលមួយ', 2, 5)).toBe('ម៉ូឌុលមួយ put back. Position 2 of 5.');
  });
});
