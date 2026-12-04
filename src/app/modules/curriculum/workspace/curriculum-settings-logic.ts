import type { PublicationOverview } from '../../../shared/publication/publication.model';
import { RECOGNITION_FIELDS, RecognitionField } from '../curriculum-recognition';
import { ApiCurriculum, TierLabels, TreeNode, hidesGradeTier } from './curriculum-tree-logic';

/**
 * The Curricula workspace's settings, publish button and new-curriculum rules as plain functions (no Angular), so they are
 * tested in Node (e2e/smoke/curriculum-settings-logic.spec.ts) and the components stay thin.
 */

// ---- The settings of one curriculum -------------------------------------------------------------------

/** What the settings card shows and edits. Recognition is null where the read did not carry it. */
export interface SettingsValues {
  curriculumname: string;
  curriculumdescription: string;
  countryid: string[];
  subjectid: string | null;
  levelrecognition: string | null;
  graderecognition: string | null;
  curriculumrecognition: string | null;
}

/** The body of PATCH curriculum/:id: only what changed. */
export type PatchBody = Partial<{
  curriculumname: string;
  curriculumdescription: string;
  countryid: string[];
  subjectid: string;
}> &
  Partial<Record<RecognitionField, string>>;

const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x)) && b.every((x) => a.includes(x));

/**
 * What a save sends: the fields that differ from what was loaded, and nothing else. A name or description is compared trimmed
 * (and sent trimmed); countries as a set; a subject only when one is chosen; a recognition tier only when it has a value that
 * differs from the stored one. Nothing changed is an empty object.
 */
export function changedFields(original: SettingsValues, now: SettingsValues): PatchBody {
  const out: PatchBody = {};
  if (now.curriculumname.trim() !== original.curriculumname.trim()) out.curriculumname = now.curriculumname.trim();
  if (now.curriculumdescription.trim() !== original.curriculumdescription.trim()) out.curriculumdescription = now.curriculumdescription.trim();
  if (!sameSet(original.countryid, now.countryid)) out.countryid = [...now.countryid];
  if (now.subjectid !== null && now.subjectid !== original.subjectid) out.subjectid = now.subjectid;
  for (const field of RECOGNITION_FIELDS) {
    if (now[field] !== null && now[field] !== original[field]) out[field] = now[field] as string;
  }
  return out;
}

export type SettingsField = 'name' | 'description' | 'countries' | 'subject';
export type SettingsErrors = Partial<Record<SettingsField, string>>;

/** The special-character rule both old curriculum forms applied to the name. */
export const SPECIAL_CHARACTERS = /[`!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~]/;

export const NAME_MIN = 3;
export const NAME_MAX = 50;
export const DESCRIPTION_MIN = 3;
export const DESCRIPTION_MAX = 500;

/**
 * The checks made before anything is sent, with central's limits: a name 3 to 50 long with no special characters, a description
 * empty or 3 to 500 long, at least one country, and a subject when one is expected (`subjectRequired`: always on a new curriculum;
 * on an existing one only when it had one, since the API cannot clear it).
 */
export function validateSettings(
  v: Pick<SettingsValues, 'curriculumname' | 'curriculumdescription' | 'countryid' | 'subjectid'>,
  subjectRequired: boolean,
): SettingsErrors {
  const out: SettingsErrors = {};
  const name = v.curriculumname.trim();
  if (name === '') out.name = 'Enter a name.';
  else if (name.length < NAME_MIN || name.length > NAME_MAX) out.name = `A name needs ${NAME_MIN} to ${NAME_MAX} characters.`;
  else if (SPECIAL_CHARACTERS.test(name)) out.name = 'Special characters are not allowed.';
  const description = v.curriculumdescription.trim();
  if (description !== '' && (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX)) {
    out.description = `A description needs ${DESCRIPTION_MIN} to ${DESCRIPTION_MAX} characters, or leave it empty.`;
  }
  if (v.countryid.length === 0) out.countries = 'Choose at least one country.';
  if (subjectRequired && v.subjectid === null) out.subject = 'Choose a subject.';
  return out;
}

// ---- Countries ---------------------------------------------------------------------------------------

export interface CountryOption {
  id: string;
  name: string;
  /** Held by the curriculum but not in the list the API gave. */
  outside?: boolean;
}

export const OUTSIDE_COUNTRY_NAME = 'Another country';

/** The countries to offer: the list, then any country the curriculum already holds that the list lacks (so it stays shown and kept). */
export function mergeCountries(options: readonly CountryOption[], held: readonly string[]): CountryOption[] {
  const out = options.map((o) => ({ ...o }));
  for (const id of held) {
    if (!out.some((o) => o.id === id)) out.push({ id, name: OUTSIDE_COUNTRY_NAME, outside: true });
  }
  return out;
}

// ---- The subject picker ------------------------------------------------------------------------------

export interface SubjectOption {
  id: string;
  name: string;
}

export const SUBJECT_MIN = 3;
export const SUBJECT_MAX = 25;

/** The subjects whose name contains the typed text (case-insensitive; Khmer by substring). All of them for no text. */
export function filterSubjects(subjects: readonly SubjectOption[], text: string): SubjectOption[] {
  const needle = text.trim().normalize('NFC').toLowerCase();
  if (needle === '') return [...subjects];
  return subjects.filter((s) => s.name.normalize('NFC').toLowerCase().includes(needle));
}

/**
 * Whether to offer `+ Add "<text>" as a new subject`: the person may create subjects, the text is a usable subject name
 * (3 to 25 characters) and no subject already has exactly that name.
 */
export function offersAddSubject(subjects: readonly SubjectOption[], text: string, canCreate: boolean): boolean {
  if (!canCreate) return false;
  const name = text.trim();
  if (name.length < SUBJECT_MIN || name.length > SUBJECT_MAX) return false;
  const key = name.normalize('NFC').toLowerCase();
  return !subjects.some((s) => s.name.normalize('NFC').toLowerCase() === key);
}

// ---- Publishing --------------------------------------------------------------------------------------

/** A curriculum can be published only when it holds at least one live lesson (the tree already leaves deleted rows out). */
export function publishReady(root: TreeNode): boolean {
  const walk = (node: TreeNode): boolean => node.tier === 'lesson' || node.children.some(walk);
  return walk(root);
}

export const PUBLISH_BLOCKED_REASON = 'Add at least one lesson to publish';

/** How many changes a publish now would record, from the overview's `pending`; null when it has none to count. */
export function changesWaiting(overview: Pick<PublicationOverview, 'pending'> | null | undefined): number | null {
  const changes = overview?.pending?.changes;
  if (!changes) return null;
  let total = 0;
  for (const c of Object.values(changes)) total += (c?.added ?? 0) + (c?.changed ?? 0) + (c?.removed ?? 0);
  return total > 0 ? total : null;
}

export const changesWaitingText = (n: number): string => `${n} ${n === 1 ? 'change' : 'changes'} waiting`;

// ---- The empty curriculum ----------------------------------------------------------------------------

/** The top tier a new curriculum starts with: the grade, or the level when the single grade is hidden. */
export function topTier(curriculum: ApiCurriculum): 'grade' | 'level' {
  return hidesGradeTier(curriculum) ? 'level' : 'grade';
}

/** The old create screen of a tier, until the next slice replaces it. */
export const createRouteFor = (tier: 'grade' | 'level'): string[] => (tier === 'level' ? ['/level', 'create'] : ['/grade', 'create']);

const lower = (s: string): string => s.toLowerCase();

/** What an empty curriculum says (design w5), in the organisation's tier words. */
export function emptyBody(labels: TierLabels, tier: 'grade' | 'level'): string {
  const tail = 'You can publish once there is at least one lesson.';
  if (tier === 'level') return `Start with a ${lower(labels.level.one)}, then add ${lower(labels.lesson.other)} inside it. ${tail}`;
  return `Start with a ${lower(labels.grade.one)}. Inside it you add ${lower(labels.level.other)}, and inside those, ${lower(labels.lesson.other)}. ${tail}`;
}

/** True when the tree holds nothing under the curriculum. */
export const isEmptyTree = (root: TreeNode): boolean => root.children.length === 0;

// ---- Refusals the interceptor does not word ---------------------------------------------------------

/**
 * A duplicate curriculum name is central's 409 ALREADY_EXISTS ("That curriculum already exists."), which the error interceptor
 * has no notice for; the caller says it. Returns the API's sentence for a 409 (a generic one when it sent none), null for any
 * other status (those are the interceptor's).
 */
export function conflictNotice(status: number | undefined, body: unknown, fallback = 'That curriculum already exists.'): string | null {
  if (status !== 409) return null;
  const said = typeof body === 'object' && body !== null ? (body as { errormessage?: unknown }).errormessage : undefined;
  return typeof said === 'string' && said.trim() !== '' ? said.trim() : fallback;
}
