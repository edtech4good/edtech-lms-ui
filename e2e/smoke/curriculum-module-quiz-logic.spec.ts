import { expect, test } from '@playwright/test';
import {
  ApiModuleQuizContent,
  chipOf,
  lessonValueOf,
  moduleGroup,
  noneSwitchedOn,
  pointsNote,
  quizEyebrow,
  quizTitle,
  ruleText,
} from '../../src/app/modules/curriculum/workspace/curriculum-module-quiz-logic';
import { buildTree, withAddRows } from '../../src/app/modules/curriculum/workspace/curriculum-tree-logic';
import { isSelectable, resolveSelection } from '../../src/app/modules/curriculum/workspace/curriculum-node-logic';
import { reorderIds } from '../../src/app/modules/curriculum/workspace/curriculum-question-logic';

/** The module quiz page's pure rules: the node, the chip, the reorder list and the notes. Names are invented, in Khmer. */
const MODULE = 'ម៉ូឌុលមួយ';
const LESSONS = [
  { lessonid: 'a1', lessonname: 'មេរៀនមួយ' },
  { lessonid: 'a2', lessonname: 'មេរៀនពីរ' },
];
const q = (id: string, over: Record<string, unknown> = {}) => ({
  id: `l${id}`, questionid: `q${id}`, status: true, order: Number(id), questionidentifier: `សំណួរ-${id}`, questiontext: `តើអ្វី ${id}?`, templatetypeid: 1, questionstatus: true, isdeleted: false, lesson: null, ...over,
});
const content = (questions: unknown[]): ApiModuleQuizContent => ({ levelid: 'm1', levelname: MODULE, curriculumname: 'ការថែទាំ', quiz_points: 100, questions: questions as never, lessons: LESSONS });

test.describe('the quiz node in the tree', () => {
  const curriculum = (questioncount: number) =>
    ({ curriculumid: 'c1', curriculumname: 'ការថែទាំ', grades: [{ gradeid: 'g1', gradename: 'ថ្នាក់', gradeorder: 1, levels: [{ levelid: 'm1', levelname: MODULE, levelorder: 1, levelquiz: { questioncount }, lessons: [{ lessonid: 's1', lessonname: 'មេរៀន', lessonorder: 1 }] }] }] }) as never;

  test('a module with 0 questions still has its quiz node, selectable, after its lessons and before the Add row', () => {
    const root = buildTree(curriculum(0));
    const level = root.children[0].children[0];
    expect(level.children.map((c) => c.key)).toEqual(['lesson:s1', 'quiz:m1']);
    expect(isSelectable(level.children[1])).toBe(true);
    expect(resolveSelection(root, 'quiz:m1')).toBe('quiz:m1');
    const withAdd = withAddRows(root, new Map([['level:m1', '+ Add lesson']]));
    expect(withAdd.children[0].children[0].children.map((c) => c.key)).toEqual(['lesson:s1', 'quiz:m1', 'add:level:m1']);
  });
  test('its title and breadcrumb name are the module name and "quiz"', () => {
    const root = buildTree(curriculum(3));
    expect(root.children[0].children[0].children[1].name).toBe(`${MODULE} quiz`);
    expect(quizTitle(MODULE)).toBe(`${MODULE} quiz`);
    expect(quizEyebrow('Module two')).toBe('QUIZ FOR MODULE TWO');
  });
});

test.describe('the chip', () => {
  const rowOf = (lesson: { id: string; name: string } | null) => ({ identifier: 'សំណួរ-1', name: 'តើអ្វី 1?', lesson });
  test('offers Not set then the lessons of the module; unset is the warning style with value empty', () => {
    const chip = chipOf(rowOf(null), LESSONS);
    expect(chip.options.map((o) => o.label)).toEqual(['Not set', 'មេរៀនមួយ', 'មេរៀនពីរ']);
    expect(chip.options.map((o) => o.value)).toEqual(['', 'a1', 'a2']);
    expect(chip.value).toBe('');
    expect(chip.warn).toBe(true);
    expect(chip.text).toBe('From lesson: not set');
    expect(chip.label).toBe('From lesson for សំណួរ-1');
  });
  test('a tie to a lesson of the module is plain; a tie to another module is shown as the current value with a warning', () => {
    const own = chipOf(rowOf({ id: 'a2', name: 'មេរៀនពីរ' }), LESSONS);
    expect(own.warn).toBe(false);
    expect(own.value).toBe('a2');
    expect(own.text).toBe('From lesson: មេរៀនពីរ');
    const other = chipOf(rowOf({ id: 'z9', name: 'មេរៀនផ្សេង' }), LESSONS);
    expect(other.warn).toBe(true);
    expect(other.note).toBe("not in this module's lessons");
    expect(other.text).toBe("From lesson: មេរៀនផ្សេង · not in this module's lessons");
    expect(other.value).toBe('z9');
    expect(other.options.map((o) => o.value)).toEqual(['', 'a1', 'a2', 'z9']);
    expect(other.options[3].label).toBe("មេរៀនផ្សេង · not in this module's lessons");
  });
  test('Not set sends null; a lesson sends its id', () => {
    expect(lessonValueOf('')).toBeNull();
    expect(lessonValueOf('a1')).toBe('a1');
  });
});

test.describe('the question rows', () => {
  test('the reorder list holds every link in order, switched-off ones included', () => {
    const g = moduleGroup(content([q('1'), q('2', { status: false }), q('3', { isdeleted: true })]));
    expect(reorderIds(g.rows)).toEqual(['l1', 'l2', 'l3']);
    expect(g.id).toBe('m1');
  });
  test('a tie shows on its row; a missing one is null', () => {
    const g = moduleGroup(content([q('1', { lesson: { lessonid: 'a1', lessonname: 'មេរៀនមួយ' } }), q('2')]));
    expect(g.rows.map((r) => r.lesson)).toEqual([{ id: 'a1', name: 'មេរៀនមួយ' }, null]);
  });
  test('"none switched on" holds for no rows and for all rows off, not when one link is on', () => {
    expect(noneSwitchedOn(moduleGroup(content([])).rows)).toBe(true);
    expect(noneSwitchedOn(moduleGroup(content([q('1', { status: false })])).rows)).toBe(true);
    expect(noneSwitchedOn(moduleGroup(content([q('1', { status: false }), q('2')])).rows)).toBe(false);
    expect(moduleGroup(content([q('1', { status: false })])).empty).toBe(true);
  });
});

test.describe('the rule box', () => {
  test('says the pass mark, the server and the curriculum; the points are an addition', () => {
    expect(ruleText('ការថែទាំ')).toBe('Pass mark 80%. Marked by the server. Counts toward the ការថែទាំ certificate.');
    expect(pointsNote(100)).toBe('· 100 points');
    expect(pointsNote(1)).toBe('· 1 point');
    expect(pointsNote(null)).toBe('');
  });
});
