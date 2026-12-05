import { TreeNode } from './curriculum-tree-logic';

/**
 * Reordering in the Curricula workspace as plain functions (no Angular): which rows of a child list can be moved and what a
 * reorder sends, the moves themselves, and the keyboard model of the "Drag to reorder" handle (grab, move, drop, cancel) with
 * the words it announces. Tested in Node (e2e/smoke/curriculum-reorder-logic.spec.ts); the components stay thin.
 */

export type ReorderTier = 'grade' | 'level' | 'lesson';

/** The permission each tier's reorder needs. */
export const REORDER_PERMISSION: Readonly<Record<ReorderTier, string>> = {
  grade: 'update_grade',
  level: 'update_level',
  lesson: 'update_lesson',
};

/** One list of siblings that can be put in a new order, and the request that saves it. */
export interface ReorderList {
  /** What the rows are: grades, modules or lessons. */
  tier: ReorderTier;
  /** The key of the node the list is drawn under (the curriculum's, a grade's or a module's). */
  parentKey: string;
  /** The id the request names in its path: the curriculum for grades, a grade for modules, a module for lessons. */
  parentId: string;
  /** The live children's ids in their shown order. Switched-off ones are in, deleted ones are out (the tree leaves them out). */
  ids: string[];
}

/**
 * The list a node's child list can reorder, or null when it has none: a lesson, a quiz row, or a curriculum whose modules sit in a
 * hidden grade that the tree did not keep the id of. A module's quiz row is never in the list: it is not a lesson and stays last.
 * When the single grade is hidden the curriculum's children are the hidden grade's modules, saved with that grade's id.
 */
export function reorderListFor(parent: TreeNode): ReorderList | null {
  if (parent.tier === 'grade') return listOf('level', parent, parent.id);
  if (parent.tier === 'level') return listOf('lesson', parent, parent.id);
  if (parent.tier === 'curriculum') {
    const first = parent.children[0];
    if (first === undefined) return null;
    if (first.tier === 'grade') return listOf('grade', parent, parent.id);
    if (first.tier === 'level' && parent.hiddenGradeId) return listOf('level', parent, parent.hiddenGradeId);
  }
  return null;
}

function listOf(tier: ReorderTier, parent: TreeNode, parentId: string): ReorderList {
  return { tier, parentKey: parent.key, parentId, ids: parent.children.filter((c) => c.tier === tier).map((c) => c.id) };
}

/** Where the list is saved: `PUT grade/reorder/<curriculum>`, `level/reorder/<grade>`, `lesson/reorder/<module>`, with this body key. */
export function reorderRequest(list: Pick<ReorderList, 'tier' | 'parentId'>): { path: string; bodyKey: 'gradeids' | 'levelids' | 'lessonids' } {
  return { path: `${list.tier}/reorder/${list.parentId}`, bodyKey: `${list.tier}ids` };
}

/**
 * Whether handles are drawn: the person may update that tier, no filter is applied to the tree, and there are at least two rows
 * (one row has nowhere to go).
 */
export function canReorder(list: ReorderList | null, may: Readonly<Record<ReorderTier, boolean>>, filtering: boolean): boolean {
  return list !== null && may[list.tier] && !filtering && list.ids.length >= 2;
}

/** `ids` with the one at `from` taken out and put at `to`; a position outside the list is clamped to it, and the input is not changed. */
export function moveId(ids: readonly string[], from: number, to: number): string[] {
  const out = [...ids];
  if (from < 0 || from >= out.length) return out;
  const at = Math.max(0, Math.min(out.length - 1, to));
  const [one] = out.splice(from, 1);
  out.splice(at, 0, one);
  return out;
}

/** The children as shown while an order is pending: the nodes in `ids` order, then whatever is not in it (a module's quiz row) in its place. */
export function orderedChildren(kids: readonly TreeNode[], ids: readonly string[] | null, tier: ReorderTier): TreeNode[] {
  if (ids === null) return [...kids];
  const movable = kids.filter((k) => k.tier === tier);
  const byId = new Map(movable.map((k) => [k.id, k]));
  const sorted = ids.map((id) => byId.get(id)).filter((k): k is TreeNode => k !== undefined);
  const seen = new Set(sorted.map((k) => k.id));
  // a row the pending order does not know (added since) goes after the known ones
  const extra = movable.filter((k) => !seen.has(k.id));
  return [...sorted, ...extra, ...kids.filter((k) => k.tier !== tier)];
}

export const sameOrder = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

// ---- The keyboard model --------------------------------------------------------------------------------

/** A row that has been grabbed: the order it started from (to put back) and the order now. */
export interface Grab {
  id: string;
  original: string[];
  current: string[];
}

export function grab(ids: readonly string[], id: string): Grab | null {
  return ids.includes(id) ? { id, original: [...ids], current: [...ids] } : null;
}

/** The grabbed row's place, from 1. */
export const positionOf = (g: Grab): number => g.current.indexOf(g.id) + 1;

/** One place up (-1) or down (+1). At either end nothing moves and the same grab is returned, so the caller can tell by identity. */
export function moveGrab(g: Grab, delta: -1 | 1): Grab {
  const from = g.current.indexOf(g.id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= g.current.length) return g;
  return { ...g, current: moveId(g.current, from, to) };
}

/** The order a drop leaves, and whether it differs from where the row started (only then is anything sent). */
export function dropGrab(g: Grab): { ids: string[]; changed: boolean } {
  return { ids: [...g.current], changed: !sameOrder(g.current, g.original) };
}

/** Escape: the order the row started from. */
export const cancelGrab = (g: Grab): string[] => [...g.original];

// ---- What is said ----------------------------------------------------------------------------------------

export const placeText = (i: number, n: number): string => `Position ${i} of ${n}.`;
export const grabbedText = (name: string, i: number, n: number): string =>
  `${name} grabbed. ${placeText(i, n)} Use the arrow keys to move, Space to drop, Escape to cancel.`;
export const movedText = (name: string, i: number, n: number): string => `${name} moved. ${placeText(i, n)}`;
export const edgeText = (name: string, i: number, n: number): string => `${name} cannot move further. ${placeText(i, n)}`;
export const droppedText = (name: string, i: number, n: number): string => `${name} dropped. ${placeText(i, n)}`;
export const cancelledText = (name: string, i: number, n: number): string => `${name} put back. ${placeText(i, n)}`;
export const handleLabel = (name: string): string => `Drag to reorder ${name}`;
export const ORDER_SAVED = 'Order saved.';
