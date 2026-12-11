import { mkdirSync } from 'node:fs';
import { Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, slice 2a: selecting a grade or a module, its card, its visibility switch and its child list. Every
 * answer is a mocked route and the session is a token written into session storage: no API, no sign-in, no database. Names are
 * invented, in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const PERMS = ['view_curriculum', 'update_curriculum', 'update_grade', 'update_level', 'publish_curriculum', 'view_lesson', 'view_level_quiz'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.SHOTS_DIR ?? '';

const CUR = 'ការថែទាំអតិថិជន';
const G1 = 'ថ្នាក់ទីមួយ';
const G2 = 'ថ្នាក់ទីពីរ';
const M1 = 'ម៉ូឌុលមួយ';
const M2 = 'ម៉ូឌុលពីរ';
const M3 = 'ម៉ូឌុលបី';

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
const labels = (hide: boolean) => ({
  hideSingleItemTiers: hide,
  labelsresolved: {
    curriculum: { en: { one: 'Programme', other: 'Programmes' } },
    grade: { en: { one: 'Track', other: 'Tracks' } },
    level: { en: { one: 'Module', other: 'Modules' } },
    lesson: { en: { one: 'Lesson', other: 'Lessons' } },
  },
});
const curriculum = (id: string, grades: unknown[], hide = false) => ({
  curriculumid: id,
  curriculumname: CUR,
  curriculumdescription: 'ជំនាញមូលដ្ឋាន',
  curriculumstatus: true,
  isdeleted: false,
  organisationid: 'o-1',
  state: 'changed',
  publicationstatus: 'published',
  publishedat: '2026-10-14T12:00:00.000Z',
  labels: labels(hide),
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
  /** Answers to PATCH level/grade, or the PUT switches; null means succeed and apply. */
  patchAnswer: { status: number; body: unknown } | null = null;
  switchAnswer: { status: number; body: unknown } | null = null;
  /** Milliseconds the tree read waits before answering (the read after a save or a switch). */
  treeDelay = 0;
  constructor() {
    this.reset();
  }
  reset(): void {
    this.rows = {
      // two grades; the first has two modules (the second holds the points of the first's other)
      'c-school': curriculum('c-school', [grade('g1', G1, 1, [level('m1', M1, 1), level('m2', M2, 2, { levelstatus: false, state: 'never', levelquiz: { questioncount: 0 } })]), grade('g2', G2, 2, [level('m3', M3, 2)])]),
      // one grade hidden; its only live module is worth all the grade's points
      // stored values that would fail a check on their own: a pass mark above the points, and none at all
      'c-odd': curriculum('c-odd', [grade('g7', G1, 1, [], { points: 0, passing_points: 8 }), grade('g8', G2, 2, [], { passing_points: null })]),
      'c-hidden': curriculum('c-hidden', [grade('g9', G1, 1, [level('m9', M1, 1, { points: 1500 })])], true),
    };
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
    const tree = /^\/curriculum\/tree\/(.+)$/.exec(path);
    if (method === 'GET' && tree) {
      if (this.treeDelay) await new Promise((done) => setTimeout(done, this.treeDelay));
      const found = this.rows[tree[1]];
      return found ? reply(json(200, { error: false, data: [found] })) : reply(json(400, { error: true, errormessage: 'x', fields: [] }));
    }
    const pub = /^\/curriculum\/publication\/(.+)$/.exec(path);
    if (method === 'GET' && pub) return reply(json(200, { error: false, data: { curriculumid: pub[1], publicationstatus: 'published', publishedat: null, changedsincepublish: true, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    const one = /^\/curriculum\/([^/]+)$/.exec(path);
    if (method === 'GET' && one && this.rows[one[1]]) return reply(json(200, { error: false, data: this.rows[one[1]] }));
    if (method === 'PUT' && /^\/curriculum\/publish\//.test(path)) {
      this.calls.push({ method, path, body: body() });
      return reply(json(200, { error: false, data: { publicationid: 'p-1', push: { status: 'sent' } } }));
    }
    if (method === 'PATCH' && /^\/(grade|level)\//.test(path)) {
      this.calls.push({ method, path, body: body() });
      if (this.patchAnswer) return reply(json(this.patchAnswer.status, this.patchAnswer.body));
      const row = this.find(path);
      Object.assign(row, body());
      return reply(json(200, { error: false, data: row }));
    }
    if (method === 'PUT' && /^\/(grade|level)\/(activate|deactivate)\//.test(path)) {
      this.calls.push({ method, path, body: null });
      if (this.switchAnswer) return reply(json(this.switchAnswer.status, this.switchAnswer.body));
      const row = this.find(path);
      const on = path.includes('/activate/');
      if (path.startsWith('/grade')) row.gradestatus = on;
      else row.levelstatus = on;
      return reply(json(200, { error: false }));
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
const crumbs = (page: Page) => page.locator('nav[aria-label="Breadcrumb"]');
const rowFor = (page: Page, key: string) => page.locator(`[data-testid="tree-row"][data-key="${key}"]`);
async function open(page: Page, id: string, query = ''): Promise<void> {
  await page.goto(`/curriculum/workspace/${id}${query}`);
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('tree-row').first()).toBeVisible();
}
const patches = (c: Central) => c.calls.filter((x) => x.method === 'PATCH');
const shot = async (page: Page, name: string) => {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    // every scroll container back to its top, so the card is shot from its heading
    await page.evaluate(() => document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }));
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};

test.describe('the workspace: grade and module nodes', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a grade is selected from the tree and a module from the child list, with the breadcrumb', async ({ page }) => {
    await open(page, 'c-school');
    await expect(rowFor(page, 'cur:c-school')).toHaveAttribute('aria-selected', 'true');
    await rowFor(page, 'grade:g1').click();
    await expect(page).toHaveURL(/\?node=grade:g1$/);
    await expect(rowFor(page, 'grade:g1')).toHaveAttribute('aria-selected', 'true');
    await expect(rowFor(page, 'cur:c-school')).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByTestId('workspace-title')).toHaveText(G1);
    await expect(rowFor(page, 'grade:g1')).toBeFocused();
    await expect(page.getByTestId('node-name')).toHaveValue(G1);
    await expect(page.getByTestId('node-worth')).toHaveText('Worth 1,500 points');
    await expect(page.getByTestId('node-pass')).toHaveValue('700');
    await expect(page.getByTestId('node-quiz')).toHaveCount(0);
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula', CUR, G1]);
    await expect(page.getByTestId('child-name')).toHaveText([M1, M2]);
    await expect(page.getByTestId('child-count')).toHaveText(['1 Lesson + Module quiz', '1 Lesson + Module quiz']);
    await shot(page, '2a-grade-card');
    await page.getByTestId('child-open').first().click();
    await expect(page).toHaveURL(/\?node=level:m1$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(M1);
    await expect(page.getByTestId('node-quiz')).toHaveValue('200');
    await expect(page.getByTestId('node-worth')).toHaveText('Worth 1,200 points');
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula', CUR, G1, M1]);
    await expect(page.getByTestId('child-name')).toHaveText(['មេរៀន m1', `${M1} quiz`]);
    await expect(page.getByTestId('child-count')).toHaveText(['', '2 questions']);
    await shot(page, '2a-module-card');
    // a crumb goes back to its node, and the curriculum crumb to the curriculum
    await crumbs(page).getByRole('link', { name: G1 }).click();
    await expect(page.getByTestId('workspace-title')).toHaveText(G1);
    await crumbs(page).getByRole('link', { name: CUR }).click();
    await expect(page.getByTestId('workspace-title')).toHaveText(CUR);
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school$/);
  });

  test('a reload with ?node= lands on the node; an unknown key falls back to the curriculum without a notice', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m3');
    await expect(page.getByTestId('workspace-title')).toHaveText(M3);
    await expect(rowFor(page, 'level:m3')).toHaveAttribute('aria-selected', 'true');
    await page.reload();
    await expect(page.getByTestId('workspace-title')).toHaveText(M3);
    await open(page, 'c-school', '?node=grade:nope');
    await expect(page.getByTestId('workspace-title')).toHaveText(CUR);
    await expect(page.getByTestId('settings-card')).toBeVisible();
    await settled(page);
    expect(await notices(page).count()).toBe(0);
    // a lesson is a node too now
    await open(page, 'c-school', '?node=lesson:m1-s1');
    await expect(page.getByTestId('workspace-title')).toHaveText('មេរៀន m1');
    // a module's quiz row is selectable: its page takes the middle, and an unknown quiz key falls back to the curriculum
    await open(page, 'c-school', '?node=quiz:m1');
    await expect(page.getByTestId('quiz-title')).toHaveText(`${M1} quiz`);
    await open(page, 'c-school', '?node=quiz:nope');
    await expect(page.getByTestId('settings-card')).toBeVisible();
  });

  test('with the single grade hidden the module crumb follows the curriculum crumb', async ({ page }) => {
    await open(page, 'c-hidden', '?node=level:m9');
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula', CUR, M1]);
  });

  test('a lesson row selects the lesson in place; the quiz row selects the module quiz page in place', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m1');
    await expect(page.getByTestId('child-open').first()).toHaveAttribute('href', '/curriculum/workspace/c-school?node=lesson:m1-s1');
    await expect(page.getByTestId('child-open').nth(1)).toHaveAttribute('href', '/curriculum/workspace/c-school?node=quiz:m1');
    await rowFor(page, 'lesson:m1-s1').click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:m1-s1$/);
    await expect(rowFor(page, 'lesson:m1-s1')).toHaveAttribute('aria-selected', 'true');
    await rowFor(page, 'quiz:m1').click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=quiz:m1$/);
    await expect(rowFor(page, 'quiz:m1')).toHaveAttribute('aria-selected', 'true');
  });

  test('saving a name sends only the name, locks until the re-read, and shows the new name', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m1');
    await expect(page.getByTestId('node-save')).toBeDisabled();
    await page.getByTestId('node-name').fill('ម៉ូឌុលថ្មី');
    central.treeDelay = 1500;
    await page.getByTestId('node-save').click();
    // saved, and the page is reading the tree again: the fields are read-only until it answers
    await expect(notices(page)).toHaveCount(1);
    await expect(page.getByTestId('node-name')).toBeDisabled();
    await expect(page.getByTestId('node-pass')).toBeDisabled();
    await expect(page.getByTestId('node-save')).toBeDisabled();
    await expect(page.getByTestId('node-switch').locator('button')).toBeDisabled();
    await expect(page.getByTestId('node-name')).toBeEnabled();
    central.treeDelay = 0;
    await expect(notices(page).first()).toContainText('Changes saved');
    expect(patches(central).map((c) => ({ path: c.path, body: c.body }))).toEqual([{ path: '/level/m1', body: { levelname: 'ម៉ូឌុលថ្មី' } }]);
    await expect(page.getByTestId('workspace-title')).toHaveText('ម៉ូឌុលថ្មី');
    await expect(page.getByTestId('node-save')).toBeDisabled();
    await expect(rowFor(page, 'level:m1').getByTestId('tree-row-name')).toHaveText('ម៉ូឌុលថ្មី');
    // a grade sends grade field names
    await open(page, 'c-school', '?node=grade:g2');
    await page.getByTestId('node-pass').fill('800');
    await page.getByTestId('node-save').click();
    await expect(notices(page).first()).toContainText('Changes saved');
    expect(patches(central).at(-1)).toMatchObject({ path: '/grade/g2', body: { passing_points: 800 } });
  });

  test('a pass mark above the points is refused in the form, with the reason, and nothing is sent', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m1');
    await page.getByTestId('node-pass').fill('1201');
    await page.getByTestId('node-save').click();
    await expect(page.getByTestId('node-pass-error')).toHaveText("The pass mark can't be more than the module's 1,200 points.");
    await page.getByTestId('node-quiz').fill('-5');
    await page.getByTestId('node-save').click();
    await expect(page.getByTestId('node-quiz-error')).toBeVisible();
    await settled(page);
    expect(patches(central)).toHaveLength(0);
    expect(await notices(page).count()).toBe(0);
    // quiz points 200 to 0 take the module from 1,200 to 1,000 points, so 1,200 is now too high and 1,000 is not
    await page.getByTestId('node-pass').fill('1200');
    await page.getByTestId('node-quiz').fill('0');
    await expect(page.getByTestId('node-worth')).toHaveText('Worth 1,000 points');
    await page.getByTestId('node-save').click();
    await expect(page.getByTestId('node-pass-error')).toHaveText("The pass mark can't be more than the module's 1,000 points.");
    await page.getByTestId('node-pass').fill('1000');
    await page.getByTestId('node-save').click();
    await expect(notices(page).first()).toContainText('Changes saved');
    expect(patches(central)[0].body).toEqual({ quiz_points: 0, passing_points: 1000 });
  });

  test('a taken name (409) is said once, and a refused quiz-points change shows the API reason once', async ({ page }) => {
    central.patchAnswer = { status: 409, body: { error: true, code: 'ALREADY_EXISTS', errormessage: 'That module already exists.' } };
    await open(page, 'c-school', '?node=level:m1');
    await page.getByTestId('node-name').fill(M2);
    await page.getByTestId('node-save').click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That module already exists.');
    await expect(page.getByTestId('node-name')).toHaveValue(M2);
    await expect(page.getByTestId('node-save')).toBeEnabled();
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    central.patchAnswer = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'quiz_points', message: 'Track would be worth 0 points if this module had no quiz points.' }] } };
    await page.getByTestId('node-name').fill(M1);
    await page.getByTestId('node-quiz').fill('0');
    await page.getByTestId('node-save').click();
    await expect(notices(page).filter({ hasText: 'would be worth 0 points' })).toHaveCount(1);
    await settled(page);
    expect(await notices(page).filter({ hasText: 'would be worth 0 points' }).count()).toBe(1);
  });

  test('without update permission the card is read-only and has no switch action', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, ['view_curriculum']);
    await open(page, 'c-school', '?node=level:m1');
    await expect(page.getByTestId('node-name')).toBeDisabled();
    await expect(page.getByTestId('node-pass')).toBeDisabled();
    await expect(page.getByTestId('node-save')).toHaveCount(0);
    await expect(page.getByTestId('node-switch').locator('button')).toBeDisabled();
  });

  test('a module is switched off after a confirmation, then back on; the selection stays', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m1');
    await expect(page.getByTestId('node-vis-state')).toHaveText('Visible to learners');
    await page.getByTestId('node-switch').click();
    await expect(page.getByTestId('node-confirm-text')).toHaveText(
      `Switch off ${M1}? After you publish, learners won't see it. ${G1} will be worth 300 points instead of 1,500, and learners' overall percentage will be worked out of 300.`,
    );
    await expect(page.getByTestId('node-confirm-ok')).toBeFocused();
    await shot(page, '2a-module-switch-confirm');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('node-confirm')).toHaveCount(0);
    expect(central.calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    await page.getByTestId('node-switch').click();
    await page.getByTestId('node-confirm-ok').click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText(`${M1} is switched off. Publish the curriculum for learners to see the change.`);
    expect(central.calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual(['/level/deactivate/m1']);
    await expect(page.getByTestId('node-vis-state')).toHaveText('Hidden from learners');
    await expect(page.getByTestId('node-hidden')).toBeVisible();
    await expect(rowFor(page, 'level:m1').locator('[aria-label="Hidden from learners"]')).toHaveCount(1);
    await expect(page).toHaveURL(/\?node=level:m1$/);
    await page.getByTestId('node-switch').click();
    await expect(page.getByTestId('node-confirm-text')).toContainText(`Switch on ${M1}? After you publish, learners will see it.`);
    await page.getByTestId('node-confirm-ok').click();
    await expect(page.getByTestId('node-vis-state')).toHaveText('Visible to learners');
  });

  test('a module that holds all its grade\'s points cannot be switched off, and says why', async ({ page }) => {
    await open(page, 'c-hidden', '?node=level:m9');
    await expect(page.getByTestId('node-vis-reason')).toHaveText(`${G1} would be worth 0 points with this module off. Switch on another module that has lessons first.`);
    await expect(page.getByTestId('node-switch').locator('button')).toBeDisabled();
    await expect(page.getByTestId('node-switch').locator('button')).toHaveAttribute('aria-describedby', 'node-vis-reason');
    expect(central.calls).toHaveLength(0);
  });

  test('a refused module switch is the API reason, once', async ({ page }) => {
    central.switchAnswer = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: 'x', fields: [{ field: 'levelid', message: 'The grade would be worth 0 points.' }] } };
    await open(page, 'c-school', '?node=level:m1');
    await page.getByTestId('node-switch').click();
    await page.getByTestId('node-confirm-ok').click();
    await expect(notices(page).first()).toContainText('The grade would be worth 0 points.');
    // read once after a fence, so a second notice from the interceptor has had time to arrive
    await settled(page);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(page.getByTestId('node-vis-state')).toHaveText('Visible to learners');
  });

  test('a grade is switched off with its own confirmation, with no points in it', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g2');
    await page.getByTestId('node-switch').click();
    await expect(page.getByTestId('node-confirm-text')).toHaveText(`Switch off ${G2}? After you publish, learners won't see this track or anything in it.`);
    await page.getByTestId('node-confirm-ok').click();
    await expect(notices(page).first()).toContainText(`${G2} is switched off.`);
    expect(central.calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual(['/grade/deactivate/g2']);
    await expect(page.getByTestId('node-vis-state')).toHaveText('Hidden from learners');
    await expect(rowFor(page, 'grade:g2').locator('[aria-label="Hidden from learners"]')).toHaveCount(1);
  });

  test('the switch waits while there are unsaved changes, and says so; Discard frees it', async ({ page }) => {
    await open(page, 'c-school', '?node=level%3Am1');
    const button = page.getByTestId('node-switch').locator('button');
    await expect(button).toBeEnabled();
    await expect(button).toHaveAttribute('role', 'switch');
    await expect(button).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('node-name').fill('ម៉ូឌុលកែ');
    await expect(button).toBeDisabled();
    await expect(page.getByTestId('node-vis-dirty')).toHaveText('Save or discard your changes first.');
    await expect(button).toHaveAttribute('aria-describedby', 'node-vis-dirty');
    await page.getByTestId('node-discard').click();
    await expect(button).toBeEnabled();
    await expect(page.getByTestId('node-vis-dirty')).toHaveCount(0);
  });

  test('a re-read that is not this card\'s save (a publish) keeps what is being typed', async ({ page }) => {
    await open(page, 'c-school', '?node=level%3Am1');
    await page.getByTestId('node-name').fill('ម៉ូឌុលកែ');
    await page.getByTestId('node-quiz').fill('300');
    await page.getByTestId('publish-curriculum').click();
    await page.getByTestId('confirm-publish').click();
    await expect.poll(() => central.calls.filter((c) => c.method === 'PUT').length).toBe(1);
    await settled(page);
    await settled(page);
    await expect(page.getByTestId('node-name')).toHaveValue('ម៉ូឌុលកែ');
    await expect(page.getByTestId('node-quiz')).toHaveValue('300');
    await expect(page.getByTestId('node-save')).toBeEnabled();
    await page.getByTestId('node-save').click();
    await expect(notices(page).filter({ hasText: 'Changes saved' })).toHaveCount(1);
    expect(patches(central)[0].body).toEqual({ levelname: 'ម៉ូឌុលកែ', quiz_points: 300 });
  });

  test('lowering quiz points and raising the pass mark together is refused against the new total, which shows as typed', async ({ page }) => {
    await open(page, 'c-school', '?node=level%3Am1');
    await page.getByTestId('node-quiz').fill('100');
    await expect(page.getByTestId('node-worth')).toHaveText('Worth 1,100 points');
    await page.getByTestId('node-pass').fill('1150');
    await page.getByTestId('node-save').click();
    await expect(page.getByTestId('node-pass-error')).toHaveText("The pass mark can't be more than the module's 1,100 points.");
    expect(patches(central)).toHaveLength(0);
    await page.getByTestId('node-quiz').fill('500');
    await expect(page.getByTestId('node-worth')).toHaveText('Worth 1,500 points');
    await page.getByTestId('node-save').click();
    await expect(notices(page).filter({ hasText: 'Changes saved' })).toHaveCount(1);
    expect(patches(central)[0].body).toEqual({ quiz_points: 500, passing_points: 1150 });
  });

  test('a node whose stored pass mark is above its points, or empty, can still be renamed with only the name sent', async ({ page }) => {
    await open(page, 'c-odd', '?node=grade%3Ag7');
    await expect(page.getByTestId('node-pass')).toHaveValue('8');
    await page.getByTestId('node-name').fill('ថ្នាក់កែ');
    await page.getByTestId('node-save').click();
    await expect(notices(page).filter({ hasText: 'Changes saved' })).toHaveCount(1);
    await open(page, 'c-odd', '?node=grade%3Ag8');
    await expect(page.getByTestId('node-pass')).toHaveValue('');
    await page.getByTestId('node-name').fill('ថ្នាក់ពីរកែ');
    await page.getByTestId('node-save').click();
    await expect(notices(page).filter({ hasText: 'Changes saved' })).toHaveCount(1);
    expect(patches(central).map((c) => c.body)).toEqual([{ gradename: 'ថ្នាក់កែ' }, { gradename: 'ថ្នាក់ពីរកែ' }]);
  });

  test('focus goes to the card heading after Open, and back to the switch after a confirmed switch', async ({ page }) => {
    await open(page, 'c-school', '?node=grade%3Ag1');
    await page.getByTestId('child-open').first().click();
    await expect(page.getByTestId('workspace-title')).toHaveText(M1);
    await expect(page.getByTestId('node-heading')).toBeFocused();
    central.treeDelay = 400;
    await page.getByTestId('node-switch').click();
    await page.getByTestId('node-confirm-ok').click();
    await expect(page.getByTestId('node-vis-state')).toHaveText('Hidden from learners');
    await expect(page.getByTestId('node-switch').locator('button')).toBeFocused();
    // a refused switch also gives focus back
    central.treeDelay = 0;
    central.switchAnswer = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: 'x', fields: [{ field: 'levelid', message: 'Refused.' }] } };
    await page.getByTestId('node-switch').click();
    await page.getByTestId('node-confirm-ok').click();
    await expect(notices(page).filter({ hasText: 'Refused.' })).toHaveCount(1);
    await expect(page.getByTestId('node-switch').locator('button')).toBeFocused();
  });

  test('a re-read keeps only the fields that were typed: a stored change to another field is shown, and Save sends only the typed one', async ({ page }) => {
    await open(page, 'c-school', '?node=level%3Am1');
    await page.getByTestId('node-name').fill('ម៉ូឌុលកែ');
    // the server changes the description and the pass mark meanwhile
    central.rows['c-school'].grades[0].levels[0].leveldescription = 'ពិពណ៌នាថ្មីពីម៉ាស៊ីន';
    central.rows['c-school'].grades[0].levels[0].passing_points = 650;
    await page.getByTestId('publish-curriculum').click();
    await page.getByTestId('confirm-publish').click();
    await expect.poll(() => central.calls.filter((c) => c.method === 'PUT').length).toBe(1);
    await expect(page.getByTestId('node-description')).toHaveValue('ពិពណ៌នាថ្មីពីម៉ាស៊ីន');
    await expect(page.getByTestId('node-pass')).toHaveValue('650');
    await expect(page.getByTestId('node-name')).toHaveValue('ម៉ូឌុលកែ');
    await page.getByTestId('node-save').click();
    await expect(notices(page).filter({ hasText: 'Changes saved' })).toHaveCount(1);
    expect(patches(central)[0].body).toEqual({ levelname: 'ម៉ូឌុលកែ' });
  });
});
