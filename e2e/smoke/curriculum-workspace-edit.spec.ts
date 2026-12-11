import { mkdirSync } from 'node:fs';
import { Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, second half: the settings card and its saves, the subject picker, the publish button, the empty
 * curriculum, the new-curriculum form, the old routes and the one Curricula entry in the menu. Every answer is a mocked route
 * and the session is a token written into session storage: no API, no sign-in, no database. Names are invented, in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const PERMS = ['view_curriculum', 'update_curriculum', 'create_curriculum', 'publish_curriculum', 'create_subject', 'create_grade', 'create_level', 'view_lesson'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

const NAME = 'ការថែទាំអតិថិជន';
const NAME2 = 'ការថែទាំថ្មី';
const DESC2 = 'ជំនាញមូលដ្ឋានថ្មីសម្រាប់បុគ្គលិក';

const lesson = (id: string, order = 1) => ({ lessonid: id, lessonname: `មេរៀន ${id}`, lessonorder: order, lessonstatus: true, isdeleted: false, state: 'never' });
const level = (id: string, lessons: unknown[]) => ({ levelid: id, levelname: `ម៉ូឌុល ${id}`, levelorder: 1, levelstatus: true, isdeleted: false, state: 'never', lessons, levelquiz: { questioncount: 0 } });
const grade = (id: string, levels: unknown[]) => ({ gradeid: id, gradename: `ថ្នាក់ ${id}`, gradeorder: 1, gradestatus: true, isdeleted: false, state: 'never', levels });
const labels = (hide: boolean) => ({
  hideSingleItemTiers: hide,
  labelsresolved: {
    curriculum: { en: { one: 'Programme', other: 'Programmes' } },
    grade: { en: { one: 'Track', other: 'Tracks' } },
    level: { en: { one: 'Module', other: 'Modules' } },
    lesson: { en: { one: 'Lesson', other: 'Lessons' } },
  },
});
const base = (id: string, name: string, extra: Record<string, unknown>) => ({
  curriculumid: id,
  curriculumname: name,
  curriculumdescription: 'ជំនាញមូលដ្ឋាន',
  curriculumstatus: true,
  isdeleted: false,
  organisationid: 'o-1',
  state: 'never',
  publicationstatus: 'never',
  publishedat: null,
  labels: labels(false),
  countryid: ['k-1'],
  subjectid: 's-1',
  levelrecognition: 'award',
  graderecognition: 'certificate',
  curriculumrecognition: 'none',
  ...extra,
});

interface Call {
  method: string;
  path: string;
  body: any;
}

class Central {
  rows: Record<string, any> = {
    'c-full': base('c-full', NAME, { grades: [grade('g1', [level('m1', [lesson('s1')])])] }),
    'c-nolesson': base('c-nolesson', 'គ្មានមេរៀន', { grades: [grade('g2', [level('m2', [])])] }),
    'c-nosub': base('c-nosub', 'គ្មានមុខវិជ្ជា', { grades: [grade('g4', [level('m4', [lesson('s4')])])], subjectid: null }),
    'c-empty': base('c-empty', 'ទទេ', { grades: [], labels: labels(false) }),
    'c-hidden-empty': base('c-hidden-empty', 'ទទេលាក់', { grades: [grade('g3', [])], labels: labels(true) }),
  };
  calls: Call[] = [];
  subjects = [
    { subjectid: 's-1', subjectname: 'Design' },
    { subjectid: 's-2', subjectname: 'ភាសាខ្មែរ' },
  ];
  countries = [
    { countryid: 'k-1', countryname: 'Testland' },
    { countryid: 'k-2', countryname: 'Otherland' },
  ];
  patchAnswer: { status: number; body: unknown } | null = null;
  subjectAnswer: { status: number; body: unknown } | null = null;
  /** Milliseconds the single-curriculum read waits before answering (the read after a save). */
  getDelay = 0;
  createAnswer: { status: number; body: unknown } | null = null;
  overview: { status: number; body: unknown } | null = null;
  preset: string | null = 'company';
  published = false;

  private tree(id: string) {
    const r = this.rows[id];
    return r && this.published && id === 'c-full' ? { ...r, publicationstatus: 'published', state: 'published', publishedat: '2026-10-14T12:00:00.000Z' } : r;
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
    const tree = /^\/curriculum\/tree\/(.+)$/.exec(path);
    if (method === 'GET' && tree) {
      const found = this.tree(tree[1]);
      return found ? reply(json(200, { error: false, data: [found] })) : reply(json(400, { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [] }));
    }
    if (method === 'POST' && path === '/curriculum') {
      const rows = Object.values(this.rows).map((r: any) => ({ curriculumid: r.curriculumid, curriculumname: r.curriculumname, countryid: [], subjectid: '' }));
      return reply(json(200, { error: false, data: { data: rows, total: rows.length, pageindex: 1, pagesize: 10 } }));
    }
    const pub = /^\/curriculum\/publication\/(.+)$/.exec(path);
    if (method === 'GET' && pub) {
      if (this.overview) return reply(json(this.overview.status, this.overview.body));
      return reply(json(200, { error: false, data: { curriculumid: pub[1], publicationstatus: 'never', publishedat: null, changedsincepublish: false, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    }
    if (method === 'PUT' && /^\/curriculum\/publish\//.test(path)) {
      this.calls.push({ method, path, body: body() });
      this.published = true;
      return reply(json(200, { error: false, data: { publicationid: 'p-1', push: { status: 'sent' } } }));
    }
    const one = /^\/curriculum\/([^/]+)$/.exec(path);
    if (method === 'GET' && one && this.rows[one[1]] && this.getDelay) await new Promise((done) => setTimeout(done, this.getDelay));
    if (method === 'GET' && one && this.rows[one[1]]) return reply(json(200, { error: false, data: this.rows[one[1]] }));
    if (method === 'PATCH' && one) {
      this.calls.push({ method, path, body: body() });
      if (this.patchAnswer) return reply(json(this.patchAnswer.status, this.patchAnswer.body));
      Object.assign(this.rows[one[1]], body());
      return reply(json(200, { error: false, data: this.rows[one[1]] }));
    }
    if (method === 'POST' && path === '/curriculum/create') {
      this.calls.push({ method, path, body: body() });
      if (this.createAnswer) return reply(json(this.createAnswer.status, this.createAnswer.body));
      const b = body();
      this.rows['c-new'] = base('c-new', b.curriculumname, { grades: [], curriculumdescription: b.curriculumdescription, countryid: b.countryid, subjectid: b.subjectid });
      return reply(json(200, { error: false, data: { curriculumid: 'c-new' } }));
    }
    if (method === 'POST' && path === '/country') return reply(json(200, { error: false, data: { data: this.countries } }));
    if (method === 'POST' && path === '/subject') return reply(json(200, { error: false, data: { data: this.subjects } }));
    if (method === 'POST' && path === '/subject/create') {
      this.calls.push({ method, path, body: body() });
      if (this.subjectAnswer) return reply(json(this.subjectAnswer.status, this.subjectAnswer.body));
      const row = { subjectid: 's-new', subjectname: body().subjectname };
      this.subjects.push(row);
      return reply(json(200, { error: false, data: row }));
    }
    if (method === 'GET' && path === '/organisation/mine') {
      return reply(json(200, { error: false, data: this.preset ? { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: this.preset } : null }));
    }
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
const nav = (page: Page) => page.locator('nav[aria-label="Main"]');
async function open(page: Page, id: string): Promise<void> {
  await page.goto(`/curriculum/workspace/${id}`);
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('settings-name')).toBeVisible();
}
const save = (page: Page) => page.getByTestId('settings-save');

test.describe('the workspace: settings, publish, empty curriculum', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('the card shows what is stored, and Save is disabled until something changes', async ({ page }) => {
    await open(page, 'c-full');
    await expect(page.getByTestId('settings-name')).toHaveValue(NAME);
    await expect(page.getByTestId('settings-description')).toHaveValue('ជំនាញមូលដ្ឋាន');
    await expect(page.getByTestId('subject-input')).toHaveValue('Design');
    await expect(page.getByTestId('country-option').filter({ hasText: 'Testland' }).locator('input')).toBeChecked();
    await expect(page.getByTestId('country-option').filter({ hasText: 'Otherland' }).locator('input')).not.toBeChecked();
    await expect(page.getByTestId('recognition-section')).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await expect(page.getByTestId('settings-discard')).toBeDisabled();
    await page.getByTestId('settings-name').fill(NAME2);
    await expect(save(page)).toBeEnabled();
  });

  test('saving the name sends only the name, shows one success notice, and updates the header and the breadcrumb', async ({ page }) => {
    await open(page, 'c-full');
    await page.getByTestId('settings-name').fill(NAME2);
    await save(page).click();
    await expect(page.getByTestId('workspace-title')).toHaveText(NAME2);
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('li').last()).toHaveText(NAME2);
    const patches = central.calls.filter((c) => c.method === 'PATCH');
    expect(patches).toHaveLength(1);
    expect(patches[0].path).toBe('/curriculum/c-full');
    expect(patches[0].body).toEqual({ curriculumname: NAME2 });
    await settled(page);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page)).toContainText('Changes saved');
    await expect(save(page)).toBeDisabled();
    await expect(page.getByTestId('settings-name')).toHaveValue(NAME2);
  });

  test('Khmer name and description are saved as typed and shown again', async ({ page }) => {
    await open(page, 'c-full');
    await page.getByTestId('settings-name').fill(NAME2);
    await page.getByTestId('settings-description').fill(DESC2);
    await save(page).click();
    await expect(page.getByTestId('workspace-title')).toHaveText(NAME2);
    expect(central.calls.find((c) => c.method === 'PATCH')!.body).toEqual({ curriculumname: NAME2, curriculumdescription: DESC2 });
    await page.reload();
    await expect(page.getByTestId('settings-description')).toHaveValue(DESC2);
    await expect(page.getByTestId('settings-name')).toHaveValue(NAME2);
  });

  test('saving countries sends the country list and nothing else', async ({ page }) => {
    await open(page, 'c-full');
    await page.getByTestId('country-option').filter({ hasText: 'Otherland' }).locator('input').check();
    await save(page).click();
    await expect.poll(() => central.calls.length).toBe(1);
    expect(central.calls[0].body).toEqual({ countryid: ['k-1', 'k-2'] });
    await page.getByTestId('country-option').filter({ hasText: 'Testland' }).locator('input').uncheck();
    await page.getByTestId('country-option').filter({ hasText: 'Otherland' }).locator('input').uncheck();
    await save(page).click();
    await expect(page.getByTestId('settings-countries-error')).toHaveText('Choose at least one country.');
    expect(central.calls).toHaveLength(1);
  });

  test('changing one recognition tier sends only that tier', async ({ page }) => {
    await open(page, 'c-full');
    await page.getByTestId('recognition-levelrecognition').click();
    await page.locator('.ant-select-dropdown:visible .ant-select-item-option', { hasText: 'Certificate' }).click();
    await save(page).click();
    await expect.poll(() => central.calls.length).toBe(1);
    expect(central.calls[0].body).toEqual({ levelrecognition: 'certificate' });
  });

  test('a refusal (a duplicate name) shows the API\'s reason once, and the form keeps what was typed', async ({ page }) => {
    central.patchAnswer = {
      status: 400,
      body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'curriculumname', message: 'A curriculum with this name already exists.' }] },
    };
    await open(page, 'c-full');
    await page.getByTestId('settings-name').fill(NAME2);
    await save(page).click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page)).toContainText('A curriculum with this name already exists.');
    await settled(page);
    expect(await notices(page).count(), 'one notice, not two').toBe(1);
    await expect(page.getByTestId('settings-name')).toHaveValue(NAME2);
    await expect(page.getByTestId('workspace-title')).toHaveText(NAME);
    await expect(save(page)).toBeEnabled();
  });

  test('a taken name is central\'s 409: one notice with its sentence, nothing saved, the form keeps what was typed', async ({ page }) => {
    central.patchAnswer = { status: 409, body: { error: true, code: 'ALREADY_EXISTS', errormessage: 'That curriculum already exists.' } };
    await open(page, 'c-full');
    await page.getByTestId('settings-name').fill(NAME2);
    await save(page).click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page)).toContainText('That curriculum already exists.');
    await settled(page);
    expect(await notices(page).count(), 'one notice, not two').toBe(1);
    await expect(page.getByTestId('settings-name')).toHaveValue(NAME2);
    await expect(save(page)).toBeEnabled();
  });

  test('a name with special characters is refused before anything is sent; Discard puts the fields back', async ({ page }) => {
    await open(page, 'c-full');
    await page.getByTestId('settings-name').fill('Skills & more');
    await save(page).click();
    await expect(page.getByTestId('settings-name-error')).toHaveText('Special characters are not allowed.');
    await expect(page.getByTestId('settings-name')).toHaveAttribute('aria-invalid', 'true');
    expect(central.calls).toHaveLength(0);
    await page.getByTestId('settings-discard').click();
    await expect(page.getByTestId('settings-name')).toHaveValue(NAME);
    await expect(page.getByTestId('settings-name-error')).toHaveCount(0);
    await expect(save(page)).toBeDisabled();
  });

  test('the subject picker filters, selects, and with permission adds a new subject that is then saved', async ({ page }) => {
    await open(page, 'c-full');
    const input = page.getByTestId('subject-input');
    await input.click();
    await expect(page.getByTestId('subject-option')).toHaveText(['Design', 'ភាសាខ្មែរ']);
    await input.fill('ខ្មែរ');
    await expect(page.getByTestId('subject-option')).toHaveText(['ភាសាខ្មែរ']);
    await input.fill('Coaching');
    await expect(page.getByTestId('subject-add')).toHaveText('+ Add "Coaching" as a new subject');
    await page.getByTestId('subject-add').click();
    expect(central.calls.find((c) => c.path === '/subject/create')!.body).toEqual({ subjectname: 'Coaching' });
    await expect(input).toHaveValue('Coaching');
    await save(page).click();
    await expect.poll(() => central.calls.filter((c) => c.method === 'PATCH').length).toBe(1);
    expect(central.calls.find((c) => c.method === 'PATCH')!.body).toEqual({ subjectid: 's-new' });
  });

  test('without create_subject the picker offers no add option, and says where subjects are managed', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, PERMS.filter((p) => p !== 'create_subject'));
    await open(page, 'c-full');
    await page.getByTestId('subject-input').fill('Coaching');
    await expect(page.getByTestId('subject-none')).toHaveText('No subject matches.');
    await expect(page.getByTestId('subject-add')).toHaveCount(0);
    await expect(page.getByTestId('subject-help')).toContainText('Administration › Subjects');
  });

  test('the subject picker works from the keyboard', async ({ page }) => {
    await open(page, 'c-full');
    await page.getByTestId('subject-input').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('subject-input')).toHaveValue('Design');
    await page.getByTestId('subject-input').fill('ខ្មែរ');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('subject-input')).toHaveValue('ភាសាខ្មែរ');
    await expect(page.getByTestId('subject-list')).toHaveCount(0);
  });

  test('Publish is disabled with its reason on a curriculum with no lesson, and enabled with one; the drawer opens and a publish reloads the page state', async ({ page }) => {
    await open(page, 'c-nolesson');
    const button = page.getByTestId('publish-curriculum');
    await expect(button).toBeDisabled();
    await expect(page.getByTestId('publish-reason')).toHaveText('Add at least one lesson to publish');
    await expect(button).toHaveAttribute('title', 'Add at least one lesson to publish');
    await expect(button).toHaveAttribute('aria-describedby', 'publish-reason');

    await open(page, 'c-full');
    await expect(page.getByTestId('publish-curriculum')).toBeEnabled();
    await expect(page.getByTestId('publish-reason')).toHaveCount(0);
    await page.getByTestId('publish-curriculum').click();
    await expect(page.getByTestId('publish-drawer')).toBeVisible();
    await expect(page.getByTestId('publish-title')).toHaveText(NAME);
    await expect(page.getByTestId('confirm-publish')).toBeEnabled();
    await page.getByTestId('confirm-publish').click();
    await expect(page.getByTestId('workspace').getByTestId('publication-pill')).toHaveText(/Published/);
    expect(central.calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
  });

  test('a user without publish_curriculum has no Publish button', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, PERMS.filter((p) => p !== 'publish_curriculum'));
    await open(page, 'c-full');
    await expect(page.getByTestId('publish-curriculum')).toHaveCount(0);
  });

  test('the header says how many changes are waiting when the overview counts them, and leaves it out when it cannot', async ({ page }) => {
    central.overview = {
      status: 200,
      body: {
        error: false,
        data: {
          curriculumid: 'c-full', publicationstatus: 'published', publishedat: '2026-10-14T12:00:00.000Z', changedsincepublish: true, problem: null, publicationid: 'p0', latest: null, translationcoverage: null,
          pending: { previous: 'p0', counts: {}, changes: { lessons: { added: 1, changed: 2, removed: 0 }, questions: { added: 0, changed: 0, removed: 1 } }, affected: { lessons: { added: [], removed: [], changed: [] }, questions: { added: [], removed: [], changed: [] }, truncated: false }, shared: [] },
        },
      },
    };
    central.rows['c-full'] = { ...central.rows['c-full'], publicationstatus: 'published', state: 'changed', publishedat: '2026-10-14T12:00:00.000Z' };
    await open(page, 'c-full');
    await expect(page.getByTestId('changes-waiting')).toHaveText('4 changes waiting');
    central.overview = { status: 500, body: { error: true, errormessage: 'The state is not available.' } };
    await open(page, 'c-nolesson');
    await expect(page.getByTestId('workspace-title')).toBeVisible();
    await settled(page);
    await expect(page.getByTestId('changes-waiting')).toHaveCount(0);
    expect(await notices(page).count(), 'a failed overview read says nothing').toBe(0);
  });

  test('a never-published curriculum shows no change count even when the overview carries one', async ({ page }) => {
    central.overview = {
      status: 200,
      body: {
        error: false,
        data: {
          curriculumid: 'c-full', publicationstatus: 'never', publishedat: null, changedsincepublish: false, problem: null, publicationid: null, latest: null, translationcoverage: null,
          pending: { previous: null, counts: {}, changes: { lessons: { added: 5, changed: 0, removed: 0 } }, affected: { lessons: { added: [], removed: [], changed: [] }, questions: { added: [], removed: [], changed: [] }, truncated: false }, shared: [] },
        },
      },
    };
    await open(page, 'c-full');
    await expect(page.getByTestId('publication-pill')).toHaveText('Never published');
    await settled(page);
    await expect(page.getByTestId('changes-waiting')).toHaveCount(0);
  });

  test('a curriculum with no subject shows it as required, and Save stays disabled until one is chosen; the save then carries the subject', async ({ page }) => {
    await open(page, 'c-nosub');
    await expect(page.getByTestId('subject-input')).toHaveValue('');
    await expect(page.getByTestId('settings-subject-error')).toHaveText('Choose a subject.');
    await expect(page.getByTestId('subject-input')).toHaveAttribute('aria-invalid', 'true');
    await page.getByTestId('settings-name').fill(NAME2);
    await expect(save(page)).toBeDisabled();
    await page.getByTestId('subject-input').click();
    await page.getByTestId('subject-option').first().click();
    await expect(page.getByTestId('settings-subject-error')).toHaveCount(0);
    await expect(save(page)).toBeEnabled();
    await save(page).click();
    await expect.poll(() => central.calls.filter((c) => c.method === 'PATCH').length).toBe(1);
    expect(central.calls.find((c) => c.method === 'PATCH')!.body).toEqual({ curriculumname: NAME2, subjectid: 's-1' });
  });

  test('a duplicate subject (409) is one notice with its sentence, the typed text stays and nothing is selected', async ({ page }) => {
    central.subjectAnswer = { status: 409, body: { error: true, code: 'ALREADY_EXISTS', errormessage: 'That subject already exists.' } };
    await open(page, 'c-full');
    const input = page.getByTestId('subject-input');
    await input.click();
    await input.fill('Coaching');
    await page.getByTestId('subject-add').click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page)).toContainText('That subject already exists.');
    await settled(page);
    expect(await notices(page).count(), 'one notice, not two').toBe(1);
    await expect(input).toHaveValue('Coaching');
    await expect(page.getByTestId('subject-add')).toBeVisible();
    await expect(save(page)).toBeDisabled();
  });

  test('without update_curriculum the card is read-only: every field and the recognition selects are disabled, and there is no Save or Discard', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, PERMS.filter((p) => p !== 'update_curriculum'));
    await open(page, 'c-full');
    await expect(page.getByTestId('recognition-section')).toBeVisible();
    await expect(page.getByTestId('settings-name')).toBeDisabled();
    await expect(page.getByTestId('settings-description')).toBeDisabled();
    await expect(page.getByTestId('subject-input')).toBeDisabled();
    await expect(page.getByTestId('country-option').locator('input').first()).toBeDisabled();
    await expect(page.getByTestId('country-option').locator('input').nth(1)).toBeDisabled();
    for (const field of ['levelrecognition', 'graderecognition', 'curriculumrecognition']) {
      await expect(page.getByTestId(`recognition-${field}`)).toHaveClass(/ant-select-disabled/);
    }
    await expect(save(page)).toHaveCount(0);
    await expect(page.getByTestId('settings-discard')).toHaveCount(0);
  });

  test('the subject list: no active descendant when it has no option, and the help text is outside the listbox', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, PERMS.filter((p) => p !== 'create_subject'));
    await open(page, 'c-full');
    const input = page.getByTestId('subject-input');
    await input.click();
    await expect(input).toHaveAttribute('aria-activedescendant', /subject-list-\d+-0/);
    await input.fill('zzz');
    await expect(page.getByTestId('subject-none')).toBeVisible();
    await expect(input).not.toHaveAttribute('aria-activedescendant', /.*/);
    await expect(page.getByTestId('subject-list').getByTestId('subject-help')).toHaveCount(0);
    await expect(page.getByTestId('subject-list')).not.toContainText('Learners see subjects');
    await expect(page.getByTestId('subject-help')).toBeVisible();
    expect(await page.getByTestId('subject-list').locator(':scope > :not([role="option"])').count(), 'only options inside the listbox').toBe(0);
  });

  test('the countries group carries its error by description, not aria-invalid on the fieldset', async ({ page }) => {
    await open(page, 'c-full');
    await page.getByTestId('country-option').filter({ hasText: 'Testland' }).locator('input').uncheck();
    await save(page).click();
    await expect(page.getByTestId('settings-countries-error')).toBeVisible();
    await expect(page.getByTestId('countries')).not.toHaveAttribute('aria-invalid', /.*/);
    await expect(page.getByTestId('countries')).toHaveAttribute('aria-describedby', 'settings-countries-error');
  });

  test('after a save the card stays on screen (never the loading state) and focus is on its heading, not the page', async ({ page }) => {
    await open(page, 'c-full');
    await page.getByTestId('settings-name').fill(NAME2);
    await page.evaluate(() => {
      (window as any).__loading = false;
      new MutationObserver(() => { if (document.querySelector('[data-testid="settings-loading"]')) (window as any).__loading = true; }).observe(document.body, { childList: true, subtree: true });
    });
    await save(page).click();
    await expect(page.getByTestId('workspace-title')).toHaveText(NAME2);
    await expect(save(page)).toBeDisabled();
    await expect(page.getByTestId('settings-heading')).toBeFocused();
    expect(await page.evaluate(() => (window as any).__loading), 'the card never showed its loading state').toBe(false);
  });

  test('while the read after a save is in flight, Save and the fields are locked: no second PATCH, one notice, then the saved values and a disabled Save', async ({ page }) => {
    await open(page, 'c-full');
    await page.getByTestId('settings-name').fill(NAME2);
    central.getDelay = 2000;
    await save(page).click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page)).toContainText('Changes saved');
    // the window: the PATCH is done, the read is not
    await expect(save(page)).toBeDisabled();
    await expect(save(page)).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByTestId('settings-name')).toBeDisabled();
    await expect(page.getByTestId('settings-description')).toBeDisabled();
    await expect(page.getByTestId('subject-input')).toBeDisabled();
    await expect(page.getByTestId('country-option').locator('input').first()).toBeDisabled();
    await expect(page.getByTestId('recognition-levelrecognition')).toHaveClass(/ant-select-disabled/);
    await save(page).click({ force: true });
    await page.getByTestId('settings-name').press('Enter').catch(() => undefined);
    // after it: the saved values, an editable form, Save disabled until a new change
    await expect(page.getByTestId('settings-name')).toBeEnabled({ timeout: 8000 });
    await expect(page.getByTestId('settings-name')).toHaveValue(NAME2);
    await expect(save(page)).toBeDisabled();
    await expect(save(page)).not.toHaveAttribute('aria-busy', /.*/);
    expect(central.calls.filter((c) => c.method === 'PATCH'), 'one PATCH').toHaveLength(1);
    expect(await notices(page).count(), 'one notice').toBe(1);
    central.getDelay = 0;
    await page.getByTestId('settings-name').fill('ឈ្មោះថ្មីទៀត');
    await expect(save(page)).toBeEnabled();
  });

  test('an empty curriculum: the state card, its words in the organisation\'s labels, the add link and the settings button', async ({ page }) => {
    await open(page, 'c-empty');
    await expect(page.getByTestId('empty-state')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'This programme is empty' })).toBeVisible();
    await expect(page.getByTestId('empty-body')).toHaveText('Start with a track. Inside it you add modules, and inside those, lessons. You can publish once there is at least one lesson.');
    await expect(page.getByTestId('not-visible')).toHaveText("Learners can't see this programme yet");
    await expect(page.getByTestId('publication-pill')).toHaveText('Never published');
    await expect(page.getByTestId('empty-add')).toHaveText('+ Add track');
    // the add opens a name field in the card, not the old create screen
    await page.getByTestId('empty-add').click();
    await expect(page.getByLabel('Track name', { exact: true }).and(page.locator('input'))).toBeFocused();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-empty$/);
    await page.getByTestId('add-cancel').click();
    await expect(page.getByTestId('empty-add')).toBeFocused();
    await expect(page.getByTestId('publish-curriculum')).toBeDisabled();
    await expect(page.locator('#children-h')).toHaveCount(0);
    await page.getByTestId('empty-settings').click();
    await expect(page.getByTestId('settings-heading')).toBeFocused();
  });

  test('an empty curriculum whose single grade is hidden offers to add a level, not a grade', async ({ page }) => {
    await open(page, 'c-hidden-empty');
    await expect(page.getByTestId('empty-add')).toHaveText('+ Add module');
    await page.getByTestId('empty-add').click();
    await expect(page.getByLabel('Module name', { exact: true }).and(page.locator('input'))).toBeFocused();
    await expect(page.getByTestId('empty-body')).toHaveText('Start with a module, then add lessons inside it. You can publish once there is at least one lesson.');
  });

  test('a curriculum with children has no empty state', async ({ page }) => {
    await open(page, 'c-full');
    await expect(page.getByTestId('empty-state')).toHaveCount(0);
    await expect(page.getByTestId('not-visible')).toHaveCount(0);
  });

  test('screenshots', async ({ page }) => {
    test.skip(!process.env.WS_SHOTS, 'set WS_SHOTS to a folder to write the screenshots');
    const dir = process.env.WS_SHOTS as string;
    mkdirSync(dir, { recursive: true });
    central.rows['c-full'] = { ...central.rows['c-full'], publicationstatus: 'published', state: 'changed', publishedat: '2026-10-14T12:00:00.000Z' };
    central.overview = {
      status: 200,
      body: { error: false, data: { curriculumid: 'c-full', publicationstatus: 'published', publishedat: '2026-10-14T12:00:00.000Z', changedsincepublish: true, problem: null, publicationid: 'p0', latest: null, translationcoverage: null, pending: { previous: 'p0', counts: {}, changes: { lessons: { added: 1, changed: 2, removed: 0 } }, affected: { lessons: { added: [], removed: [], changed: [] }, questions: { added: [], removed: [], changed: [] }, truncated: false }, shared: [] } } },
    };
    await open(page, 'c-full');
    await page.getByTestId('subject-input').click();
    await page.screenshot({ path: `${dir}/1b-w4-filled.png` });
    await page.keyboard.press('Escape');
    await nav(page).screenshot({ path: `${dir}/1b-nav.png` });
    await open(page, 'c-empty');
    await page.screenshot({ path: `${dir}/1b-w5-empty.png` });
    await page.goto('/curriculum/index');
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByTestId('new-curriculum')).toBeVisible();
    await page.getByTestId('new-name').fill('Coaching');
    await page.screenshot({ path: `${dir}/1b-w9-modal.png` });
  });
});

test.describe('the new-curriculum form, the old routes and the menu', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  const create = (page: Page) => page.getByRole('button', { name: 'Create', exact: true });
  const dialog = (page: Page) => page.getByTestId('new-curriculum');

  test('the form opens from the list, checks its fields, and creates into the workspace of the new curriculum', async ({ page }) => {
    await page.goto('/curriculum/index');
    await create(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
    await expect(page.getByRole('heading', { name: 'New curriculum' })).toBeVisible();
    await expect(page.getByTestId('new-curriculum-note')).toHaveText('It starts as a draft. Learners see nothing until you publish.');
    await expect(page.getByTestId('recognition-section')).toHaveCount(0);
    await expect(page.getByTestId('new-name')).toBeFocused();
    // nothing filled in: every required field says so and nothing is sent
    await page.getByTestId('new-curriculum-create').click();
    await expect(page.getByTestId('new-name-error')).toHaveText('Enter a name.');
    await expect(page.getByTestId('new-subject-error')).toHaveText('Choose a subject.');
    await expect(page.getByTestId('new-countries-error')).toHaveText('Choose at least one country.');
    expect(central.calls).toHaveLength(0);
    await page.getByTestId('new-name').fill(NAME2);
    await page.getByTestId('new-description').fill(DESC2);
    await page.getByTestId('subject-input').fill('ខ្មែរ');
    await page.getByTestId('subject-option').first().click();
    await page.getByTestId('country-option').filter({ hasText: 'Testland' }).locator('input').check();
    await page.getByTestId('new-curriculum-create').click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-new$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(NAME2);
    expect(central.calls.find((c) => c.path === '/curriculum/create')!.body).toEqual({
      curriculumname: NAME2,
      curriculumdescription: DESC2,
      countryid: ['k-1'],
      subjectid: 's-2',
      levelrecognition: 'award',
      graderecognition: 'none',
      curriculumrecognition: 'certificate',
    });
    await expect(dialog(page)).toHaveCount(0);
  });

  test('a refused create shows the API\'s reason once and keeps the form open', async ({ page }) => {
    central.createAnswer = {
      status: 400,
      body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'curriculumname', message: 'A curriculum with this name already exists.' }] },
    };
    await page.goto('/curriculum/index');
    await create(page).click();
    await expect(page.getByTestId('new-name')).toBeFocused(); // the focus trap has settled
    await page.getByTestId('new-name').fill(NAME2);
    await page.getByTestId('subject-input').fill('Design');
    await page.getByTestId('subject-option').first().click();
    await page.getByTestId('country-option').first().locator('input').check();
    await page.getByTestId('new-curriculum-create').click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page)).toContainText('A curriculum with this name already exists.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId('new-name')).toHaveValue(NAME2);
  });

  test('a taken name on create is one notice with the API\'s sentence and the form stays open', async ({ page }) => {
    central.createAnswer = { status: 409, body: { error: true, code: 'ALREADY_EXISTS', errormessage: 'That curriculum already exists.' } };
    await page.goto('/curriculum/index');
    await create(page).click();
    await expect(page.getByTestId('new-name')).toBeFocused(); // the focus trap has settled
    await page.getByTestId('new-name').fill(NAME2);
    await page.getByTestId('subject-input').fill('Design');
    await page.getByTestId('subject-option').first().click();
    await page.getByTestId('country-option').first().locator('input').check();
    await page.getByTestId('new-curriculum-create').click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page)).toContainText('That curriculum already exists.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(dialog(page)).toBeVisible();
  });

  test('Escape closes the form and focus goes back to the Create button; Tab stays inside the dialog', async ({ page }) => {
    await page.goto('/curriculum/index');
    await create(page).focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="new-curriculum"]')), `Tab ${i + 1} stays in the dialog`).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="new-curriculum"]'))).toBe(true);
    // the focus may be in the subject picker, whose first Escape closes its list; the form closes at the next one
    await page.keyboard.press('Escape');
    if (await dialog(page).count()) await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(create(page)).toBeFocused();
    expect(central.calls).toHaveLength(0);
  });

  test('with a subject list open, Escape closes the list first and the form second', async ({ page }) => {
    await page.goto('/curriculum/index');
    await create(page).click();
    await expect(page.getByTestId('new-name')).toBeFocused(); // the focus trap has settled
    await page.getByTestId('subject-input').click();
    await expect(page.getByTestId('subject-list')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('subject-list')).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
  });

  test('a click in a field of the form puts the cursor there (a press inside the dialog is not swallowed), and a press on the dimmed area closes it', async ({ page }) => {
    await page.goto('/curriculum/index');
    await create(page).click();
    await expect(page.getByTestId('new-name')).toBeFocused();
    await page.getByTestId('new-description').click();
    await expect(page.getByTestId('new-description')).toBeFocused();
    await page.getByTestId('subject-input').click();
    await expect(page.getByTestId('subject-input')).toBeFocused();
    await page.mouse.click(5, 5);
    await expect(dialog(page)).toHaveCount(0);
  });

  test('Cancel closes the form without sending anything', async ({ page }) => {
    await page.goto('/curriculum/index');
    await create(page).click();
    await page.getByTestId('new-name').fill(NAME2);
    await page.getByTestId('new-curriculum-cancel').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(central.calls).toHaveLength(0);
  });

  test('/curriculum/update/:id goes to the workspace of that curriculum', async ({ page }) => {
    await page.goto('/curriculum/update/c-full');
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-full$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(NAME);
  });

  test('/curriculum/create goes to the list with the form open, and a reload does not open it again', async ({ page }) => {
    await page.goto('/curriculum/create');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(dialog(page)).toBeVisible();
    await page.reload();
    await expect(create(page)).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
  });

  test('the menu has one Curricula link, current on the curriculum, grade, level, lesson and map screens, and no Grades, Levels, Lessons or Map entries', async ({ page }) => {
    await page.goto('/curriculum/index');
    const link = nav(page).getByRole('link', { name: 'Curricula', exact: true });
    await expect(link).toHaveAttribute('href', '/curriculum/index');
    for (const name of ['Grades', 'Levels', 'Lessons', 'Map', 'Curriculum list']) await expect(nav(page).getByRole('link', { name, exact: true })).toHaveCount(0);
    await expect(nav(page).getByRole('button', { name: 'Curricula', exact: true })).toHaveCount(0);
    // (/grade/index, /level/index and /lesson/index are redirects to the list now; /level/quiz/<id> redirects to the workspace)
    for (const url of ['/curriculum/index', '/curriculum/workspace/c-full', '/grade/index', '/level/index', '/level/quiz/m-1', '/lesson/index', '/map/index']) {
      await page.goto(url);
      await expect(link, url).toHaveAttribute('aria-current', 'page');
      await expect(nav(page).locator('[aria-current="page"]'), url).toHaveCount(1);
    }
  });

  test('the Curricula entry is offered to someone who held only one of the old entries', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, ['view_lesson']);
    await page.goto('/dashboard/default');
    await expect(nav(page).getByRole('link', { name: 'Curricula', exact: true })).toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, ['view_school']);
    await page.goto('/dashboard/default');
    await expect(nav(page).getByRole('link', { name: 'Schools', exact: true })).toBeVisible();
    await expect(nav(page).getByRole('link', { name: 'Curricula', exact: true })).toHaveCount(0);
  });
});
