import { formatPoints } from '../../../shared/curriculum/module-switch';
import { SPECIAL_CHARACTERS } from './curriculum-settings-logic';
import { TreeNode } from './curriculum-tree-logic';

/**
 * The Curricula workspace's grade and module nodes as plain functions (no Angular): which node is selected, the path to it
 * for the breadcrumb, what a save sends, the checks made before it, and the words of the grade's visibility switch. Tested in
 * Node (e2e/smoke/curriculum-node-logic.spec.ts); the components stay thin.
 */

// ---- Selection -----------------------------------------------------------------------------------------

/** The query parameter that names the selected node: `?node=grade:<id>` or `?node=level:<id>`; absent means the curriculum. */
export const NODE_PARAM = 'node';

/** Tiers that can be selected in this slice. Lessons and quiz rows still open their own screens. */
const SELECTABLE = new Set(['curriculum', 'grade', 'level']);

export const isSelectable = (node: TreeNode): boolean => SELECTABLE.has(node.tier);

export function findNode(root: TreeNode, key: string): TreeNode | null {
  if (root.key === key) return root;
  for (const child of root.children) {
    const hit = findNode(child, key);
    if (hit) return hit;
  }
  return null;
}

/**
 * The key of the node a `?node=` value selects. An absent, unknown, deleted or not-selectable value (a lesson, a hand-edited
 * string) selects the curriculum, with no error: a link to a node that has since gone still opens the page.
 */
export function resolveSelection(root: TreeNode, param: string | null | undefined): string {
  if (typeof param !== 'string' || param === '') return root.key;
  const hit = findNode(root, param);
  return hit && isSelectable(hit) && hit.tier !== 'curriculum' ? hit.key : root.key;
}

/** What `?node=` holds for a node: nothing for the curriculum. */
export const paramFor = (root: TreeNode, key: string): string | null => (key === root.key ? null : key);

/** The nodes from the curriculum down to the one with `key` (the hidden grade is never in the tree, so never in the path). */
export function pathTo(root: TreeNode, key: string): TreeNode[] {
  const walk = (node: TreeNode, trail: TreeNode[]): TreeNode[] | null => {
    const next = [...trail, node];
    if (node.key === key) return next;
    for (const child of node.children) {
      const hit = walk(child, next);
      if (hit) return hit;
    }
    return null;
  };
  return walk(root, []) ?? [root];
}

export interface NodeCrumb {
  label: string;
  /** `?node=` value the crumb links to; null links to the curriculum; undefined means no link (the last crumb). */
  node?: string | null;
  /** Links to the curriculum list, not a node. */
  list?: true;
}

/** `Content › Curricula › <curriculum> › <grade> › <module>`: each crumb up to the selection links to its node, the last is plain. */
export function breadcrumbFor(root: TreeNode, selectedKey: string): NodeCrumb[] {
  const path = pathTo(root, selectedKey);
  const crumbs: NodeCrumb[] = [{ label: 'Content' }, { label: 'Curricula', list: true }];
  path.forEach((node, i) => {
    const last = i === path.length - 1;
    crumbs.push(last ? { label: node.name } : { label: node.name, node: paramFor(root, node.key) });
  });
  return crumbs;
}

// ---- The grade and module cards --------------------------------------------------------------------------

export const POINTS_MIN = 0;
export const POINTS_MAX = 100000;
export const NAME_MIN = 3;
export const NAME_MAX = 50;
export const DESCRIPTION_MIN = 3;
export const DESCRIPTION_MAX = 500;

export type NodeTier = 'grade' | 'level';

/** What a card shows and edits. The points are held as typed, so "" and "12x" can be refused rather than read as 0. */
export interface NodeValues {
  name: string;
  description: string;
  /** Modules only. */
  quiz: string;
  pass: string;
}

const showPoints = (n: number | null | undefined): string => (typeof n === 'number' && Number.isFinite(n) ? String(n) : '');

export function valuesOf(node: TreeNode): NodeValues {
  return {
    name: node.name,
    description: node.description ?? '',
    quiz: node.tier === 'level' ? showPoints(node.quizPoints) : '',
    pass: showPoints(node.passingPoints),
  };
}

/** A whole number from 0 to 100000 as typed; null for anything else (empty, a fraction, a sign, letters). */
export function parsePoints(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,6}$/.test(t)) return null;
  const n = Number(t);
  return n >= POINTS_MIN && n <= POINTS_MAX ? n : null;
}

/** The body of PATCH grade/:id (`gradename`, `gradedescription`, `passing_points`) or level/:id (`levelname`, `leveldescription`, `quiz_points`, `passing_points`). */
export type NodePatch = Record<string, string | number>;

/**
 * What a save sends: the fields that differ from what was loaded, and nothing else. A name or description is compared and sent
 * trimmed; points are compared as numbers. Nothing changed is an empty object. A points field that is not a number is not sent
 * (the form refuses it first).
 */
export function changedNodeFields(tier: NodeTier, original: NodeValues, now: NodeValues): NodePatch {
  const out: NodePatch = {};
  const nameKey = tier === 'grade' ? 'gradename' : 'levelname';
  const descriptionKey = tier === 'grade' ? 'gradedescription' : 'leveldescription';
  if (now.name.trim() !== original.name.trim()) out[nameKey] = now.name.trim();
  if (now.description.trim() !== original.description.trim()) out[descriptionKey] = now.description.trim();
  if (tier === 'level') {
    const quiz = parsePoints(now.quiz);
    if (quiz !== null && quiz !== parsePoints(original.quiz)) out['quiz_points'] = quiz;
  }
  const pass = parsePoints(now.pass);
  if (pass !== null && pass !== parsePoints(original.pass)) out['passing_points'] = pass;
  return out;
}

export type NodeField = 'name' | 'description' | 'quiz' | 'pass';
export type NodeErrors = Partial<Record<NodeField, string>>;

const POINTS_RANGE = `Enter a whole number from ${POINTS_MIN} to ${formatPoints(POINTS_MAX)}.`;

/** "The pass mark can't be more than the module's 1,200 points." Null when the pass mark is within the node's points. */
export function passMarkError(pass: number, points: number | null | undefined, tierWord: string): string | null {
  if (typeof points !== 'number' || !Number.isFinite(points)) return null;
  return pass > points ? `The pass mark can't be more than the ${tierWord.toLowerCase()}'s ${formatPoints(points)} points.` : null;
}

/** What a node is stored as, for the points rule: its points, and (modules) its quiz points and active quiz questions. */
export interface NodePoints {
  points: number | null | undefined;
  quizPoints?: number | null;
  activeQuestions?: number;
}

export const pointsOf = (node: TreeNode): NodePoints => ({ points: node.points, quizPoints: node.quizPoints, activeQuestions: node.activeQuestions });

/**
 * What the node is worth if the typed values were saved: a grade is worth its stored points; a module's points move with its
 * quiz points, which count only while the quiz has an active question (central's own formula). Null when the API sent no points.
 */
export function effectivePoints(tier: NodeTier, stored: NodePoints, values: Pick<NodeValues, 'quiz'>): number | null {
  if (typeof stored.points !== 'number' || !Number.isFinite(stored.points)) return null;
  if (tier === 'grade') return stored.points;
  const quiz = parsePoints(values.quiz);
  if (quiz === null || !((stored.activeQuestions ?? 0) > 0)) return stored.points;
  return stored.points + (quiz - (stored.quizPoints ?? 0));
}

const differs = (a: string, b: string): boolean => a.trim() !== b.trim();

/**
 * The checks made before anything is sent, with central's limits, and only for the fields the person changed: a name 3 to 50
 * long with no special characters, a description empty or 3 to 500 long, quiz points and pass mark whole numbers from 0 to
 * 100000, and a pass mark not above what the node would be worth. A stored value that was never touched cannot block a save
 * (a rename of a node whose stored pass mark is empty or above its points still goes through). Changing the quiz points checks
 * the stored pass mark against the new total, since that is the field being changed.
 */
export function validateNode(tier: NodeTier, original: NodeValues, values: NodeValues, stored: NodePoints, tierWord: string): NodeErrors {
  const out: NodeErrors = {};
  if (differs(values.name, original.name)) {
    const name = values.name.trim();
    if (name === '') out.name = 'Enter a name.';
    else if (name.length < NAME_MIN || name.length > NAME_MAX) out.name = `A name needs ${NAME_MIN} to ${NAME_MAX} characters.`;
    else if (SPECIAL_CHARACTERS.test(name)) out.name = 'Special characters are not allowed.';
  }
  if (differs(values.description, original.description)) {
    const description = values.description.trim();
    if (description !== '' && (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX)) {
      out.description = `A description needs ${DESCRIPTION_MIN} to ${DESCRIPTION_MAX} characters, or leave it empty.`;
    }
  }
  const quizChanged = tier === 'level' && differs(values.quiz, original.quiz);
  if (quizChanged && parsePoints(values.quiz) === null) out.quiz = POINTS_RANGE;
  const passChanged = differs(values.pass, original.pass);
  const pass = parsePoints(values.pass);
  if (passChanged && pass === null) out.pass = POINTS_RANGE;
  else if ((passChanged || (quizChanged && out.quiz === undefined)) && pass !== null) {
    const over = passMarkError(pass, effectivePoints(tier, stored, values), tierWord);
    if (over) out.pass = over;
  }
  return out;
}

// ---- The grade's visibility switch ----------------------------------------------------------------------

/** The question the grade's confirmation asks. Central has no points rule for a grade, so it says nothing of points. */
export function gradeConfirmText(name: string, direction: 'on' | 'off', tierWord: string): string {
  const word = tierWord.toLowerCase();
  return direction === 'off'
    ? `Switch off ${name}? After you publish, learners won't see this ${word} or anything in it.`
    : `Switch on ${name}? After you publish, learners will see this ${word}.`;
}

export const gradeSuccessText = (name: string, direction: 'on' | 'off', reminder: string): string => `${name} is switched ${direction}. ${reminder}`;

/** The name a screen reader gives the switch. */
export const visibilityLabel = (name: string, off: boolean): string => `Visibility of ${name}: ${off ? 'hidden from learners' : 'visible to learners'}`;
