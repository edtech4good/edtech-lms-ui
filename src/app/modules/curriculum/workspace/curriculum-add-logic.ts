import { NAME_MAX, NAME_MIN } from './curriculum-node-logic';
import { SPECIAL_CHARACTERS } from './curriculum-settings-logic';
import { TierLabels, TreeNode } from './curriculum-tree-logic';

/**
 * Adding and deleting in the Curricula workspace, as plain functions (no Angular): which order a new row takes, where an "Add"
 * goes (including the hidden single grade and a curriculum with no grade at all), the checks on a new name, and what blocks a
 * delete. Tested in Node (e2e/smoke/curriculum-add-logic.spec.ts); the components stay thin.
 */

// ---- Order -------------------------------------------------------------------------------------------

/**
 * The order a new row is sent with: one more than the largest order among its live siblings (the server does not assign one),
 * 1 for the first. Gaps are not filled and a deleted sibling, which the tree leaves out, does not count.
 */
export function nextOrder(siblings: ReadonlyArray<Pick<TreeNode, 'order'>>): number {
  let top = 0;
  for (const s of siblings) if (typeof s.order === 'number' && Number.isFinite(s.order) && s.order > top) top = s.order;
  return top + 1;
}

// ---- Where an Add goes --------------------------------------------------------------------------------

export type AddTier = 'grade' | 'level' | 'lesson';

/** What one Add creates, worked out from the tree. */
export interface AddPlan {
  tier: AddTier;
  /** The node the new row goes under (the curriculum's key for a grade, or for a module when the grade tier is hidden). */
  parentKey: string;
  /** The order the new row is sent with. */
  order: number;
  curriculumId: string;
  /** A module's grade: the hidden single grade for a curriculum that hides it; null when there is none to use yet. */
  gradeId: string | null;
  /** A module's lesson-bearing parent when adding a lesson. */
  levelId: string | null;
  /** The organisation hides single tiers and the curriculum has no grade: the grade is made first, then the module in it. */
  gradeFirst: boolean;
  /** The name of the grade made first: the curriculum's name, cut to the grade's limit. */
  gradeFirstName: string;
}

/** The name of a grade made behind the scenes: the curriculum's name, cut at a whole character to at most 50 units long. */
export function gradeNameFromCurriculum(name: string): string {
  const full = name.trim();
  if (full.length <= NAME_MAX) return full;
  const Segmenter = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  let out = '';
  if (Segmenter) {
    for (const part of new Segmenter(undefined, { granularity: 'grapheme' }).segment(full)) {
      if (out.length + part.segment.length > NAME_MAX) break;
      out += part.segment;
    }
  } else {
    for (const ch of Array.from(full)) {
      if (out.length + ch.length > NAME_MAX) break;
      out += ch;
    }
  }
  return out.trim();
}

/**
 * What an Add under `parent` creates. `top` is the tier the curriculum itself takes (`topTier`): under the curriculum a grade, or a
 * module in the hidden single grade. `reuseGradeId` is a grade made by an earlier try whose module then failed: it is used when the
 * tree has no hidden grade yet, so a retry does not make a second one. Null when the parent takes no Add (a lesson, a quiz row).
 */
export function addPlanFor(root: TreeNode, parent: TreeNode, top: 'grade' | 'level', reuseGradeId: string | null = null): AddPlan | null {
  const base = { parentKey: parent.key, curriculumId: root.id, gradeId: null, levelId: null, gradeFirst: false, gradeFirstName: '' };
  if (parent.tier === 'curriculum') {
    if (top === 'grade') return { ...base, tier: 'grade', order: nextOrder(root.children) };
    const gradeId = root.hiddenGradeId ?? reuseGradeId;
    if (gradeId) return { ...base, tier: 'level', gradeId, order: nextOrder(root.children) };
    return { ...base, tier: 'level', gradeFirst: true, gradeFirstName: gradeNameFromCurriculum(root.name), order: 1 };
  }
  if (parent.tier === 'grade') return { ...base, tier: 'level', gradeId: parent.id, order: nextOrder(parent.children) };
  if (parent.tier === 'level') return { ...base, tier: 'lesson', levelId: parent.id, order: nextOrder(parent.children.filter((c) => c.tier === 'lesson')) };
  return null;
}

/** The tier an Add under `parent` creates, or null when it takes none. */
export function addTierUnder(parent: TreeNode, top: 'grade' | 'level'): AddTier | null {
  if (parent.tier === 'curriculum') return top;
  if (parent.tier === 'grade') return 'level';
  if (parent.tier === 'level') return 'lesson';
  return null;
}

/** The rows of the tree that get an Add: every parent whose Add tier the person may create. Keys map to the row's words. */
export function addRowsFor(root: TreeNode, top: 'grade' | 'level', allowed: Readonly<Record<AddTier, boolean>>, labels: TierLabels): Map<string, string> {
  const rows = new Map<string, string>();
  const walk = (node: TreeNode) => {
    const tier = addTierUnder(node, top);
    if (tier !== null && allowed[tier]) rows.set(node.key, addWords(tier, labels));
    node.children.forEach(walk);
  };
  walk(root);
  return rows;
}

/** "+ Add module", in the organisation's word for the tier. */
export const addWords = (tier: AddTier, labels: TierLabels): string => `+ Add ${labels[tier].one.toLowerCase()}`;

// ---- The new name -------------------------------------------------------------------------------------

/** The checks on a new row's name, the same as the cards': 3 to 50 characters, no special characters. Null when it passes. */
export function newNameError(name: string): string | null {
  const text = name.trim();
  if (text === '') return 'Enter a name.';
  if (text.length < NAME_MIN || text.length > NAME_MAX) return `A name needs ${NAME_MIN} to ${NAME_MAX} characters.`;
  if (SPECIAL_CHARACTERS.test(text)) return 'Special characters are not allowed.';
  return null;
}

/** The label above the add field: "Module name". */
export const nameLabel = (tier: AddTier, labels: TierLabels): string => `${labels[tier].one} name`;

/** The id a create answer holds: `data.<idfield>`, or the row itself. */
export function createdId(answer: unknown, field: 'gradeid' | 'levelid' | 'lessonid'): string | null {
  const a = answer as { data?: Record<string, unknown>; [k: string]: unknown } | null | undefined;
  const hit = a?.data?.[field] ?? a?.[field];
  return typeof hit === 'string' && hit !== '' ? hit : null;
}

// ---- Delete -------------------------------------------------------------------------------------------

/** Only grades and modules are deleted here (lessons are a later slice). */
export const canDeleteTier = (node: TreeNode): boolean => node.tier === 'grade' || node.tier === 'level';

/**
 * What is in the way of deleting a grade or a module: its live children, switched-off ones included (the tree leaves deleted
 * rows out). A module's own quiz row is not one: central counts only lessons.
 */
export function deleteBlockers(node: TreeNode): TreeNode[] {
  if (node.tier === 'grade') return node.children.filter((c) => c.tier === 'level');
  if (node.tier === 'level') return node.children.filter((c) => c.tier === 'lesson');
  return [];
}

/** `"Module one" can't be deleted yet`: no tier word in the sentence, since an organisation's own word may not fit it. */
export const blockedTitle = (node: TreeNode): string => `"${node.name}" can't be deleted yet`;

/** The caption over the list of what is in the way: `Lessons · 2`, in the organisation's word for the children. */
export function blockedCaption(node: TreeNode, labels: TierLabels): string {
  const label = node.tier === 'grade' ? labels.level : labels.lesson;
  return `${label.other} · ${deleteBlockers(node).length}`;
}

export const BLOCKED_ADVICE = 'Remove these first, then you can delete it.';

export const deleteQuestion = (name: string): string => `Delete "${name}"?`;
export const DELETE_CONSEQUENCE = 'It disappears from the workspace and from learners after the next publish.';
export const DELETE_WARNING = "This can't be undone.";
export const deletedText = (name: string): string => `${name} was deleted.`;
export const addedText = (name: string): string => `${name} was added.`;
