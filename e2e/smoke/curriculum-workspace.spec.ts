import { mkdirSync } from 'node:fs';
import { Page, Route, expect, test } from '@playwright/test';
import { format } from 'date-fns';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, first half (route /curriculum/workspace/:curriculumid): the frame, the breadcrumb, the header, the
 * read-only middle and the read-only tree. Every answer is a mocked route and the signed-in session is a token written into
 * session storage: no API, no sign-in and no database, so it makes nothing anywhere and runs against any stack.
 *
 * Names are invented and in Khmer. "Company" is a curriculum whose organisation hides single tiers (one grade, Track / Module
 * labels); "School" has two grades and the default labels. Each holds deleted rows at every depth that must not be drawn.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const PERMS = ['view_curriculum', 'update_curriculum', 'create_curriculum', 'delete_curriculum'];
const PUBLISHED_AT = '2026-10-14T12:00:00.000Z';
const PUBLISHED_DAY = format(new Date(PUBLISHED_AT), 'd MMM yyyy');

const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

const lesson = (id: string, name: string, order: number, state: string, extra: Record<string, unknown> = {}) => ({
  lessonid: id,
  lessonname: name,
  lessonorder: order,
  lessonstatus: true,
  isdeleted: false,
  state,
  ...extra,
});
const level = (id: string, name: string, order: number, state: string, lessons: unknown[], quiz = 0, extra: Record<string, unknown> = {}) => ({
  levelid: id,
  levelname: name,
  levelorder: order,
  levelstatus: true,
  isdeleted: false,
  state,
  lessons,
  levelquiz: { questioncount: quiz, activequestioncount: quiz },
  ...extra,
});
const grade = (id: string, name: string, order: number, state: string, levels: unknown[], extra: Record<string, unknown> = {}) => ({
  gradeid: id,
  gradename: name,
  gradeorder: order,
  gradestatus: true,
  isdeleted: false,
  state,
  levels,
  ...extra,
});

const COMPANY_NAME = 'ការថែទាំអតិថិជន';
const company = () => ({
  curriculumid: 'c-co',
  curriculumname: COMPANY_NAME,
  curriculumdescription: 'ជំនាញមូលដ្ឋានសម្រាប់បុគ្គលិកផ្នែកទំនាក់ទំនងអតិថិជន',
  curriculumstatus: true,
  isdeleted: false,
  state: 'changed',
  publicationstatus: 'published',
  publishedat: PUBLISHED_AT,
  labels: {
    hideSingleItemTiers: true,
    labelsresolved: {
      curriculum: { en: { one: 'Programme', other: 'Programmes' } },
      grade: { en: { one: 'Track', other: 'Tracks' } },
      level: { en: { one: 'Module', other: 'Modules' } },
      lesson: { en: { one: 'Lesson', other: 'Lessons' } },
    },
  },
  grades: [
    grade('g-co', 'ផ្លូវសិក្សាតែមួយ', 1, 'published', [
      level('m-1', 'ម៉ូឌុលទីមួយ', 1, 'published', [lesson('s-1', 'ការស្វាគមន៍អតិថិជន', 1, 'published'), lesson('s-2', 'ការស្តាប់ដោយយកចិត្តទុកដាក់', 2, 'published')], 4),
      level('m-2', 'ម៉ូឌុលទីពីរ', 2, 'changed', [
        lesson('s-3', 'ការផ្តល់មតិ', 1, 'changed'),
        lesson('s-4', 'ការកំណត់គោលដៅ', 2, 'never', { lessonstatus: false }),
        lesson('s-gone', 'មេរៀនដែលបានលុប', 3, 'never', { isdeleted: true }),
      ]),
      level('m-gone', 'ម៉ូឌុលដែលបានលុប', 3, 'never', [lesson('s-under-gone', 'មេរៀនក្រោមម៉ូឌុលលុប', 1, 'never')], 2, { isdeleted: true }),
      level('m-3', 'ម៉ូឌុលទីបី', 3, 'never', [], 0),
    ]),
    grade('g-gone', 'ផ្លូវសិក្សាដែលបានលុប', 2, 'never', [level('m-in-gone', 'ម៉ូឌុលក្នុងផ្លូវលុប', 1, 'never', [])], { isdeleted: true }),
  ],
});

const SCHOOL_NAME = 'កម្មវិធីសិក្សាភាសាខ្មែរ';
const school = () => ({
  curriculumid: 'c-sc',
  curriculumname: SCHOOL_NAME,
  curriculumdescription: '',
  curriculumstatus: true,
  isdeleted: false,
  state: 'never',
  publicationstatus: 'never',
  publishedat: null,
  labels: {
    hideSingleItemTiers: true,
    labelsresolved: {
      grade: { en: { one: 'Grade', other: 'Grades' } },
      level: { en: { one: 'Level', other: 'Levels' } },
      lesson: { en: { one: 'Lesson', other: 'Lessons' } },
    },
  },
  grades: [
    grade('g-a', 'ថ្នាក់ទីមួយ', 1, 'never', [level('l-a1', 'កម្រិតមូលដ្ឋាន', 1, 'never', [lesson('t-1', 'អក្សរខ្មែរ', 1, 'never')], 2)]),
    grade('g-b', 'ថ្នាក់ទីពីរ', 2, 'never', [level('l-b1', 'កម្រិតបន្ត', 1, 'never', [lesson('t-2', 'ការអាន', 1, 'never')])]),
  ],
});

type Answer = { status: number; body: unknown };

/** What central answers a tree read for an id that is not there (or is another organisation's): HTTP 400, the generic validation envelope. */
const MISSING_400 = {
  error: true,
  code: 'INVALID_INPUT',
  errormessage: "Some of the information isn't valid.",
  hint: 'Check the highlighted fields.',
  reference: 'ref-0001',
  fields: [{ field: 'curriculumid', message: "That curriculum doesn't exist." }],
};

/** The invented central: the trees it holds, the reads it has had, and what it answers a tree read with when told to. */
class Central {
  trees: Record<string, unknown> = { 'c-co': company(), 'c-sc': school() };
  treeReads: string[] = [];
  forced: Answer | null = null;
  /** When set, a tree read is answered with this node whatever id was asked for. */
  wrongNode: unknown = null;
  /** How an unknown id is answered: central's real 400, or a 404. */
  missingStatus: 400 | 404 = 400;
  unknown: string[] = [];

  async handle(route: Route): Promise<void> {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const reply = (a: { status: number; contentType?: string; body: string }) => route.fulfill({ ...a, headers: CORS });
    const tree = /^\/curriculum\/tree\/(.+)$/.exec(path);
    if (req.method() === 'GET' && tree) {
      this.treeReads.push(tree[1]);
      if (this.forced) return reply(json(this.forced.status, this.forced.body));
      if (this.wrongNode) return reply(json(200, { error: false, data: [this.wrongNode] }));
      const found = this.trees[tree[1]];
      if (!found) return reply(this.missingStatus === 400 ? json(400, MISSING_400) : json(404, { error: true, errormessage: 'not found' }));
      return reply(json(200, { error: false, data: [found] }));
    }
    if (req.method() === 'POST' && path === '/curriculum') {
      const rows = Object.values(this.trees) as Array<{ curriculumid: string; curriculumname: string }>;
      return reply(json(200, { error: false, data: { data: rows.map((r) => ({ ...r, countryid: [], subjectid: '' })), total: rows.length, pageindex: 1, pagesize: 10 } }));
    }
    const one = /^\/curriculum\/([^/]+)$/.exec(path);
    if (req.method() === 'GET' && one && this.trees[one[1]]) {
      const { grades: _grades, labels: _labels, ...row } = this.trees[one[1]] as Record<string, unknown>;
      return reply(json(200, { error: false, data: { ...row, countryid: ['k-1'], subjectid: 's-1', organisationid: 'o-1', levelrecognition: 'award', graderecognition: 'none', curriculumrecognition: 'certificate' } }));
    }
    if (req.method() === 'POST' && (path === '/country' || path === '/subject')) {
      return reply(json(200, { error: false, data: { data: path === '/country' ? [{ countryid: 'k-1', countryname: 'Testland' }] : [{ subjectid: 's-1', subjectname: 'Design' }] } }));
    }
    if (req.method() === 'GET' && /^\/curriculum\/publication\//.test(path)) {
      return reply(
        json(200, { error: false, data: { curriculumid: 'x', publicationstatus: 'never', publishedat: null, changedsincepublish: false, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }),
      );
    }
    this.unknown.push(`${req.method()} ${path}`);
    return reply(json(200, { error: false, data: [] }));
  }
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function sessionToken(permissions: string[]): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    lmsuserid: 'u-1',
    lmsusername: 'author@example.com',
    firstname: 'Ana',
    lastname: 'Author',
    lmsuserrole: ADMIN_ROLE,
    permissions,
    organisationid: 'o-1',
    isplatform: false,
    iat: now,
    exp: now + 3600,
  };
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature`;
}

async function signedIn(page: Page, central: Central, permissions: string[] = PERMS): Promise<void> {
  const [alg, payload, hash] = sessionToken(permissions).split('.');
  await page.addInitScript(
    ([a, p, h]) => {
      sessionStorage.setItem('lms_access_alg', a);
      sessionStorage.setItem('lms_access_payload', p);
      sessionStorage.setItem('lms_access_hash', h);
      sessionStorage.setItem('lms_refresh_alg', a);
      sessionStorage.setItem('lms_refresh_payload', p);
      sessionStorage.setItem('lms_refresh_hash', h);
    },
    [alg, payload, hash],
  );
  await page.route(`${API_URL}/**`, (route) => central.handle(route));
}

const notices = (page: Page) => page.locator('.ant-notification-notice');
const rows = (page: Page) => page.locator('[data-testid="tree-row"]');
const names = (page: Page) => page.locator('[data-testid="tree-row-name"]');
const rowNames = (page: Page) => page.locator('[data-testid="tree-row-name"]').allInnerTexts();
const rowFor = (page: Page, key: string) => page.locator(`[data-testid="tree-row"][data-key="${key}"]`);
const crumbs = (page: Page) => page.getByRole('navigation', { name: 'Breadcrumb' });
const settled = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function openWorkspace(page: Page, id: string): Promise<void> {
  await page.goto(`/curriculum/workspace/${id}`);
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(rows(page).first()).toBeVisible();
}

test.describe('the Curricula workspace', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    if (process.env.WS_DEBUG) console.log('unanswered by the invented central:', JSON.stringify(central.unknown));
  });

  test('a company curriculum: the grade is not drawn, deleted rows are absent, the rest is in order with the quiz row after its lessons', async ({ page }) => {
    await openWorkspace(page, 'c-co');
    expect(await rowNames(page)).toEqual([
      COMPANY_NAME,
      'ម៉ូឌុលទីមួយ',
      'ការស្វាគមន៍អតិថិជន',
      'ការស្តាប់ដោយយកចិត្តទុកដាក់',
      'ម៉ូឌុលទីមួយ quiz',
      'ម៉ូឌុលទីពីរ',
      'ការផ្តល់មតិ',
      'ការកំណត់គោលដៅ',
      'ម៉ូឌុលទីពីរ quiz',
      'ម៉ូឌុលទីបី',
      'ម៉ូឌុលទីបី quiz',
    ]);
    const levels = await page.locator('[data-testid="tree-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-level')));
    expect(levels).toEqual(['1', '2', '3', '3', '3', '2', '3', '3', '3', '2', '3']);
    // the hidden grade, the deleted grade, level and lesson are nowhere on the page
    const body = await page.locator('body').innerText();
    for (const gone of ['ផ្លូវសិក្សាតែមួយ', 'ផ្លូវសិក្សាដែលបានលុប', 'ម៉ូឌុលដែលបានលុប', 'មេរៀនដែលបានលុប', 'ម៉ូឌុលក្នុងផ្លូវលុប', 'មេរៀនក្រោមម៉ូឌុលលុប']) expect(body).not.toContain(gone);
    await expect(page.locator('[data-tier="grade"]')).toHaveCount(0);
    await expect(page.getByTestId('tree-row').first()).toHaveAttribute('aria-selected', 'true');
    // the name "Curriculum structure" is on the tree alone, not also on a wrapper
    await expect(page.locator('[aria-label="Curriculum structure"]')).toHaveCount(1);
    await expect(rowFor(page, 'quiz:m-1').locator('.meta')).toHaveText('4 questions');
  });

  test('a school curriculum: both grades are drawn, with the Grade and Level words', async ({ page }) => {
    await openWorkspace(page, 'c-sc');
    expect(await rowNames(page)).toEqual([SCHOOL_NAME, 'ថ្នាក់ទីមួយ', 'កម្រិតមូលដ្ឋាន', 'អក្សរខ្មែរ', 'កម្រិតមូលដ្ឋាន quiz', 'ថ្នាក់ទីពីរ', 'កម្រិតបន្ត', 'ការអាន', 'កម្រិតបន្ត quiz']);
    await expect(page.locator('[data-tier="grade"]')).toHaveCount(2);
    await expect(page.getByTestId('child-count').first()).toHaveText('1 Level');
    await expect(page.locator('#children-h')).toContainText('Grades');
  });

  test('each row has an icon for its state and one for hidden, and a legend says what they mean', async ({ page }) => {
    await openWorkspace(page, 'c-co');
    const state = async (key: string) => ({
      data: await rowFor(page, key).getAttribute('data-state'),
      icon: await rowFor(page, key).locator('.state [role="img"]').getAttribute('aria-label'),
    });
    expect(await state('cur:c-co')).toEqual({ data: 'changed', icon: 'Changed since publish' });
    expect(await state('level:m-1')).toEqual({ data: 'published', icon: 'Published' });
    expect(await state('lesson:s-4')).toEqual({ data: 'never', icon: 'Never published' });
    // only the lesson that is switched off has the hidden icon
    await expect(page.locator('[data-testid="tree-row"] [aria-label="Hidden from learners"]')).toHaveCount(1);
    await expect(rowFor(page, 'lesson:s-4').locator('[aria-label="Hidden from learners"]')).toHaveCount(1);
    await expect(page.getByTestId('tree-legend')).toHaveText(/Published\s*Changed since publish\s*Never published\s*Hidden from learners/);
    // names are never clipped: a row carries its full name as its title
    await expect(rowFor(page, 'lesson:s-2')).toHaveAttribute('title', 'ការស្តាប់ដោយយកចិត្តទុកដាក់');
  });

  test('the header names the curriculum, its state and the last publish; the middle shows the settings and the children', async ({ page }) => {
    await openWorkspace(page, 'c-co');
    await expect(page.getByTestId('workspace-title')).toHaveText(COMPANY_NAME);
    await expect(page.getByTestId('publication-pill')).toHaveText('Changed since publish');
    await expect(page.getByTestId('last-published')).toHaveText(`Last published ${PUBLISHED_DAY}`);
    await expect(page.getByTestId('settings-description')).toHaveValue('ជំនាញមូលដ្ឋានសម្រាប់បុគ្គលិកផ្នែកទំនាក់ទំនងអតិថិជន');
    await expect(page.getByTestId('settings-name')).toHaveValue(COMPANY_NAME);
    // the children are the levels (the grade is hidden), each with a count, a state and an Open link that selects it
    await expect(page.locator('#children-h')).toContainText('Modules');
    await expect(page.getByTestId('child-name')).toHaveText(['ម៉ូឌុលទីមួយ', 'ម៉ូឌុលទីពីរ', 'ម៉ូឌុលទីបី']);
    await expect(page.getByTestId('child-count')).toHaveText(['2 Lessons + Module quiz', '2 Lessons + Module quiz', '0 Lessons + Module quiz']);
    await expect(page.getByTestId('child-state')).toHaveText(['Published', 'Changed since publish', 'Never published']);
    await expect(page.getByTestId('child-open')).toHaveCount(3);
    await expect(page.getByTestId('child-open').first()).toHaveAttribute('href', /node=level:m-1$/);
    // a curriculum that was never published says so and has no last-published line
    await openWorkspace(page, 'c-sc');
    await expect(page.getByTestId('publication-pill')).toHaveText('Never published');
    await expect(page.getByTestId('last-published')).toHaveCount(0);
    await expect(page.getByTestId('settings-description')).toHaveValue('');
    await expect(page.getByTestId('child-open').first()).toHaveAttribute('href', /node=grade:g-a$/);
  });

  test('the filter shows matches with the rows above them, says No matches, and clears', async ({ page }) => {
    await openWorkspace(page, 'c-co');
    await page.getByTestId('tree-filter').fill('ទីពីរ');
    await expect(names(page)).toHaveText([COMPANY_NAME, 'ម៉ូឌុលទីពីរ', 'ម៉ូឌុលទីពីរ quiz']);
    await page.getByTestId('tree-filter').fill('GIVING');
    await expect(page.getByTestId('tree-no-matches')).toHaveText('No matches');
    await expect(rows(page)).toHaveCount(0);
    await page.getByTestId('tree-filter').fill('ទីមួយ QUIZ');
    await expect(names(page)).toHaveText([COMPANY_NAME, 'ម៉ូឌុលទីមួយ', 'ម៉ូឌុលទីមួយ quiz']);
    await page.getByTestId('tree-filter').fill('មតិ');
    await expect(names(page)).toHaveText([COMPANY_NAME, 'ម៉ូឌុលទីពីរ', 'ការផ្តល់មតិ']);
    await page.getByTestId('tree-filter-clear').click();
    await expect(page.getByTestId('tree-filter')).toHaveValue('');
    await expect(rows(page)).toHaveCount(11);
    await expect(page.getByTestId('tree-filter-clear')).toHaveCount(0);
  });

  test('Collapse all closes everything under the curriculum; a caret opens one row', async ({ page }) => {
    await openWorkspace(page, 'c-co');
    await page.getByTestId('tree-collapse-all').click();
    await expect(names(page)).toHaveText([COMPANY_NAME, 'ម៉ូឌុលទីមួយ', 'ម៉ូឌុលទីពីរ', 'ម៉ូឌុលទីបី']);
    await expect(rowFor(page, 'level:m-1')).toHaveAttribute('aria-expanded', 'false');
    await expect(rowFor(page, 'level:m-3')).toHaveAttribute('aria-expanded', 'false');
    await rowFor(page, 'level:m-1').locator('.caret').click();
    await expect(names(page)).toHaveText([COMPANY_NAME, 'ម៉ូឌុលទីមួយ', 'ការស្វាគមន៍អតិថិជន', 'ការស្តាប់ដោយយកចិត្តទុកដាក់', 'ម៉ូឌុលទីមួយ quiz', 'ម៉ូឌុលទីពីរ', 'ម៉ូឌុលទីបី']);
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-co$/);
  });

  test('the panel collapses to a strip with a Show structure button, and open or closed is remembered across a reload', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openWorkspace(page, 'c-co');
    const tree = page.getByRole('tree', { name: 'Curriculum structure' });
    await expect(tree).toBeVisible();
    const open = await page.locator('app-curriculum-tree').boundingBox();
    expect(open!.width).toBeGreaterThan(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no horizontal page scroll with the tree open').toBe(true);
    await expect(page.getByTestId('tree-hide')).toHaveAttribute('aria-expanded', 'true');
    await page.getByTestId('tree-hide').click();
    await expect(page.getByTestId('tree-show')).toBeVisible();
    await expect(page.getByTestId('tree-show'), 'focus moves to the button that replaced the one clicked').toBeFocused();
    await expect(page.getByTestId('tree-show')).toHaveAttribute('aria-expanded', 'false');
    await expect(tree).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('lms.admin.curriculumWorkspace.treePanel'))).toBe('closed');
    await expect.poll(async () => (await page.locator('app-curriculum-tree').boundingBox())!.width).toBeLessThan(80);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no horizontal page scroll with the strip').toBe(true);
    await page.reload();
    await expect(page.getByTestId('workspace')).toBeVisible();
    await expect(page.getByTestId('tree-show')).toBeVisible();
    await expect(tree).toHaveCount(0);
    await page.getByTestId('tree-show').click();
    await expect(tree).toBeVisible();
    await expect(page.getByTestId('tree-hide'), 'and back again').toBeFocused();
    await page.reload();
    await expect(tree).toBeVisible();
    await expect(page.getByTestId('tree-show')).toHaveCount(0);
  });

  test('keys: Down, Up, Right, Left, Home, End move the one tab stop; Enter on a lesson selects it', async ({ page }) => {
    await openWorkspace(page, 'c-co');
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-key') ?? null);
    await rowFor(page, 'cur:c-co').focus();
    // one tab stop: the selected row has tabindex 0 and every other row -1
    expect(await page.locator('[data-testid="tree-row"][tabindex="0"]').count()).toBe(1);
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toBe('level:m-1');
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toBe('lesson:s-1');
    await page.keyboard.press('ArrowUp');
    expect(await focused()).toBe('level:m-1');
    await expect(rowFor(page, 'level:m-1')).toHaveAttribute('tabindex', '0');
    await page.keyboard.press('ArrowLeft'); // closes the open row
    await expect(rowFor(page, 'level:m-1')).toHaveAttribute('aria-expanded', 'false');
    await expect(rowFor(page, 'lesson:s-1')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft'); // a closed row: to its parent
    expect(await focused()).toBe('cur:c-co');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight'); // opens
    await expect(rowFor(page, 'level:m-1')).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowRight'); // open: to the first child
    expect(await focused()).toBe('lesson:s-1');
    await page.keyboard.press('End');
    expect(await focused()).toBe('quiz:m-3');
    await page.keyboard.press('Home');
    expect(await focused()).toBe('cur:c-co');
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    expect(await focused()).toBe('lesson:s-4');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-co\?node=lesson:s-4$/);
    await expect(rowFor(page, 'lesson:s-4')).toHaveAttribute('aria-selected', 'true');
  });

  test('Enter on the curriculum stays; Enter on a quiz row selects its page; a level and a grade are selected in place', async ({ page }) => {
    await openWorkspace(page, 'c-co');
    await rowFor(page, 'cur:c-co').focus();
    await page.keyboard.press('Enter');
    await settled(page);
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-co$/);
    await rowFor(page, 'quiz:m-1').focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-co\?node=quiz:m-1$/);
    await openWorkspace(page, 'c-sc');
    // a grade or a module is selected in place (slice 2a); only a quiz row still opens its old screen (a lesson is selected in place since 3b)
    await rowFor(page, 'grade:g-b').click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-sc\?node=grade:g-b$/);
    await expect(rowFor(page, 'grade:g-b')).toHaveAttribute('aria-selected', 'true');
  });

  test('the breadcrumb shows Content, Curricula (a link to the list) and the curriculum name, and is the usual one on any other screen', async ({ page }) => {
    await page.goto('/curriculum/index');
    await expect(crumbs(page)).toHaveText(/Content\s*Curricula$/);
    await openWorkspace(page, 'c-co');
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula', COMPANY_NAME]);
    await expect(crumbs(page).getByRole('link', { name: 'Curricula' })).toHaveAttribute('href', '/curriculum/index');
    await expect(crumbs(page).getByRole('link')).toHaveCount(1);
    // leaving by the crumb: the list's own breadcrumb, with no trace of the name
    await crumbs(page).getByRole('link', { name: 'Curricula' }).click();
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula']);
    await expect(crumbs(page)).not.toContainText(COMPANY_NAME);
    // a node reached from the tree shows the path to it, the quiz page included, and leaving for another screen clears it
    await openWorkspace(page, 'c-co');
    await rowFor(page, 'quiz:m-1').click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-co\?node=quiz:m-1$/);
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula', COMPANY_NAME, 'ម៉ូឌុលទីមួយ', 'ម៉ូឌុលទីមួយ quiz']);
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
    await expect(crumbs(page)).not.toContainText(COMPANY_NAME);
  });

  test('moving to another curriculum shows that one in the header and the breadcrumb', async ({ page }) => {
    await openWorkspace(page, 'c-co');
    // a navigation inside the app (the router listens to popstate), so the same component is reused with a new id
    await page.evaluate(() => {
      window.history.pushState({}, '', '/curriculum/workspace/c-sc');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByTestId('workspace-title')).toHaveText(SCHOOL_NAME);
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula', SCHOOL_NAME]);
    expect(central.treeReads).toEqual(['c-co', 'c-sc']);
  });

  test('a curriculum that is not there (central answers 400) is one in-page message with a way back, and no notice', async ({ page }) => {
    await page.goto('/curriculum/workspace/nope');
    await expect(page.getByTestId('workspace-error-text')).toHaveText('This curriculum was not found. It may have been deleted, or it may belong to another organisation.');
    await expect(page.getByTestId('workspace-back')).toHaveAttribute('href', '/curriculum/index');
    await settled(page);
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(page.getByTestId('workspace-retry'), 'a missing curriculum has no Try again').toHaveCount(0);
    expect(await notices(page).count(), 'no second message from the interceptor').toBe(0);
    expect(central.treeReads).toEqual(['nope']);
    await page.getByTestId('workspace-back').click();
    await expect(page).toHaveURL(/\/curriculum\/index$/);
  });

  test('a 404 for a missing curriculum says the same thing', async ({ page }) => {
    central.missingStatus = 404;
    await page.goto('/curriculum/workspace/nope');
    await expect(page.getByTestId('workspace-error-text')).toHaveText('This curriculum was not found. It may have been deleted, or it may belong to another organisation.');
    await expect(page.getByTestId('workspace-retry')).toHaveCount(0);
    await settled(page);
    expect(await notices(page).count()).toBe(0);
  });

  test('going from a loaded curriculum to one that is not there: the breadcrumb drops the name and reads exactly Content, Curricula', async ({ page }) => {
    await openWorkspace(page, 'c-co');
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula', COMPANY_NAME]);
    await page.evaluate(() => {
      window.history.pushState({}, '', '/curriculum/workspace/nope');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByTestId('workspace-error')).toBeVisible();
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula']);
    await expect(crumbs(page)).not.toContainText(COMPANY_NAME);
  });

  test('an answer that holds no node with the id asked for is not found, not another curriculum', async ({ page }) => {
    central.wrongNode = school();
    await page.goto('/curriculum/workspace/c-co');
    await expect(page.getByTestId('workspace-error-text')).toHaveText('This curriculum was not found. It may have been deleted, or it may belong to another organisation.');
    await expect(page.getByTestId('workspace-title')).toHaveCount(0);
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula']);
  });

  test('another failure (a 500) is the in-page message with Try again, and no notice; Try again reads the tree again', async ({ page }) => {
    central.forced = { status: 500, body: { error: true, errormessage: 'boom' } };
    await page.goto('/curriculum/workspace/c-co');
    await expect(page.getByTestId('workspace-error-text')).toHaveText('The curriculum could not be loaded. Check the connection and try again.');
    await settled(page);
    await expect(page.getByRole('alert')).toHaveCount(1);
    expect(await notices(page).count()).toBe(0);
    central.forced = null;
    await page.getByTestId('workspace-retry').click();
    await expect(page.getByTestId('workspace-title')).toHaveText(COMPANY_NAME);
    expect(central.treeReads).toEqual(['c-co', 'c-co']);
  });

  test('the list has one Open link on each row, to the workspace, and no Edit', async ({ page }) => {
    await page.goto('/curriculum/index');
    const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: COMPANY_NAME, exact: true }) });
    await expect(row.getByTestId('open-row')).toHaveAttribute('href', '/curriculum/workspace/c-co');
    await expect(row.getByRole('link')).toHaveCount(1);
    await expect(row.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    await row.getByTestId('open-row').click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-co$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(COMPANY_NAME);
  });

  test('someone without view_curriculum is sent to the not-authorised page', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, ['view_level']);
    await page.goto('/curriculum/workspace/c-co');
    await expect(page).toHaveURL(/un-authorized/);
    expect(central.treeReads).toEqual([]);
  });

  test('screenshots', async ({ page }) => {
    test.skip(!process.env.WS_SHOTS, 'set WS_SHOTS to a folder to write the screenshots');
    const dir = process.env.WS_SHOTS as string;
    mkdirSync(dir, { recursive: true });
    for (const [w, h] of [
      [1440, 900],
      [1280, 800],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await openWorkspace(page, 'c-co');
      await page.evaluate(() => localStorage.setItem('lms.admin.curriculumWorkspace.treePanel', 'open'));
      await page.reload();
      await expect(rows(page).first()).toBeVisible();
      await page.screenshot({ path: `${dir}/company-${w}x${h}-open.png` });
      await page.getByTestId('tree-hide').click();
      await expect(page.getByTestId('tree-show')).toBeVisible();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${dir}/company-${w}x${h}-collapsed.png` });
      await page.getByTestId('tree-show').click();
      await openWorkspace(page, 'c-sc');
      await page.screenshot({ path: `${dir}/school-${w}x${h}-open.png` });
    }
  });
});
