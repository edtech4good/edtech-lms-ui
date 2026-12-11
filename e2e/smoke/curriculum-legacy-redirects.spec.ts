import { Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The old Grade and Level screens are retired (slice 2c): their addresses go to the curriculum list, or, for an edit address, to
 * the Curricula workspace with that grade or module selected. The module quiz address goes to the quiz page of the workspace. Every answer is a
 * mocked route and the session is a token written into session storage: no API, no sign-in, no database. Names are invented, in
 * Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const PERMS = ['view_curriculum', 'view_grade', 'view_level', 'view_lesson', 'view_level_quiz', 'update_grade', 'update_level', 'update_curriculum', 'create_grade', 'create_level'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

const CUR = 'ការថែទាំអតិថិជន';
const G1 = 'ថ្នាក់ទីមួយ';
const M1 = 'ម៉ូឌុលមួយ';
const QUESTION = 'សំណួរតេស្ត';

const tree = {
  curriculumid: 'c-school',
  curriculumname: CUR,
  curriculumdescription: 'ជំនាញមូលដ្ឋាន',
  curriculumstatus: true,
  isdeleted: false,
  organisationid: 'o-1',
  state: 'never',
  publicationstatus: 'never',
  publishedat: null,
  labels: { hideSingleItemTiers: false },
  countryid: ['k-1'],
  subjectid: 's-1',
  grades: [
    {
      gradeid: 'g1',
      gradename: G1,
      gradeorder: 1,
      gradestatus: true,
      isdeleted: false,
      state: 'never',
      points: 1200,
      passing_points: 600,
      levels: [{ levelid: 'm1', levelname: M1, levelorder: 1, levelstatus: true, isdeleted: false, state: 'never', points: 1200, quiz_points: 200, passing_points: 600, lessons: [], levelquiz: { questioncount: 1, activequestioncount: 1 } }],
    },
  ],
};

class Central {
  calls: string[] = [];
  /** Status to answer a read with, per `GET path`; absent means the row is found. */
  fail: Record<string, number> = {};
  async handle(route: Route): Promise<void> {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const reply = (a: { status: number; contentType?: string; body: string }) => route.fulfill({ ...a, headers: CORS });
    if (method !== 'GET') return reply(json(200, { error: false, data: { data: [], total: 0 } }));
    this.calls.push(`${method} ${path}`);
    const failing = this.fail[path];
    if (failing) return reply(json(failing, { error: true, errormessage: 'x' }));
    if (path === '/grade/g1') return reply(json(200, { error: false, data: { gradeid: 'g1', gradename: G1, curriculumid: 'c-school' } }));
    if (path === '/grade/g-orphan') return reply(json(200, { error: false, data: { gradeid: 'g-orphan', gradename: G1 } }));
    if (path === '/level/m1') return reply(json(200, { error: false, data: { levelid: 'm1', levelname: M1, gradeid: 'g1' } }));
    if (path === '/level/m-lost') return reply(json(200, { error: false, data: { levelid: 'm-lost', levelname: M1, gradeid: 'g-gone' } }));
    if (path === '/grade/g-gone') return reply(json(404, { error: true, errormessage: 'Not found' }));
    if (path === '/level/quiz/content/m1') return reply(json(200, { error: false, data: { levelid: 'm1', levelname: M1, levelstatus: true, quiz_points: 200, passing_points: 600, points: 1200, gradeid: 'g1', gradename: G1, curriculumid: 'c-school', curriculumname: CUR, questions: [{ id: 'k1', status: true, order: 1, questionid: 'qq1', questionidentifier: QUESTION, questiontext: QUESTION, templatetypeid: 1, questionstatus: true, isdeleted: false, lesson: null }], lessons: [] } }));
    if (path === '/curriculum/tree/c-school') return reply(json(200, { error: false, data: [tree] }));
    if (/^\/curriculum\/publication\//.test(path)) return reply(json(200, { error: false, data: { curriculumid: 'c-school', publicationstatus: 'never', publishedat: null, changedsincepublish: false, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    if (path === '/curriculum/c-school') return reply(json(200, { error: false, data: tree }));
    if (path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
    return reply(json(200, { error: false, data: [] }));
  }
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function signedIn(page: Page, central: Central, permissions: string[]): Promise<void> {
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
const lookups = (c: Central) => c.calls.filter((x) => /^GET \/(grade|level)\/[^/]+$/.test(x));

test.describe('the retired Grade and Level screens', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, PERMS);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  for (const url of ['/grade', '/grade/index', '/grade/create', '/level', '/level/index', '/level/create']) {
    test(`${url} goes to the curriculum list, with no lookup and no notice`, async ({ page }) => {
      await page.goto(url);
      await expect(page).toHaveURL(/\/curriculum\/index$/);
      await settled(page);
      expect(await notices(page).count()).toBe(0);
      expect(lookups(central)).toEqual([]);
    });
  }

  test('/grade/update/<id> reads the grade and goes to its curriculum\'s workspace with the grade selected', async ({ page }) => {
    await page.goto('/grade/update/g1');
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=grade:g1$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(G1);
    await expect(page.locator('[data-testid="tree-row"][data-key="grade:g1"]')).toHaveAttribute('aria-selected', 'true');
    expect(lookups(central)).toEqual(['GET /grade/g1']);
    await settled(page);
    expect(await notices(page).count()).toBe(0);
  });

  test('/level/update/<id> reads the module, then its grade, and goes to the workspace with the module selected', async ({ page }) => {
    await page.goto('/level/update/m1');
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=level:m1$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(M1);
    await expect(page.locator('[data-testid="tree-row"][data-key="level:m1"]')).toHaveAttribute('aria-selected', 'true');
    expect(lookups(central)).toEqual(['GET /level/m1', 'GET /grade/g1']);
    await settled(page);
    expect(await notices(page).count()).toBe(0);
  });

  test('an unknown grade goes to the list with one notice', async ({ page }) => {
    central.fail['/grade/nope'] = 404;
    await page.goto('/grade/update/nope');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That grade could not be found.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('an unknown module (400) goes to the list with one notice', async ({ page }) => {
    central.fail['/level/nope'] = 400;
    await page.goto('/level/update/nope');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That module could not be found.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('a module whose grade cannot be read, and a grade with no curriculum, say not found once', async ({ page }) => {
    await page.goto('/level/update/m-lost');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That module could not be found.');
    await page.goto('/grade/update/g-orphan');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page).last()).toContainText('That grade could not be found.');
  });

  test('a server error says it could not be opened, once, and goes to the list', async ({ page }) => {
    central.fail['/grade/g1'] = 500;
    await page.goto('/grade/update/g1');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That grade could not be opened. Check the connection and try again.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('/level/quiz/<id> reads the module, then its grade, and goes to the workspace with the module quiz selected', async ({ page }) => {
    await page.goto('/level/quiz/m1');
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=quiz:m1$/);
    await expect(page.getByTestId('quiz-title')).toHaveText(`${M1} quiz`);
    expect(central.calls).toEqual(expect.arrayContaining(['GET /level/m1', 'GET /grade/g1']));
    await expect(page.locator('nav[aria-label="Main"]').getByRole('link', { name: 'Curricula', exact: true })).toHaveAttribute('aria-current', 'page');
    await settled(page);
    expect(await notices(page).count()).toBe(0);
  });

  test('an unknown module quiz goes to the list with one notice', async ({ page }) => {
    central.fail['/level/nope'] = 404;
    await page.goto('/level/quiz/nope');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That module could not be found.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('a grade or module clicked on the Map lands in the workspace', async ({ page }) => {
    const nodes = [
      {
        title: `${CUR} (Curriculum)`,
        key: 'c-school',
        expanded: true,
        data: { curriculumid: 'c-school', type: 'CURRICULUM', status: true },
        children: [
          {
            title: `${G1} (Grade)`,
            key: 'g1',
            expanded: true,
            data: { gradeid: 'g1', type: 'GRADE', status: true },
            children: [{ title: `${M1} (Level)`, key: 'm1', isLeaf: true, data: { levelid: 'm1', type: 'LEVEL', status: true }, children: [] }],
          },
        ],
      },
    ];
    await page.addInitScript((n) => sessionStorage.setItem('JqGJMqfgE9HEU6hC', JSON.stringify(n)), nodes);
    await page.goto('/map/index');
    await page.getByText(`${G1} (Grade)`).click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=grade:g1$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(G1);
    await page.goto('/map/index');
    await page.getByText(`${M1} (Level)`).click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=level:m1$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(M1);
  });
});
