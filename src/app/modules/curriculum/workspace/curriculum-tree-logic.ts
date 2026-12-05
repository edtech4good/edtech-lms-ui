/**
 * The Curricula workspace's tree, as plain data and pure functions (no Angular, no imports), so the rules are tested in Node
 * (e2e/smoke/curriculum-tree-logic.spec.ts) and the components stay thin.
 *
 * Input is one curriculum as `GET curriculum/tree/:curriculumid` answers it: the curriculum row with `grades[]`, each grade with
 * `levels[]`, each level with `lessons[]`, every node carrying `state`, `childcount` and its on/off status column, and the
 * curriculum carrying `labels`. Soft-deleted rows come back with `isdeleted: true`.
 */

export type NodeState = 'published' | 'changed' | 'never';
export type Tier = 'curriculum' | 'grade' | 'level' | 'quiz' | 'lesson' | 'add';
type LabelledTier = 'curriculum' | 'grade' | 'level' | 'lesson';

// ---- What the API answers (the parts the workspace reads) --------------------------------------------

export interface ApiLabel {
  en?: { one?: string; other?: string };
  km?: string;
}
export interface ApiLabels {
  labelsresolved?: Partial<Record<LabelledTier, ApiLabel>>;
  hideSingleItemTiers?: boolean;
}
interface ApiRow {
  isdeleted?: boolean | number | string;
  state?: string;
}
export interface ApiLesson extends ApiRow {
  lessonid: string;
  lessonname: string;
  lessonorder?: number;
  lessonstatus?: boolean | number;
}
export interface ApiLevel extends ApiRow {
  levelid: string;
  levelname: string;
  levelorder?: number;
  levelstatus?: boolean | number;
  leveldescription?: string | null;
  points?: number | null;
  quiz_points?: number | null;
  passing_points?: number | null;
  lessons?: ApiLesson[];
  levelquiz?: { questioncount?: number; activequestioncount?: number };
}
export interface ApiGrade extends ApiRow {
  gradeid: string;
  gradename: string;
  gradeorder?: number;
  gradestatus?: boolean | number;
  gradedescription?: string | null;
  points?: number | null;
  passing_points?: number | null;
  levels?: ApiLevel[];
}
export interface ApiCurriculum extends ApiRow {
  curriculumid: string;
  curriculumname: string;
  curriculumdescription?: string | null;
  curriculumstatus?: boolean | number;
  organisationid?: string | null;
  publicationstatus?: 'never' | 'published' | 'withdrawn';
  publishedat?: string | null;
  grades?: ApiGrade[];
  labels?: ApiLabels;
}

// ---- Labels ------------------------------------------------------------------------------------------

export interface TierLabel {
  one: string;
  other: string;
}
export type TierLabels = Record<LabelledTier, TierLabel>;

const FALLBACK: TierLabels = {
  curriculum: { one: 'Curriculum', other: 'Curricula' },
  grade: { one: 'Grade', other: 'Grades' },
  level: { one: 'Level', other: 'Levels' },
  lesson: { one: 'Lesson', other: 'Lessons' },
};

const text = (v: unknown): string => (typeof v === 'string' && v.trim() !== '' ? v.trim() : '');

/** The English label of each tier from `labels.labelsresolved`; a tier with no usable label is Grade, Level or Lesson. */
export function tierLabels(labels: ApiLabels | null | undefined): TierLabels {
  const resolved = labels?.labelsresolved;
  const pick = (tier: LabelledTier): TierLabel => {
    const en = resolved?.[tier]?.en;
    const one = text(en?.one);
    const other = text(en?.other);
    return { one: one || FALLBACK[tier].one, other: other || (one ? one : FALLBACK[tier].other) };
  };
  return { curriculum: pick('curriculum'), grade: pick('grade'), level: pick('level'), lesson: pick('lesson') };
}

/** "6 Lessons", "1 Lesson": the tier's label, in its singular for exactly one. */
export function countText(n: number, label: TierLabel): string {
  return `${n} ${n === 1 ? label.one : label.other}`;
}

/** "1 question", "12 questions". */
export function questionsText(n: number): string {
  return `${n} ${n === 1 ? 'question' : 'questions'}`;
}

// ---- The tree ----------------------------------------------------------------------------------------

export interface TreeNode {
  /** Unique within the tree, and the same after a reload: `cur:<id>`, `grade:<id>`, `level:<id>`, `lesson:<id>`, `quiz:<levelid>`. */
  key: string;
  id: string;
  tier: Tier;
  name: string;
  /** Position among its visible siblings, from 1; 0 for the curriculum. */
  position: number;
  /** The stored order column (`gradeorder`, `levelorder`, `lessonorder`), which a new sibling goes after; absent when the row has none. */
  order?: number;
  state: NodeState;
  /** Switched off: learners do not see it once published. */
  off: boolean;
  /** A module quiz row: how many questions it holds. */
  questions?: number;
  /** Grade and level rows: the stored description, and the points the API worked out and the pass mark set. */
  description?: string;
  points?: number | null;
  passingPoints?: number | null;
  /** Level rows only: the module quiz's own points, and how many of its questions are active (quiz points count only with one). */
  quizPoints?: number | null;
  activeQuestions?: number;
  /** Level rows only: the grade it sits in (kept even when that grade tier is not drawn), its name and its points. */
  gradeId?: string;
  gradeName?: string;
  gradePoints?: number | null;
  /** The curriculum row only: the id of the single grade when the grade tier is not drawn (a later slice needs it). */
  hiddenGradeId?: string;
  parentKey: string | null;
  children: TreeNode[];
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

const numOrUndef = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const isOff = (status: unknown): boolean => status === false || status === 0 || status === '0';

const stateOf = (value: unknown): NodeState => (value === 'published' || value === 'changed' ? value : 'never');

/** A flag as the API may send it: true, 1 or '1' all mean set (the same reading as `isOff`). */
const isSet = (flag: unknown): boolean => flag === true || flag === 1 || flag === '1';

const live = <T extends { isdeleted?: boolean | number | string }>(rows: T[] | undefined): T[] => (rows ?? []).filter((r) => !isSet(r.isdeleted));

/** A stable sort by an order column; rows with no number keep their place after the numbered ones. */
function inOrder<T>(rows: T[], order: (row: T) => number | undefined): T[] {
  return rows
    .map((row, index) => ({ row, index, n: order(row) }))
    .sort((a, b) => {
      const x = typeof a.n === 'number' ? a.n : Number.POSITIVE_INFINITY;
      const y = typeof b.n === 'number' ? b.n : Number.POSITIVE_INFINITY;
      return x === y ? a.index - b.index : x < y ? -1 : 1;
    })
    .map((x) => x.row);
}

/** How many grades the curriculum has that are not deleted. */
export const liveGradeCount = (curriculum: ApiCurriculum): number => live(curriculum.grades).length;

/** True when the grade tier is not drawn: the curriculum's organisation hides single-item tiers and one grade is live. */
export function hidesGradeTier(curriculum: ApiCurriculum): boolean {
  return curriculum.labels?.hideSingleItemTiers === true && liveGradeCount(curriculum) === 1;
}

/**
 * The curriculum as a tree of view nodes: deleted rows left out at every depth (and, with them, whatever hung under them);
 * when the grade tier is hidden, the one grade's levels sit directly under the curriculum; a level with questions in its
 * own quiz gets a quiz row after its lessons.
 */
export function buildTree(curriculum: ApiCurriculum): TreeNode {
  const rootKey = `cur:${curriculum.curriculumid}`;
  const root: TreeNode = {
    key: rootKey,
    id: curriculum.curriculumid,
    tier: 'curriculum',
    name: curriculum.curriculumname,
    position: 0,
    state: stateOf(curriculum.state),
    off: isOff(curriculum.curriculumstatus),
    parentKey: null,
    children: [],
  };

  const lessonNodes = (level: ApiLevel, parent: TreeNode): TreeNode[] => {
    const lessons = inOrder(live(level.lessons), (l) => l.lessonorder).map(
      (lesson, i): TreeNode => ({
        key: `lesson:${lesson.lessonid}`,
        id: lesson.lessonid,
        tier: 'lesson',
        name: lesson.lessonname,
        position: i + 1,
        order: numOrUndef(lesson.lessonorder),
        state: stateOf(lesson.state),
        off: isOff(lesson.lessonstatus),
        parentKey: parent.key,
        children: [],
      }),
    );
    const questions = Number(level.levelquiz?.questioncount ?? 0);
    if (questions > 0) {
      lessons.push({
        key: `quiz:${level.levelid}`,
        id: level.levelid,
        tier: 'quiz',
        name: '',
        position: 0,
        state: stateOf(level.state),
        off: false,
        questions,
        parentKey: parent.key,
        children: [],
      });
    }
    return lessons;
  };

  const levelNodes = (levels: ApiLevel[] | undefined, parent: TreeNode, grade: ApiGrade): TreeNode[] =>
    inOrder(live(levels), (l) => l.levelorder).map((level, i) => {
      const node: TreeNode = {
        key: `level:${level.levelid}`,
        id: level.levelid,
        tier: 'level',
        name: level.levelname,
        position: i + 1,
        order: numOrUndef(level.levelorder),
        state: stateOf(level.state),
        off: isOff(level.levelstatus),
        description: level.leveldescription ?? '',
        points: num(level.points),
        passingPoints: num(level.passing_points),
        quizPoints: num(level.quiz_points),
        activeQuestions: Number(level.levelquiz?.activequestioncount ?? 0) || 0,
        gradeId: grade.gradeid,
        gradeName: grade.gradename,
        gradePoints: num(grade.points),
        parentKey: parent.key,
        children: [],
      };
      node.children = lessonNodes(level, node);
      return node;
    });

  const grades = inOrder(live(curriculum.grades), (g) => g.gradeorder);
  if (hidesGradeTier(curriculum)) {
    root.hiddenGradeId = grades[0].gradeid;
    root.children = levelNodes(grades[0].levels, root, grades[0]);
  } else {
    root.children = grades.map((grade, i) => {
      const node: TreeNode = {
        key: `grade:${grade.gradeid}`,
        id: grade.gradeid,
        tier: 'grade',
        name: grade.gradename,
        position: i + 1,
        order: numOrUndef(grade.gradeorder),
        state: stateOf(grade.state),
        off: isOff(grade.gradestatus),
        description: grade.gradedescription ?? '',
        points: num(grade.points),
        passingPoints: num(grade.passing_points),
        parentKey: root.key,
        children: [],
      };
      node.children = levelNodes(grade.levels, node, grade);
      return node;
    });
  }
  return root;
}

/**
 * A copy of the tree with an "Add" row as the last child of each parent in `adders` (parent key → the row's words, such as
 * "+ Add module"); under a module it goes before the quiz row. Add rows are plain nodes of the tier `add`, so rows, keys and the
 * roving focus treat them like any other, and `visibleRows` leaves them out while a filter is applied.
 */
export function withAddRows(root: TreeNode, adders: ReadonlyMap<string, string>): TreeNode {
  const copy = (node: TreeNode): TreeNode => {
    const kids = node.children.map(copy);
    const words = adders.get(node.key);
    if (words !== undefined) {
      const add: TreeNode = { key: `add:${node.key}`, id: node.id, tier: 'add', name: words, position: 0, state: 'never', off: false, parentKey: node.key, children: [] };
      const quiz = kids.findIndex((k) => k.tier === 'quiz');
      kids.splice(quiz < 0 ? kids.length : quiz, 0, add);
    }
    return { ...node, children: kids };
  };
  return copy(root);
}

/** The text of a row (a quiz row has no stored name): a quiz row is "<level label, one> quiz". */
export function nodeName(node: TreeNode, labels: TierLabels): string {
  return node.tier === 'quiz' ? `${labels.level.one} quiz` : node.name;
}

/** What a row says under its name: a quiz row's question count; nothing else. */
export function nodeMeta(node: TreeNode): string {
  return node.tier === 'quiz' ? questionsText(node.questions ?? 0) : '';
}

/** The words for a state. */
export function stateWords(state: NodeState): string {
  return state === 'published' ? 'Published' : state === 'changed' ? 'Changed since publish' : 'Never published';
}

/** What a child of a node holds, in words: a grade "2 Levels"; a level "3 Lessons" or "3 Lessons + Module quiz". */
export function childSummary(node: TreeNode, labels: TierLabels): string {
  if (node.tier === 'grade') return countText(node.children.length, labels.level);
  if (node.tier === 'level') {
    const lessons = node.children.filter((c) => c.tier === 'lesson').length;
    const quiz = node.children.some((c) => c.tier === 'quiz');
    return countText(lessons, labels.lesson) + (quiz ? ` + ${labels.level.one} quiz` : '');
  }
  return '';
}

/** The old edit screen a node opens; null for the curriculum, which stays selected. */
export function activationRoute(node: TreeNode): string[] | null {
  switch (node.tier) {
    case 'grade':
      return ['/grade', 'update', node.id];
    case 'level':
      return ['/level', 'update', node.id];
    case 'quiz':
      return ['/level', 'quiz', node.id];
    case 'lesson':
      return ['/lesson', 'update', node.id];
    default:
      return null;
  }
}

/** One letter for the curriculum's tile: the first grapheme cluster of its name (a Khmer cluster stays whole). */
export function initialsOf(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') return '';
  const Segmenter = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Segmenter) {
    for (const part of new Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed)) return part.segment.toUpperCase();
  }
  return (Array.from(trimmed)[0] ?? '').toUpperCase();
}

// ---- Rows on screen: expansion and the filter --------------------------------------------------------

export interface ViewRow {
  node: TreeNode;
  /** `aria-level`: the curriculum is 1. */
  level: number;
  hasChildren: boolean;
  expanded: boolean;
  /** False while a filter is applied: the rows shown are the matches and the ways to them. */
  toggleable: boolean;
  /** Among the rows that share its parent. */
  setSize: number;
  posInSet: number;
}

/** Every key that has children: the default is that all of them are expanded. */
export function allExpandable(root: TreeNode): Set<string> {
  const keys = new Set<string>();
  const walk = (n: TreeNode) => {
    if (n.children.length > 0) keys.add(n.key);
    n.children.forEach(walk);
  };
  walk(root);
  return keys;
}

/** "Collapse all": the curriculum stays open and shows its children; everything under them is closed. */
export function collapseAll(root: TreeNode): Set<string> {
  return root.children.length > 0 ? new Set([root.key]) : new Set();
}

/** Case-insensitive substring on the name, both sides in NFC (so a decomposed é matches é). Khmer has no case: substring as written. */
export function matches(name: string, filter: string): boolean {
  const needle = filter.trim().normalize('NFC').toLowerCase();
  return needle !== '' && name.normalize('NFC').toLowerCase().includes(needle);
}

/**
 * The rows to draw. With no filter: the tree as far as `expanded` opens it. With a filter: the rows whose name matches and the
 * rows above them (all of those open); a match is drawn without its own unmatched children.
 */
export function visibleRows(root: TreeNode, expanded: ReadonlySet<string>, filter: string, labels: TierLabels): ViewRow[] {
  const rows: ViewRow[] = [];
  const needle = filter.trim();
  if (needle === '') {
    const walk = (node: TreeNode, level: number, posInSet: number, setSize: number) => {
      const open = node.children.length > 0 && expanded.has(node.key);
      rows.push({ node, level, hasChildren: node.children.length > 0, expanded: open, toggleable: true, setSize, posInSet });
      if (open) node.children.forEach((c, i) => walk(c, level + 1, i + 1, node.children.length));
    };
    walk(root, 1, 1, 1);
    return rows;
  }
  // keep: the node matches or something under it does
  const keeps = new Map<string, boolean>();
  const keep = (node: TreeNode): boolean => {
    const below = node.children.map(keep).some(Boolean);
    const yes = (node.tier !== 'add' && matches(nodeName(node, labels), needle)) || below;
    keeps.set(node.key, yes);
    return yes;
  };
  keep(root);
  const walk = (node: TreeNode, level: number, posInSet: number, setSize: number) => {
    const kids = node.children.filter((c) => keeps.get(c.key));
    rows.push({ node, level, hasChildren: kids.length > 0, expanded: kids.length > 0, toggleable: false, setSize, posInSet });
    kids.forEach((c, i) => walk(c, level + 1, i + 1, kids.length));
  };
  if (keeps.get(root.key)) walk(root, 1, 1, 1);
  return rows;
}

// ---- Keyboard (the WAI-ARIA tree pattern) -----------------------------------------------------------

export type TreeKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' | 'Enter';

export interface KeyResult {
  /** The row that holds the roving tab stop afterwards. */
  focus: string;
  /** The set of expanded keys afterwards. */
  expanded: Set<string>;
  /** Enter was pressed on `focus`. */
  activate: boolean;
}

/**
 * What a key does on the row `focus`: Up and Down move by row; Right opens a closed row and, on an open one, moves to its
 * first child; Left closes an open row and, on a closed one, moves to its parent; Home and End go to the first and last
 * row; Enter activates. A key that does nothing returns the state unchanged.
 */
export function keyMove(rows: ViewRow[], focus: string, key: TreeKey, expanded: ReadonlySet<string>): KeyResult {
  const next = new Set(expanded);
  const same: KeyResult = { focus, expanded: next, activate: false };
  const at = rows.findIndex((r) => r.node.key === focus);
  if (at < 0 || rows.length === 0) return rows.length > 0 ? { focus: rows[0].node.key, expanded: next, activate: false } : same;
  const row = rows[at];
  switch (key) {
    case 'ArrowDown':
      return { ...same, focus: rows[Math.min(at + 1, rows.length - 1)].node.key };
    case 'ArrowUp':
      return { ...same, focus: rows[Math.max(at - 1, 0)].node.key };
    case 'Home':
      return { ...same, focus: rows[0].node.key };
    case 'End':
      return { ...same, focus: rows[rows.length - 1].node.key };
    case 'ArrowRight':
      if (row.hasChildren && !row.expanded && row.toggleable) {
        next.add(row.node.key);
        return same;
      }
      if (row.hasChildren && row.expanded && at + 1 < rows.length) return { ...same, focus: rows[at + 1].node.key };
      return same;
    case 'ArrowLeft':
      if (row.hasChildren && row.expanded && row.toggleable) {
        next.delete(row.node.key);
        return same;
      }
      if (row.node.parentKey !== null && rows.some((r) => r.node.key === row.node.parentKey)) return { ...same, focus: row.node.parentKey };
      return same;
    case 'Enter':
      return { ...same, activate: true };
    default:
      return same;
  }
}
