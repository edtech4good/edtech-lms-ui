import { mkdirSync } from 'node:fs';
import { Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, safe live editing: the Translations panel on a grade and a module, the note after a save of text that
 * has a translation, the publish summary, the points warnings, an empty lesson that is on, the delete notice and Replace file.
 * Every answer is a mocked route and the session is a token written into session storage: no API, no sign-in, no database.
 * Names are invented, in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const PERMS = ['view_curriculum', 'update_curriculum', 'delete_curriculum', 'update_grade', 'update_level', 'update_lesson', 'publish_curriculum', 'view_lesson', 'view_level_quiz'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.SHOTS_DIR ?? '';

const CUR = 'ការថែទាំអតិថិជន';
const G1 = 'ថ្នាក់ទីមួយ';
const M1 = 'ម៉ូឌុលមួយ';
const KM_TEXT = 'ម៉ូឌុលជាភាសាខ្មែរ';

const lesson = (id: string, name: string, order: number) => ({ lessonid: id, lessonname: name, lessonorder: order, lessonstatus: true, isdeleted: false, state: 'never' });
const level = (id: string, name: string, order: number, extra: Record<string, unknown> = {}) => ({
  levelid: id,
  levelname: name,
  leveldescription: `ពិពណ៌នា ${name}`,
  levelorder: order,
  levelstatus: true,
  isdeleted: false,
  state: 'published',
  points: 1200,
  quiz_points: 200,
  passing_points: 600,
  lessons: [lesson(`${id}-s1`, `មេរៀន ${id}`, 1)],
  levelquiz: { questioncount: 2, activequestioncount: 2 },
  ...extra,
});
const grade = (id: string, name: string, order: number, levels: unknown[], extra: Record<string, unknown> = {}) => ({
  gradeid: id,
  gradename: name,
  gradedescription: `ពិពណ៌នា ${name}`,
  gradeorder: order,
  gradestatus: true,
  isdeleted: false,
  state: 'changed',
  points: 1500,
  passing_points: 700,
  levels,
  ...extra,
});
const labels = {
  hideSingleItemTiers: false,
  labelsresolved: {
    curriculum: { en: { one: 'Programme', other: 'Programmes' } },
    grade: { en: { one: 'Track', other: 'Tracks' } },
    level: { en: { one: 'Module', other: 'Modules' } },
    lesson: { en: { one: 'Lesson', other: 'Lessons' } },
  },
};
const curriculum = (id: string, grades: unknown[]) => ({
  curriculumid: id,
  curriculumname: CUR,
  curriculumdescription: 'ជំនាញមូលដ្ឋាន',
  curriculumstatus: true,
  isdeleted: false,
  organisationid: 'o-1',
  state: 'changed',
  publicationstatus: 'published',
  publishedat: '2026-10-14T12:00:00.000Z',
  labels,
  countryid: ['k-1'],
  subjectid: 's-1',
  grades,
});

interface Call {
  method: string;
  path: string;
  body: any;
}

class Central {
  rows: Record<string, any> = {};
  calls: Call[] = [];
  /** The translations the mocked API holds, by `<table>/<rowid>`. */
  translations: Record<string, any[]> = {};
  translationReads: string[] = [];
  /** What a publish now would record; null is a curriculum that has never been published. */
  pending: unknown = null;
  constructor() {
    this.reset();
  }
  reset(): void {
    this.rows = {
      'c-1': curriculum('c-1', [grade('g1', G1, 1, [level('m1', M1, 1), level('m2', 'ម៉ូឌុលពីរ', 2)])]),
    };
    this.translations = {};
    this.calls = [];
    this.translationReads = [];
  }
  private find(path: string): any {
    const m = /^\/(grade|level)\/(?:activate\/|deactivate\/)?([^/]+)$/.exec(path);
    if (!m) return null;
    for (const c of Object.values(this.rows)) {
      for (const g of c.grades) {
        if (m[1] === 'grade' && g.gradeid === m[2]) return g;
        for (const l of g.levels) if (m[1] === 'level' && l.levelid === m[2]) return l;
      }
    }
    return null;
  }
  async handle(route: Route): Promise<void> {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const reply = (a: { status: number; contentType?: string; body: string }) => route.fulfill({ ...a, headers: CORS });
    const body = () => {
      try {
        return req.postDataJSON();
      } catch {
        return null;
      }
    };
    if (method === 'POST' && path === '/curriculum') {
      const rows = Object.values(this.rows).map((r: any) => ({ curriculumid: r.curriculumid, curriculumname: r.curriculumname, countryid: [], subjectid: '', publicationstatus: 'published', publishedat: '2026-10-14T12:00:00.000Z', state: 'published' }));
      return reply(json(200, { error: false, data: { data: rows, total: rows.length, pageindex: 1, pagesize: 10 } }));
    }
    if (method === 'DELETE' && /^\/curriculum\/[^/]+$/.test(path)) {
      this.calls.push({ method, path, body: null });
      return reply(json(200, { error: false, data: { push: { status: 'pushed', message: 'Deleted. The learner server has it.' } } }));
    }
    const tr = /^\/translations\/([^/]+)\/([^/]+)$/.exec(path);
    if (method === 'GET' && tr) {
      this.translationReads.push(`${tr[1]}/${tr[2]}`);
      // as central does: a translation is stale when the row's text is no longer the one it was translated from (`from`)
      const row = tr[1] === 'curriculums' ? this.rows[tr[2]] : this.find(`/${tr[1] === 'levels' ? 'level' : 'grade'}/${tr[2]}`);
      const translations = (this.translations[`${tr[1]}/${tr[2]}`] ?? []).map(({ from, ...t }) => (from === undefined ? t : { ...t, stale: row?.[t.field] !== from }));
      return reply(json(200, { error: false, data: { tablename: tr[1], rowid: tr[2], contentlanguage: 'en', translations } }));
    }
    const tree = /^\/curriculum\/tree\/(.+)$/.exec(path);
    if (method === 'GET' && tree) {
      const found = this.rows[tree[1]];
      return found ? reply(json(200, { error: false, data: [found] })) : reply(json(400, { error: true, errormessage: 'x', fields: [] }));
    }
    const pub = /^\/curriculum\/publication\/(.+)$/.exec(path);
    if (method === 'GET' && pub) return reply(json(200, { error: false, data: { curriculumid: pub[1], publicationstatus: 'published', publishedat: null, changedsincepublish: true, problem: null, publicationid: null, pending: this.pending, latest: null, translationcoverage: null } }));
    const one = /^\/curriculum\/([^/]+)$/.exec(path);
    if (method === 'GET' && one && this.rows[one[1]]) return reply(json(200, { error: false, data: this.rows[one[1]] }));
    if (method === 'PATCH' && /^\/(grade|level|curriculum)\//.test(path)) {
      this.calls.push({ method, path, body: body() });
      const row = /^\/curriculum\//.test(path) ? this.rows[path.split('/')[2]] : this.find(path);
      Object.assign(row, body());
      return reply(json(200, { error: false, data: row }));
    }
    if (method === 'GET' && path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
    if (method === 'POST' && path === '/country') return reply(json(200, { error: false, data: { data: [{ countryid: 'k-1', countryname: 'Testland' }] } }));
    if (method === 'POST' && path === '/subject') return reply(json(200, { error: false, data: { data: [{ subjectid: 's-1', subjectname: 'Design' }] } }));
    return reply(json(200, { error: false, data: [] }));
  }
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function signedIn(page: Page, central: Central, permissions: string[] = PERMS): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const payload = { lmsuserid: 'u-1', lmsusername: 'author@example.com', firstname: 'Ana', lastname: 'Author', lmsuserrole: ADMIN_ROLE, permissions, organisationid: 'o-1', isplatform: false, iat: now, exp: now + 3600 };
  const [alg, p, h] = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature`.split('.');
  await page.addInitScript(
    ([a, pp, hh]) => {
      for (const k of ['access', 'refresh']) {
        sessionStorage.setItem(`lms_${k}_alg`, a);
        sessionStorage.setItem(`lms_${k}_payload`, pp);
        sessionStorage.setItem(`lms_${k}_hash`, hh);
      }
    },
    [alg, p, h],
  );
  await page.route(`${API_URL}/**`, (route) => central.handle(route));
}

const notices = (page: Page) => page.locator('.ant-notification-notice');
const settled = (page: Page) => page.evaluate(() => new Promise<void>((done) => setTimeout(done, 500)));
async function open(page: Page, id: string, query = ''): Promise<void> {
  await page.goto(`/curriculum/workspace/${id}${query}`);
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('tree-row').first()).toBeVisible();
}
const patches = (c: Central) => c.calls.filter((x) => x.method === 'PATCH');
const shot = async (page: Page, name: string) => {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.evaluate(() => document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }));
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};
/** A Khmer translation made from the text `from` (the row's text at the time): it is stale as soon as the row's text differs. */
const kmTranslation = (table: string, rowid: string, field: string, text: string, from?: string, stale = false) => ({
  from,
  translationid: `t-${rowid}-${field}`,
  tablename: table,
  rowid,
  field,
  subkey: '',
  language: 'km',
  text,
  sourcehash: 'h',
  lastupdated: '2026-10-14T12:00:00.000Z',
  stale,
});

test.describe('the workspace: safe live editing', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a module and a grade each have a Translations panel, for the right table and row', async ({ page }) => {
    central.translations['levels/m1'] = [kmTranslation('levels', 'm1', 'levelname', KM_TEXT)];
    await open(page, 'c-1', '?node=level:m1');
    const button = page.getByTestId('node-card').getByTestId('open-translations');
    await expect(button).toBeVisible();
    await button.click();
    await expect(page.getByTestId('translations-panel')).toBeVisible();
    await expect(page.getByTestId('translations-panel')).toContainText('this module');
    await expect(page.getByTestId('input-levelname')).toHaveValue(KM_TEXT);
    expect(central.translationReads).toEqual(['levels/m1']);
    await shot(page, '1-module-translations-open');
    await page.getByTestId('close-translations').click();
    await open(page, 'c-1', '?node=grade:g1');
    await page.getByTestId('node-card').getByTestId('open-translations').click();
    await expect(page.getByTestId('translations-panel')).toContainText('this track');
    expect(central.translationReads).toEqual(['levels/m1', 'grades/g1']);
  });

  test('without the right to change a grade or module there is no Translations button', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, ['view_curriculum', 'view_lesson']);
    await open(page, 'c-1', '?node=level:m1');
    await expect(page.getByTestId('node-card')).toBeVisible();
    await expect(page.getByTestId('open-translations')).toHaveCount(0);
  });

  const NOTE = 'Update the Khmer too. Until you do, learners see the new text in English.';

  test('a rename of a module with a Khmer name says to update the Khmer; a points change or a text with no translation says nothing', async ({ page }) => {
    central.translations['levels/m1'] = [kmTranslation('levels', 'm1', 'levelname', KM_TEXT, M1)];
    await open(page, 'c-1', '?node=level:m1');
    await page.getByTestId('node-name').fill('ម៉ូឌុលថ្មី');
    await page.getByTestId('node-save').click();
    await expect(notices(page).first()).toContainText(`Changes saved. ${NOTE}`);
    await shot(page, '2-note-after-rename');
    // only the description, which has no translation: the plain notice
    await page.locator('.ant-notification-notice-close').first().click();
    await page.getByTestId('node-description').fill('ពិពណ៌នាថ្មី');
    await page.getByTestId('node-save').click();
    await expect(notices(page).last()).toHaveText(/Changes saved$/);
    await expect(notices(page).last()).not.toContainText('Update the');
    // a module with no translation at all
    await open(page, 'c-1', '?node=level:m2');
    await page.getByTestId('node-name').fill('ម៉ូឌុលពីរថ្មី');
    await page.getByTestId('node-save').click();
    await expect(notices(page).last()).toContainText('Changes saved');
    await expect(notices(page).last()).not.toContainText('Update the');
  });

  test('a grade and the curriculum say it too, and a points-only change does not', async ({ page }) => {
    central.translations['grades/g1'] = [kmTranslation('grades', 'g1', 'gradedescription', KM_TEXT, `ពិពណ៌នា ${G1}`)];
    central.translations['curriculums/c-1'] = [kmTranslation('curriculums', 'c-1', 'curriculumname', KM_TEXT, CUR)];
    await open(page, 'c-1', '?node=grade:g1');
    await page.getByTestId('node-pass').fill('800');
    await page.getByTestId('node-save').click();
    await expect(notices(page).first()).toHaveText(/Changes saved$/);
    expect(central.translationReads).toEqual([]);
    await page.getByTestId('node-description').fill('ពិពណ៌នាថ្នាក់ថ្មី');
    await page.getByTestId('node-save').click();
    await expect(notices(page).filter({ hasText: `Changes saved. ${NOTE}` })).toHaveCount(1);
    await open(page, 'c-1');
    await page.getByTestId('settings-name').fill('ការថែទាំថ្មី');
    await page.getByTestId('settings-save').click();
    await expect(notices(page).filter({ hasText: `Changes saved. ${NOTE}` })).toHaveCount(1);
  });

  test('a module name put back to what was translated says nothing; a changed one says so; a cleared description says nothing', async ({ page }) => {
    central.translations['levels/m1'] = [kmTranslation('levels', 'm1', 'levelname', KM_TEXT, M1), kmTranslation('levels', 'm1', 'leveldescription', KM_TEXT, `ពិពណ៌នា ${M1}`)];
    await open(page, 'c-1', '?node=level:m1');
    await page.getByTestId('node-name').fill('ម៉ូឌុលថ្មី');
    await page.getByTestId('node-save').click();
    await expect(notices(page).filter({ hasText: `Changes saved. ${NOTE}` })).toHaveCount(1);
    // the name goes back to the text the Khmer was made from: the Khmer is up to date again, and the notice does not say otherwise
    await page.getByTestId('node-name').fill(M1);
    await page.getByTestId('node-save').click();
    await expect.poll(() => patches(central).length).toBe(2);
    await expect(notices(page).filter({ hasText: /Changes saved$/ })).toHaveCount(1);
    await expect(notices(page).filter({ hasText: 'Update the' })).toHaveCount(1);
    // a description cleared out: there is no new text for learners to read in English, so no notice
    await page.getByTestId('node-description').fill('');
    await page.getByTestId('node-save').click();
    await expect.poll(() => patches(central).length).toBe(3);
    await settled(page);
    await expect(notices(page).filter({ hasText: 'Update the' })).toHaveCount(1);
    await expect(notices(page).filter({ hasText: /Changes saved$/ })).toHaveCount(2);
  });

  test('the publish drawer counts modules and grades with the organisation\'s words, not "other changes"', async ({ page }) => {
    const none = { added: 0, changed: 0, removed: 0 };
    central.pending = {
      previous: 'p-0',
      counts: {},
      changes: { lessons: { ...none, changed: 1 }, levels: { ...none, changed: 1 }, grades: { ...none, changed: 1 } },
      affected: { lessons: { added: [], removed: [], changed: [{ id: 's1', name: 'មេរៀន' }] }, questions: { added: [], removed: [], changed: [] }, truncated: false },
      shared: [],
    };
    await open(page, 'c-1');
    await page.getByTestId('publish-curriculum').click();
    await expect(page.getByTestId('publish-total')).toHaveText('1 lesson changed, 1 module changed, 1 track changed');
    await expect(page.getByTestId('publish-total')).not.toContainText('other');
    await shot(page, '3-publish-drawer');
  });

  const MODULE_WARNING = "After you publish, learners' percentages are worked out of the new points. Learners who already finished this module may show as unfinished.";

  test('a changed quiz points or pass mark of a module asks first; Cancel sends nothing, Save changes sends it; a name alone does not ask', async ({ page }) => {
    await open(page, 'c-1', '?node=level:m1');
    await page.getByTestId('node-quiz').fill('300');
    await page.getByTestId('node-save').click();
    await expect(page.getByTestId('node-save-confirm-text')).toHaveText(MODULE_WARNING);
    await shot(page, '4-points-warning');
    expect(patches(central)).toHaveLength(0);
    await page.getByTestId('node-save-confirm-cancel').click();
    await expect(page.getByTestId('node-save-confirm')).toHaveCount(0);
    await settled(page);
    expect(patches(central)).toHaveLength(0);
    await expect(page.getByTestId('node-quiz')).toHaveValue('300');
    // typing again withdraws the question; saving asks again, and the answer sends the one request
    await page.getByTestId('node-save').click();
    await page.getByTestId('node-pass').fill('650');
    await expect(page.getByTestId('node-save-confirm')).toHaveCount(0);
    await page.getByTestId('node-save').click();
    await page.getByTestId('node-save-confirm-ok').click();
    await expect(notices(page).first()).toContainText('Changes saved');
    expect(patches(central).map((c) => c.body)).toEqual([{ quiz_points: 300, passing_points: 650 }]);
    // a rename asks nothing
    await page.getByTestId('node-name').fill('ម៉ូឌុលថ្មីទៀត');
    await page.getByTestId('node-save').click();
    await expect(page.getByTestId('node-save-confirm')).toHaveCount(0);
    await expect.poll(() => patches(central).length).toBe(2);
  });

  const MODULE_PASS_MARK_WARNING = 'After you publish, learners who already finished this module may show as unfinished.';

  test('the pass mark alone asks, in words that leave out the percentages, and Escape closes the question without saving', async ({ page }) => {
    await open(page, 'c-1', '?node=level:m1');
    await page.getByTestId('node-pass').fill('500');
    await page.getByTestId('node-save').click();
    await expect(page.getByTestId('node-save-confirm-text')).toHaveText(MODULE_PASS_MARK_WARNING);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('node-save-confirm')).toHaveCount(0);
    expect(patches(central)).toHaveLength(0);
    // the quiz points as well: the whole question again
    await page.getByTestId('node-quiz').fill('300');
    await page.getByTestId('node-save').click();
    await expect(page.getByTestId('node-save-confirm-text')).toHaveText(MODULE_WARNING);
  });

  test('Discard closes the points question and puts the typed values back', async ({ page }) => {
    await open(page, 'c-1', '?node=level:m1');
    await page.getByTestId('node-quiz').fill('300');
    await page.getByTestId('node-save').click();
    await expect(page.getByTestId('node-save-confirm')).toBeVisible();
    await page.getByTestId('node-discard').click();
    await expect(page.getByTestId('node-save-confirm')).toHaveCount(0);
    await expect(page.getByTestId('node-quiz')).toHaveValue('200');
    await settled(page);
    expect(patches(central)).toHaveLength(0);
  });

  test('a grade\'s pass mark saves without a question', async ({ page }) => {
    await open(page, 'c-1', '?node=grade:g1');
    await page.getByTestId('node-pass').fill('800');
    await page.getByTestId('node-save').click();
    await expect(notices(page).first()).toContainText('Changes saved');
    await expect(page.getByTestId('node-save-confirm')).toHaveCount(0);
    expect(patches(central).map((c) => c.body)).toEqual([{ passing_points: 800 }]);
  });

  test('deleting a curriculum from the list says learners lose it now, without a publish, and that it cannot be undone', async ({ page }) => {
    await page.goto('/curriculum/index');
    const del = page.getByTestId('delete-row').first();
    await expect(del).toBeVisible();
    await del.click();
    await expect(page.locator('.ant-popover')).toContainText("Learners lose it now, without a publish. This can't be undone.");
    await shot(page, '6-delete-curriculum');
    // Cancel sends nothing
    await page.locator('.ant-popover').getByRole('button', { name: 'Cancel' }).click();
    await settled(page);
    expect(central.calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);
    await del.click();
    await page.locator('.ant-popover').getByRole('button', { name: 'OK' }).click();
    await expect.poll(() => central.calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['/curriculum/c-1']);
  });
});
