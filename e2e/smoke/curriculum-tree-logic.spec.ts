import { expect, test } from '@playwright/test';
import {
  ApiCurriculum,
  TreeNode,
  TierLabels,
  activationRoute,
  allExpandable,
  buildTree,
  childSummary,
  collapseAll,
  countText,
  hidesGradeTier,
  initialsOf,
  keyMove,
  matches,
  nodeMeta,
  nodeName,
  tierLabels,
  visibleRows,
} from '../../src/app/modules/curriculum/workspace/curriculum-tree-logic';

/**
 * The Curricula workspace's tree rules (curriculum-tree-logic.ts), in Node. The tree in a browser, against mocked answers, is
 * in curriculum-workspace.spec.ts. Names are invented and in Khmer.
 */
const lesson = (id: string, name: string, order: number, extra: Record<string, unknown> = {}) => ({ lessonid: id, lessonname: name, lessonorder: order, ...extra });
const level = (id: string, name: string, order: number, lessons: ReturnType<typeof lesson>[], extra: Record<string, unknown> = {}) => ({
  levelid: id,
  levelname: name,
  levelorder: order,
  lessons,
  ...extra,
});
const grade = (id: string, name: string, order: number, levels: ReturnType<typeof level>[], extra: Record<string, unknown> = {}) => ({
  gradeid: id,
  gradename: name,
  gradeorder: order,
  levels,
  ...extra,
});
const KM_LABELS = { labelsresolved: { grade: { en: { one: 'Track', other: 'Tracks' } }, level: { en: { one: 'Module', other: 'Modules' } }, lesson: { en: { one: 'Lesson', other: 'Lessons' } } } };

function curriculum(over: Partial<ApiCurriculum> = {}): ApiCurriculum {
  return {
    curriculumid: 'c1',
    curriculumname: 'ការថែទាំអតិថិជន',
    labels: KM_LABELS,
    grades: [
      grade('g1', 'កម្មវិធីទីមួយ', 1, [
        level('l1', 'ម៉ូឌុលមួយ', 1, [lesson('s1', 'មេរៀនទីមួយ', 1), lesson('s2', 'មេរៀនទីពីរ', 2)], { levelquiz: { questioncount: 3, activequestioncount: 3 } }),
        level('l2', 'ម៉ូឌុលពីរ', 2, [lesson('s3', 'មេរៀនទីបី', 1)]),
      ]),
    ],
    ...over,
  } as ApiCurriculum;
}
const keysOf = (n: TreeNode): string[] => [n.key, ...n.children.flatMap(keysOf)];
const labelsOf = (c: ApiCurriculum): TierLabels => tierLabels(c.labels);

test.describe('buildTree', () => {
  test('lists curriculum, grades, levels, lessons in sibling order, with a quiz row last under every level', async () => {
    const c = curriculum({ labels: { hideSingleItemTiers: false, ...KM_LABELS } });
    // shuffle the input: the order columns decide, not the array
    c.grades![0].levels!.reverse();
    c.grades![0].levels![1].lessons!.reverse();
    expect(keysOf(buildTree(c))).toEqual(['cur:c1', 'grade:g1', 'level:l1', 'lesson:s1', 'lesson:s2', 'quiz:l1', 'level:l2', 'lesson:s3', 'quiz:l2']);
  });

  test('leaves out a deleted row at every depth, and what hangs under it', async () => {
    const c = curriculum({ labels: { hideSingleItemTiers: false, ...KM_LABELS } });
    c.grades!.push(grade('g2', 'កម្មវិធីលុប', 2, [level('l9', 'ម៉ូឌុលក្រោមលុប', 1, [lesson('s9', 'មេរៀន', 1)])], { isdeleted: true }));
    c.grades![0].levels!.push(level('l3', 'ម៉ូឌុលលុប', 3, [lesson('s8', 'មេរៀន', 1)], { isdeleted: true }));
    c.grades![0].levels![0].lessons!.push(lesson('s7', 'មេរៀនលុប', 3, { isdeleted: true }));
    const keys = keysOf(buildTree(c));
    for (const gone of ['grade:g2', 'level:l9', 'lesson:s9', 'level:l3', 'lesson:s8', 'lesson:s7']) expect(keys).not.toContain(gone);
    expect(keys).toEqual(['cur:c1', 'grade:g1', 'level:l1', 'lesson:s1', 'lesson:s2', 'quiz:l1', 'level:l2', 'lesson:s3', 'quiz:l2']);
  });

  test('a row deleted as 1 or "1" is left out like one deleted as true', async () => {
    const c = curriculum({ labels: { hideSingleItemTiers: false, ...KM_LABELS } });
    c.grades![0].levels![0].lessons![0].isdeleted = 1;
    c.grades![0].levels![1].isdeleted = '1';
    c.grades!.push(grade('g2', 'កម្មវិធីលុប', 2, [], { isdeleted: 1 }));
    expect(keysOf(buildTree(c))).toEqual(['cur:c1', 'grade:g1', 'level:l1', 'lesson:s2', 'quiz:l1']);
    // 0 and '0' are not deleted
    c.grades![0].levels![1].isdeleted = 0;
    expect(keysOf(buildTree(c))).toContain('level:l2');
  });

  test('a deleted level with questions in its quiz draws no quiz row', async () => {
    const c = curriculum({ labels: { hideSingleItemTiers: false, ...KM_LABELS } });
    c.grades![0].levels![0].isdeleted = true;
    expect(keysOf(buildTree(c))).not.toContain('quiz:l1');
  });

  test('hides the grade when single tiers are hidden and exactly one grade is live: its levels sit under the curriculum', async () => {
    const c = curriculum({ labels: { hideSingleItemTiers: true, ...KM_LABELS } });
    expect(hidesGradeTier(c)).toBe(true);
    const root = buildTree(c);
    expect(keysOf(root)).toEqual(['cur:c1', 'level:l1', 'lesson:s1', 'lesson:s2', 'quiz:l1', 'level:l2', 'lesson:s3', 'quiz:l2']);
    expect(root.children.map((n) => n.parentKey)).toEqual(['cur:c1', 'cur:c1']);
  });

  test('keeps the grade when single tiers are not hidden', async () => {
    for (const labels of [{ hideSingleItemTiers: false, ...KM_LABELS }, KM_LABELS, undefined]) {
      const c = curriculum({ labels });
      expect(hidesGradeTier(c)).toBe(false);
      expect(buildTree(c).children.map((n) => n.key)).toEqual(['grade:g1']);
    }
  });

  test('keeps both grades when there are two, even with single tiers hidden', async () => {
    const c = curriculum({ labels: { hideSingleItemTiers: true, ...KM_LABELS } });
    c.grades!.push(grade('g2', 'កម្មវិធីទីពីរ', 2, [level('l4', 'ម៉ូឌុលបួន', 1, [])]));
    expect(hidesGradeTier(c)).toBe(false);
    expect(buildTree(c).children.map((n) => n.key)).toEqual(['grade:g1', 'grade:g2']);
  });

  test('counts only live grades for the single-grade rule: one live and one deleted is a single grade', async () => {
    const c = curriculum({ labels: { hideSingleItemTiers: true, ...KM_LABELS } });
    c.grades!.push(grade('g2', 'កម្មវិធីលុប', 2, [], { isdeleted: true }));
    expect(hidesGradeTier(c)).toBe(true);
    expect(buildTree(c).children.map((n) => n.key)).toEqual(['level:l1', 'level:l2']);
  });

  test('every module has a quiz row, last, for 1 or more questions and for 0 or none', async () => {
    const c = curriculum();
    const levels = c.grades![0].levels!;
    levels[1].levelquiz = { questioncount: 1, activequestioncount: 0 };
    expect(keysOf(buildTree(c))).toContain('quiz:l2');
    levels[0].levelquiz = { questioncount: 0, activequestioncount: 0 };
    levels[1].levelquiz = undefined;
    const root = buildTree(c);
    const keys = keysOf(root);
    expect(keys).toContain('quiz:l1');
    expect(keys).toContain('quiz:l2');
    const l1 = root.children[0].children[0];
    const last = l1.children[l1.children.length - 1];
    expect(last.key).toBe('quiz:l1');
    expect(last.questions).toBe(0);
    expect(last.name).toBe('ម៉ូឌុលមួយ quiz');
  });

  test('carries state (defaulting to never) and the on/off column', async () => {
    const c = curriculum();
    const g = c.grades![0];
    g.state = 'published';
    g.levels![0].state = 'changed';
    g.levels![0].lessons![0].lessonstatus = false;
    g.levels![0].lessons![1].lessonstatus = 0;
    g.levels![0].lessons![1].state = 'surprise';
    const all = new Map<string, TreeNode>();
    const walk = (n: TreeNode) => (all.set(n.key, n), n.children.forEach(walk));
    walk(buildTree(c));
    expect(all.get('grade:g1')!.state).toBe('published');
    expect(all.get('level:l1')!.state).toBe('changed');
    expect(all.get('level:l2')!.state).toBe('never');
    expect(all.get('lesson:s1')!.off).toBe(true);
    expect(all.get('lesson:s2')!.off).toBe(true);
    expect(all.get('lesson:s2')!.state).toBe('never');
    expect(all.get('lesson:s3')!.off).toBe(false);
  });
});

test.describe('labels', () => {
  test('come from labelsresolved, and fall back to Grade, Level and Lesson', async () => {
    const l = tierLabels(KM_LABELS);
    expect(l.grade).toEqual({ one: 'Track', other: 'Tracks' });
    expect(l.level).toEqual({ one: 'Module', other: 'Modules' });
    for (const none of [undefined, null, {}, { labelsresolved: {} }, { labelsresolved: { level: { en: { one: ' ', other: '' } } } }]) {
      const f = tierLabels(none);
      expect(f.grade).toEqual({ one: 'Grade', other: 'Grades' });
      expect(f.level).toEqual({ one: 'Level', other: 'Levels' });
      expect(f.lesson).toEqual({ one: 'Lesson', other: 'Lessons' });
    }
  });

  test('a half-given label uses the one it has for the other', async () => {
    expect(tierLabels({ labelsresolved: { level: { en: { one: 'Module' } } } }).level).toEqual({ one: 'Module', other: 'Module' });
  });

  test('the quiz row is named from the module name, and counts use the singular for exactly one', async () => {
    const root = buildTree(curriculum());
    const quiz = root.children[0].children[0].children.find((n) => n.tier === 'quiz')!;
    expect(nodeName(quiz, labelsOf(curriculum()))).toBe('ម៉ូឌុលមួយ quiz');
    expect(nodeName(quiz, tierLabels(undefined))).toBe('ម៉ូឌុលមួយ quiz');
    expect(nodeMeta(quiz)).toBe('3 questions');
    expect(nodeMeta({ ...quiz, questions: 1 })).toBe('1 question');
    expect(countText(1, { one: 'Lesson', other: 'Lessons' })).toBe('1 Lesson');
    expect(countText(0, { one: 'Lesson', other: 'Lessons' })).toBe('0 Lessons');
  });

  test('child summaries: a grade counts levels, a level counts lessons and adds the quiz', async () => {
    const c = curriculum();
    const labels = labelsOf(c);
    const g = buildTree(c).children[0];
    expect(childSummary(g, labels)).toBe('2 Modules');
    expect(childSummary(g.children[0], labels)).toBe('2 Lessons + Module quiz');
    expect(childSummary(g.children[1], labels)).toBe('1 Lesson + Module quiz');
  });
});

test.describe('activation and tiles', () => {
  test('no node opens another screen: the curriculum, grades, modules, lessons and the quiz row are all selected', async () => {
    const root = buildTree(curriculum());
    const g = root.children[0];
    const l = g.children[0];
    expect(activationRoute(root)).toBeNull();
    expect(activationRoute(g)).toBeNull();
    expect(activationRoute(l)).toBeNull();
    expect(activationRoute(l.children[0])).toBeNull();
    expect(activationRoute(l.children[2])).toBeNull();
  });

  test('the initial is the first grapheme of the name, a Khmer cluster kept whole', async () => {
    expect(initialsOf('Customer care basics')).toBe('C');
    expect(initialsOf('leadership')).toBe('L');
    expect(initialsOf('  ')).toBe('');
    // base consonant, subscript and vowel stay together, not cut to a bare consonant
    expect(initialsOf('ស្រីមុំ ថ្មី')).toBe('ស្រី');
  });
});

test.describe('filter, expansion', () => {
  const c = curriculum({ labels: { hideSingleItemTiers: false, ...KM_LABELS } });
  const root = buildTree(c);
  const labels = labelsOf(c);
  const keys = (rows: { node: TreeNode }[]) => rows.map((r) => r.node.key);

  test('with everything expanded every row shows; levels count from 1', async () => {
    const rows = visibleRows(root, allExpandable(root), '', labels);
    expect(keys(rows)).toEqual(keysOf(root));
    expect(rows.map((r) => r.level)).toEqual([1, 2, 3, 4, 4, 4, 3, 4, 4]);
    expect(rows[1].expanded).toBe(true);
    expect(rows[3].hasChildren).toBe(false);
  });

  test('collapse all keeps the curriculum open to its children and closes everything below', async () => {
    const rows = visibleRows(root, collapseAll(root), '', labels);
    expect(keys(rows)).toEqual(['cur:c1', 'grade:g1']);
    expect(rows[1].expanded).toBe(false);
    expect(rows[1].hasChildren).toBe(true);
    expect(collapseAll(buildTree(curriculum({ grades: [] }))).size).toBe(0);
  });

  test('a filter matches case-insensitively by substring', async () => {
    const latin = curriculum({ labels: { hideSingleItemTiers: false, ...KM_LABELS } });
    latin.grades![0].levels![0].lessons![0].lessonname = 'Giving Feedback';
    const r = buildTree(latin);
    expect(matches('Giving Feedback', 'feedBACK')).toBe(true);
    expect(matches('Giving Feedback', ' ')).toBe(false);
    expect(keys(visibleRows(r, new Set(), 'feedback', labelsOf(latin)))).toEqual(['cur:c1', 'grade:g1', 'level:l1', 'lesson:s1']);
  });

  test('the filter compares in NFC: a decomposed Latin name matches a composed query and the other way round', async () => {
    const decomposed = 'Cafe\u0301 service'; // e + combining acute
    const composed = 'Caf\u00e9';
    expect(matches(decomposed, composed)).toBe(true);
    expect(matches('Caf\u00e9 service', 'Cafe\u0301')).toBe(true);
    expect(matches(decomposed, 'CAFÉ')).toBe(true);
    expect(matches(decomposed, 'cafe ')).toBe(false);
  });

  test('a Khmer filter matches by substring and shows the match with its ancestors open, even when collapsed', async () => {
    const rows = visibleRows(root, collapseAll(root), 'ទីពីរ', labels);
    expect(keys(rows)).toEqual(['cur:c1', 'grade:g1', 'level:l1', 'lesson:s2']);
    expect(rows.slice(0, 3).every((r) => r.expanded && r.hasChildren && !r.toggleable)).toBe(true);
    expect(rows[3].hasChildren).toBe(false);
    // a substring from the middle of a name
    expect(keys(visibleRows(root, new Set(), 'មេរៀនទី', labels)).filter((k) => k.startsWith('lesson'))).toEqual(['lesson:s1', 'lesson:s2', 'lesson:s3']);
  });

  test('the quiz row is found by its words, and a filter with no match leaves no rows', async () => {
    expect(keys(visibleRows(root, new Set(), 'ម៉ូឌុលមួយ quiz', labels))).toEqual(['cur:c1', 'grade:g1', 'level:l1', 'quiz:l1']);
    expect(visibleRows(root, new Set(), 'zzz', labels)).toEqual([]);
  });
});

test.describe('keys', () => {
  const c = curriculum({ labels: { hideSingleItemTiers: false, ...KM_LABELS } });
  const root = buildTree(c);
  const labels = labelsOf(c);
  const rowsFor = (open: Set<string>) => visibleRows(root, open, '', labels);
  const all = allExpandable(root);

  test('Down and Up move one row and stop at the ends', async () => {
    const rows = rowsFor(all);
    expect(keyMove(rows, 'cur:c1', 'ArrowDown', all).focus).toBe('grade:g1');
    expect(keyMove(rows, 'grade:g1', 'ArrowUp', all).focus).toBe('cur:c1');
    expect(keyMove(rows, 'cur:c1', 'ArrowUp', all).focus).toBe('cur:c1');
    const last = rows[rows.length - 1].node.key;
    expect(keyMove(rows, last, 'ArrowDown', all).focus).toBe(last);
  });

  test('Home and End go to the first and last row', async () => {
    const rows = rowsFor(all);
    expect(keyMove(rows, 'level:l1', 'Home', all).focus).toBe('cur:c1');
    expect(keyMove(rows, 'level:l1', 'End', all).focus).toBe('quiz:l2');
  });

  test('Right opens a closed row, then moves to its first child; on a leaf it does nothing', async () => {
    const closed = collapseAll(root);
    const rows = rowsFor(closed);
    const opened = keyMove(rows, 'grade:g1', 'ArrowRight', closed);
    expect(opened.focus).toBe('grade:g1');
    expect(opened.expanded.has('grade:g1')).toBe(true);
    const rows2 = rowsFor(opened.expanded);
    expect(keyMove(rows2, 'grade:g1', 'ArrowRight', opened.expanded).focus).toBe('level:l1');
    const rowsAll = rowsFor(all);
    const leaf = keyMove(rowsAll, 'lesson:s1', 'ArrowRight', all);
    expect(leaf.focus).toBe('lesson:s1');
    expect([...leaf.expanded].sort()).toEqual([...all].sort());
  });

  test('Left closes an open row, then moves to its parent; on the curriculum it closes then stays', async () => {
    const rows = rowsFor(all);
    const closed = keyMove(rows, 'level:l1', 'ArrowLeft', all);
    expect(closed.focus).toBe('level:l1');
    expect(closed.expanded.has('level:l1')).toBe(false);
    const rows2 = rowsFor(closed.expanded);
    expect(keyMove(rows2, 'level:l1', 'ArrowLeft', closed.expanded).focus).toBe('grade:g1');
    expect(keyMove(rows, 'lesson:s1', 'ArrowLeft', all).focus).toBe('level:l1');
    const top = keyMove(rows, 'cur:c1', 'ArrowLeft', all);
    expect(top.expanded.has('cur:c1')).toBe(false);
    expect(keyMove(rowsFor(top.expanded), 'cur:c1', 'ArrowLeft', top.expanded).focus).toBe('cur:c1');
  });

  test('Enter activates the focused row and changes nothing else', async () => {
    const rows = rowsFor(all);
    const r = keyMove(rows, 'lesson:s2', 'Enter', all);
    expect(r).toMatchObject({ focus: 'lesson:s2', activate: true });
    expect(keyMove(rows, 'lesson:s2', 'ArrowDown', all).activate).toBe(false);
  });

  test('with a filter on, rows do not open or close, but Left and Right still move between a row and its child or parent', async () => {
    const rows = visibleRows(root, all, 'ទីពីរ', labels);
    expect(keyMove(rows, 'grade:g1', 'ArrowLeft', all).focus).toBe('cur:c1');
    expect(keyMove(rows, 'grade:g1', 'ArrowRight', all).focus).toBe('level:l1');
    expect(keyMove(rows, 'lesson:s2', 'ArrowLeft', all).focus).toBe('level:l1');
  });

  test('a focus that is no longer a row goes to the first row', async () => {
    expect(keyMove(rowsFor(all), 'gone', 'ArrowDown', all).focus).toBe('cur:c1');
  });
});
