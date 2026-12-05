/**
 * Switching a module (a level) on or off from its card in the workspace. The words and the numbers are here, away from the component, so a
 * logic spec can pin them: the confirmation says what the switch does to the grade's points, because a learner's overall
 * percentage is worked out of that total.
 */

export type SwitchDirection = 'on' | 'off';

/** The fields of a module that a switch reads. `points` and `gradepoints` come from the API's tree. */
export interface ModuleRow {
  levelid: string;
  levelname: string;
  levelstatus: boolean;
  gradeid: string;
  gradename: string;
  points?: number | null;
  gradepoints?: number | null;
}

export const SWITCH_FAILED_FALLBACK = 'The module was not switched.';
export const PUBLISH_REMINDER = 'Publish the curriculum for learners to see the change.';

/** A number of points with thousands separators: 5000 is 5,000. */
export const formatPoints = (n: number): string => Number(n).toLocaleString('en-US');

const hasPoints = (row: ModuleRow): row is ModuleRow & { points: number; gradepoints: number } =>
  Number.isFinite(row.points) && Number.isFinite(row.gradepoints);

/** What the grade is worth after the switch: without the module's points when it goes off, with them when it comes on. */
export function pointsAfter(row: ModuleRow & { points: number; gradepoints: number }, direction: SwitchDirection): number {
  const after = direction === 'off' ? row.gradepoints - row.points : row.gradepoints + row.points;
  return Math.max(0, after);
}

/** The direction a row's switch goes: off for a module that is on, on for one that is off. */
export const directionOf = (row: Pick<ModuleRow, 'levelstatus'>): SwitchDirection => (row.levelstatus ? 'off' : 'on');

/** The question the confirmation asks, with the grade's points before and after. */
export function confirmText(row: ModuleRow, direction: SwitchDirection = directionOf(row)): string {
  const sees = direction === 'off' ? `After you publish, learners won't see it.` : 'After you publish, learners will see it.';
  const head = `Switch ${direction} ${row.levelname}? ${sees}`;
  if (!hasPoints(row)) return head;
  // a module worth 0 points changes nothing: the grade's total, and so the percentage, stays as it is
  if (row.points === 0) return `${head} ${row.gradename} stays worth ${formatPoints(row.gradepoints)} points.`;
  const after = formatPoints(pointsAfter(row, direction));
  return `${head} ${row.gradename} will be worth ${after} points instead of ${formatPoints(row.gradepoints)}, and learners' overall percentage will be worked out of ${after}.`;
}

/** The notice after the API said 200. */
export const successText = (row: ModuleRow, direction: SwitchDirection): string =>
  `${row.levelname} is switched ${direction}. ${PUBLISH_REMINDER}`;

/** What a refused switch says: the API's own sentence (on the field the refusal names, else its message), else the fallback. */
export function failureText(error: unknown): string {
  const word = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  const body = (error as { error?: unknown } | null)?.error;
  const b = (typeof body === 'object' && body !== null ? body : {}) as { errormessage?: unknown; fields?: unknown };
  for (const f of Array.isArray(b.fields) ? b.fields : []) {
    const said = word((typeof f === 'object' && f !== null ? (f as { message?: unknown }).message : undefined));
    if (said) return said;
  }
  return word(b.errormessage) || SWITCH_FAILED_FALLBACK;
}

/**
 * True when switching this module off would leave its grade worth 0 points or less: it is on, and the grade's total less the
 * module's own points is not above 0. It reads only the two numbers the API's list carries, so it needs no other rows (no paging
 * or search question); the API refuses the same switch with a 400 and stays the backstop.
 */
export const wouldBeWorthZero = (row: ModuleRow): boolean => row.levelstatus && hasPoints(row) && row.gradepoints - row.points <= 0;

/** Why a module cannot be switched off: its grade would be worth 0 points. */
export const zeroPointsReason = (gradename: string): string =>
  `${gradename} would be worth 0 points with this module off. Switch on another module that has lessons first.`;

/** The name a screen reader gives a row's switch: it says which module it switches. */
export const switchLabel = (row: Pick<ModuleRow, 'levelname' | 'levelstatus'>): string => `Switch ${directionOf(row)} ${row.levelname}`;
