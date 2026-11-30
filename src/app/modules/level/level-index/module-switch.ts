/**
 * Switching a module (a level) on or off from the Level list. The words and the numbers are here, away from the component, so a
 * logic spec can pin them: the confirmation says what the switch does to the grade's points, because a learner's overall
 * percentage is worked out of that total.
 */

export type SwitchDirection = 'on' | 'off';

/** The fields of a Level list row that a switch reads. `points` and `gradepoints` come from the API's list. */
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

/** Why the last module of a grade cannot be switched off. */
export const onlyOnReason = (gradename: string): string => `The only module switched on in ${gradename}. Switch another on first.`;

/** What the list holds: its rows, the page and the filter it was asked for. */
export interface ListView {
  rows: ModuleRow[];
  pageIndex: number;
  pageSize: number;
  total: number;
  /** A search on the level name narrows the rows, so a grade's other modules may be out of sight. */
  searching: boolean;
}

/**
 * True when `row` is the only module of its grade that the list shows as on AND the list shows every module of that grade.
 * The list is ordered by grade, then module, and paged (100 or 200 rows), so a page can start or end inside a grade; a search
 * on the name can hide the rest of it. A grade that may be cut is not claimed to be complete (the button stays on, and the API
 * refuses the last switch-off with its own sentence), because disabling a switch that is allowed would be the worse mistake.
 */
export function isOnlyModuleOn(row: ModuleRow, view: ListView): boolean {
  if (!row.levelstatus || view.searching) return false;
  const first = view.rows[0];
  const last = view.rows[view.rows.length - 1];
  if (first && first.gradeid === row.gradeid && view.pageIndex > 1) return false;
  if (last && last.gradeid === row.gradeid && view.pageIndex * view.pageSize < view.total) return false;
  return !view.rows.some((r) => r.gradeid === row.gradeid && r.levelid !== row.levelid && r.levelstatus);
}
