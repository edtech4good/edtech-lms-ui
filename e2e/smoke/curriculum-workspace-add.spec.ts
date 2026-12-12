import { mkdirSync } from 'node:fs';
import { Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, slice 2b: adding grades, modules and lessons, and deleting grades and modules. Every answer is a
 * mocked route and the session is a token written into session storage: no API, no sign-in, no database. Names are invented,
 * in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const VIEW = ['view_curriculum', 'update_curriculum', 'update_grade', 'update_level', 'publish_curriculum', 'view_lesson', 'view_level_quiz'];
const WRITE = ['create_grade', 'create_level', 'create_lesson', 'delete_grade', 'delete_level'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.SHOTS_DIR ?? '';

const CUR = 'ការថែទាំអតិថិជន';
const G1 = 'ថ្នាក់ទីមួយ';
const G2 = 'ថ្នាក់ទីពីរ';
const M1 = 'ម៉ូឌុលមួយ';
const M2 = 'ម៉ូឌុលពីរ';
const NEW_MODULE = 'ម៉ូឌុលថ្មី';
const NEW_GRADE = 'ថ្នាក់ថ្មី';
const NEW_LESSON = 'មេរៀនថ្មី';

const lesson = (id: string, name: string, order: number, extra: Record<string, unknown> = {}) => ({ lessonid: id, lessonname: name, lessonorder: order, lessonstatus: true, isdeleted: false, state: 'never', ...extra });
const level = (id: string, name: string, order: number, lessons: unknown[] = [], extra: Record<string, unknown> = {}) => ({
  levelid: id,
  levelname: name,
  leveldescription: `ពិពណ៌នា ${name}`,
  levelorder: order,
  levelstatus: true,
  isdeleted: false,
  state: 'never',
  points: 1200,
  quiz_points: 200,
  passing_points: 600,
  lessons,
  levelquiz: { questioncount: 0, activequestioncount: 0 },
  ...extra,
});
const grade = (id: string, name: string, order: number, levels: unknown[], extra: Record<string, unknown> = {}) => ({
  gradeid: id,
  gradename: name,
  gradedescription: `ពិពណ៌នា ${name}`,
  gradeorder: order,
  gradestatus: true,
  isdeleted: false,
  state: 'never',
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
  state: 'never',
  publicationstatus: 'never',
  publishedat: null,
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
  /** Answers per request, as `METHOD path`; null (or absent) means succeed and apply. */
  answers: Record<string, { status: number; body: unknown } | undefined> = {};
  private next = 1;
  /** Milliseconds the tree read waits before answering (the re-read after a write). */
  treeDelay = 0;
  /** A grade create makes the row but answers without its id. */
  gradeAnswersWithoutId = false;
  constructor() {
    this.reset();
  }
  reset(): void {
    this.rows = {
      // grade one: a module with two lessons (orders 1 and 4, a gap) and a quiz, and a childless module; grade two is empty
      'c-school': curriculum('c-school', [
        grade('g1', G1, 1, [
          level('m1', M1, 1, [lesson('s1', 'មេរៀនមួយ', 1), lesson('s2', 'មេរៀនពីរ', 4, { lessonstatus: false }), lesson('s3', 'មេរៀនដែលលុប', 9, { isdeleted: true })], { levelquiz: { questioncount: 2, activequestioncount: 2 } }),
          level('m2', M2, 2),
          level('m-gone', 'ម៉ូឌុលដែលលុប', 7, [], { isdeleted: true }),
        ]),
        grade('g2', G2, 3, []),
      ]),
      'c-hidden': curriculum('c-hidden', [grade('g9', G1, 1, [level('m9', M1, 1, [lesson('s9', 'មេរៀនមួយ', 1)])])], true),
      'c-nogrades': curriculum('c-nogrades', [], true),
      'c-nogrades2': curriculum('c-nogrades2', [], true),
      'c-empty': curriculum('c-empty', []),
    };
  }
  private find(kind: 'grade' | 'level' | 'lesson', id: string): any {
    for (const c of Object.values(this.rows)) {
      for (const g of c.grades) {
        if (kind === 'grade' && g.gradeid === id) return g;
        for (const l of g.levels) {
          if (kind === 'level' && l.levelid === id) return l;
          for (const s of l.lessons) if (kind === 'lesson' && s.lessonid === id) return s;
        }
      }
    }
    return null;
  }
  private gradeOfLevel(id: string): any {
    for (const c of Object.values(this.rows)) for (const g of c.grades) if (g.levels.some((l: any) => l.levelid === id)) return g;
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
    if (method === 'GET' && pub) return reply(json(200, { error: false, data: { curriculumid: pub[1], publicationstatus: 'never', publishedat: null, changedsincepublish: false, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    const one = /^\/curriculum\/([^/]+)$/.exec(path);
    if (method === 'GET' && one && this.rows[one[1]]) return reply(json(200, { error: false, data: this.rows[one[1]] }));
    if (method === 'GET' && path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
    if (method === 'POST' && path === '/country') return reply(json(200, { error: false, data: { data: [{ countryid: 'k-1', countryname: 'Testland' }] } }));
    if (method === 'POST' && path === '/subject') return reply(json(200, { error: false, data: { data: [{ subjectid: 's-1', subjectname: 'Design' }] } }));

    const write = ['POST', 'DELETE', 'PATCH', 'PUT'].includes(method);
    if (write) {
      this.calls.push({ method, path, body: body() });
      const said = this.answers[`${method} ${path}`];
      if (said) return reply(json(said.status, said.body));
    }
    if (method === 'POST' && path === '/grade/create') {
      const b = body();
      const row = grade(`new-g${this.next++}`, b.gradename, b.gradeorder, [], { passing_points: b.passing_points, points: 0 });
      this.rows[b.curriculumid].grades.push(row);
      return reply(json(200, { error: false, data: this.gradeAnswersWithoutId ? {} : row }));
    }
    if (method === 'POST' && path === '/level/create') {
      const b = body();
      const row = level(`new-m${this.next++}`, b.levelname, b.levelorder, [], { quiz_points: b.quiz_points, passing_points: b.passing_points, points: 0 });
      this.find('grade', b.gradeid).levels.push(row);
      return reply(json(200, { error: false, data: row }));
    }
    if (method === 'POST' && path === '/lesson/create') {
      const b = body();
      const row = lesson(`new-s${this.next++}`, b.lessonname, b.lessonorder);
      this.find('level', b.levelid).lessons.push(row);
      return reply(json(200, { error: false, data: row }));
    }
    const del = /^\/(grade|level)\/([^/]+)$/.exec(path);
    if (method === 'DELETE' && del) {
      const row = this.find(del[1] as 'grade' | 'level', del[2]);
      if (row) row.isdeleted = true;
      return reply(json(200, { error: false }));
    }
    void this.gradeOfLevel;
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
const rowFor = (page: Page, key: string) => page.locator(`[data-testid="tree-row"][data-key="${key}"]`);
const addRow = (page: Page, parentKey: string) => page.locator(`[data-testid="tree-add-row"][data-key="add:${parentKey}"]`);
const writes = (c: Central) => c.calls.filter((x) => x.method === 'POST' || x.method === 'DELETE');
async function open(page: Page, id: string, query = ''): Promise<void> {
  await page.goto(`/curriculum/workspace/${id}${query}`);
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('tree-row').first()).toBeVisible();
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.evaluate(() => document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }));
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};

test.describe('the workspace: add and delete', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, [...VIEW, ...WRITE]);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a module is added from the tree: the request, the new module selected, its heading focused, one notice', async ({ page }) => {
    await open(page, 'c-school');
    // the Add row is the last row inside its grade
    await expect(page.locator('[data-testid="tree-row"], [data-testid="tree-add-row"]').filter({ hasText: /\S/ }).nth(0)).toBeVisible();
    await expect(addRow(page, 'grade:g1')).toHaveText('+ Add module');
    await addRow(page, 'grade:g1').click();
    await expect(page.getByLabel('Module name', { exact: true }).and(page.locator('input'))).toBeFocused();
    await shot(page, '2b-add-row');
    await page.getByTestId('add-name').fill(NEW_MODULE);
    await page.getByTestId('add-name').press('Enter');
    await expect(page.getByTestId('node-heading')).toBeFocused();
    expect(writes(central)).toEqual([{ method: 'POST', path: '/level/create', body: { levelname: NEW_MODULE, gradeid: 'g1', levelorder: 3, quiz_points: 100, passing_points: 0 } }]);
    await expect(page).toHaveURL(/\?node=level:new-m1$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(NEW_MODULE);
    await expect(rowFor(page, 'level:new-m1')).toHaveAttribute('aria-selected', 'true');
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText(NEW_MODULE);
    await expect(page.getByTestId('add-row')).toHaveCount(0);
  });

  test('focus lands on the new node\'s heading in every add path, even when the tree re-read is slow', async ({ page }) => {
    // a slow re-read leaves the new key unknown for a while: the selection falls back to the curriculum meanwhile
    const add = async (open_: () => Promise<void>, name: string, urlRe: RegExp) => {
      central.treeDelay = 700;
      await open_();
      await page.getByTestId('add-name').fill(name);
      await page.getByTestId('add-name').press('Enter');
      await expect(page).toHaveURL(urlRe);
      await expect(page.getByTestId('workspace-title')).toHaveText(name);
      await expect(page.getByTestId('node-heading')).toBeFocused();
      central.treeDelay = 0;
    };
    await open(page, 'c-school');
    await add(() => page.getByTestId('add-header').click(), NEW_GRADE, /\?node=grade:new-g/);
    await page.goto('/curriculum/workspace/c-school?node=grade:g1');
    await expect(page.getByTestId('workspace-title')).toHaveText(G1);
    await add(() => page.getByTestId('add-header').click(), NEW_MODULE, /\?node=level:new-m/);
    await page.goto('/curriculum/workspace/c-school?node=grade:g1');
    await expect(page.getByTestId('workspace-title')).toHaveText(G1);
    await add(() => addRow(page, 'grade:g1').click(), 'ម៉ូឌុលទីបី', /\?node=level:new-m/);
    await page.goto('/curriculum/workspace/c-school');
    await expect(page.getByTestId('workspace-title')).toHaveText(CUR);
    await add(() => addRow(page, 'cur:c-school').click(), 'ថ្នាក់ទីបួន', /\?node=grade:new-g/);
    await open(page, 'c-hidden');
    await add(() => addRow(page, 'cur:c-hidden').click(), 'ម៉ូឌុលទីបួន', /\?node=level:new-m/);
  });

  test('a grade is added from the curriculum child list header, in the next order', async ({ page }) => {
    await open(page, 'c-school');
    await expect(page.getByTestId('add-header')).toHaveText('+ Add track');
    await page.getByTestId('add-header').click();
    await expect(page.getByLabel('Track name', { exact: true }).and(page.locator('input'))).toBeFocused();
    await page.getByTestId('add-name').fill(NEW_GRADE);
    await page.getByTestId('add-submit').click();
    await expect(page.getByTestId('node-heading')).toBeFocused();
    await expect.poll(() => writes(central)).toEqual([{ method: 'POST', path: '/grade/create', body: { gradename: NEW_GRADE, curriculumid: 'c-school', gradeorder: 4, passing_points: 0 } }]);
    await expect(page).toHaveURL(/\?node=grade:new-g1$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(NEW_GRADE);
  });

  test('a lesson is added from the module child list after the largest order, and its row takes focus', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m1');
    await expect(page.getByTestId('add-header')).toHaveText('+ Add lesson');
    await page.getByTestId('add-header').click();
    await page.getByTestId('add-name').fill(NEW_LESSON);
    await page.getByTestId('add-name').press('Enter');
    await expect.poll(() => writes(central)).toEqual([{ method: 'POST', path: '/lesson/create', body: { lessonname: NEW_LESSON, levelid: 'm1', lessonorder: 5 } }]);
    await expect(page.locator('[data-testid="child-row"][data-key="lesson:new-s1"]')).toBeFocused();
    await expect(page.getByTestId('child-name').nth(2)).toHaveText(NEW_LESSON);
    await expect(notices(page)).toHaveCount(1);
  });

  test('a lesson added from the tree selects its module and shows in its list', async ({ page }) => {
    await open(page, 'c-school');
    await addRow(page, 'level:m2').click();
    await page.getByTestId('add-name').fill(NEW_LESSON);
    await page.getByTestId('add-name').press('Enter');
    await expect.poll(() => writes(central)).toEqual([{ method: 'POST', path: '/lesson/create', body: { lessonname: NEW_LESSON, levelid: 'm2', lessonorder: 1 } }]);
    await expect(page).toHaveURL(/\?node=level:m2$/);
    await expect(page.locator('[data-testid="child-row"][data-key="lesson:new-s1"]')).toBeFocused();
  });

  test('the Add row sits after the module quiz row, and in the tree it is reachable by keyboard', async ({ page }) => {
    await open(page, 'c-school');
    const keys = await page.locator('[role="treeitem"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['key']));
    expect(keys.indexOf('add:level:m1')).toBe(keys.indexOf('quiz:m1') + 1);
    await rowFor(page, 'quiz:m1').focus();
    await page.keyboard.press('ArrowDown');
    await expect(addRow(page, 'level:m1')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Lesson name', { exact: true }).and(page.locator('input'))).toBeFocused();
    // typing keeps its keys inside the field: Home and arrows do not move the tree
    await page.getByTestId('add-name').fill('abcdef');
    await page.keyboard.press('Home');
    await expect(page.getByTestId('add-name')).toBeFocused();
  });

  test('a taken name (409) is said once and the typed name stays', async ({ page }) => {
    central.answers['POST /level/create'] = { status: 409, body: { error: true, code: 'ALREADY_EXISTS', errormessage: 'That module already exists.' } };
    await open(page, 'c-school', '?node=grade:g1');
    await page.getByTestId('add-header').click();
    await page.getByTestId('add-name').fill(M1);
    await page.getByTestId('add-submit').click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That module already exists.');
    await expect(page.getByTestId('add-name')).toHaveValue(M1);
    await expect(page.getByTestId('add-name')).toBeEnabled();
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    expect(writes(central)).toHaveLength(1);
  });

  test('a name that breaks the rules is refused in the field and nothing is sent; Escape cancels and focus returns', async ({ page }) => {
    await open(page, 'c-school');
    await addRow(page, 'grade:g1').click();
    await page.getByTestId('add-name').fill('ab');
    await page.getByTestId('add-submit').click();
    await expect(page.getByTestId('add-error')).toHaveText('A name needs 3 to 50 characters.');
    await page.getByTestId('add-name').fill('a#bc');
    await page.getByTestId('add-name').press('Enter');
    await expect(page.getByTestId('add-error')).toHaveText('Special characters are not allowed.');
    expect(writes(central)).toHaveLength(0);
    await page.getByTestId('add-name').press('Escape');
    await expect(page.getByTestId('add-row')).toHaveCount(0);
    await expect(addRow(page, 'grade:g1')).toBeFocused();
    // from a header button, Escape returns to that button
    await page.getByTestId('add-header').click();
    await page.getByTestId('add-name').press('Escape');
    await expect(page.getByTestId('add-header')).toBeFocused();
    expect(writes(central)).toHaveLength(0);
  });

  test('Add rows are hidden while the tree is filtered, and come back', async ({ page }) => {
    await open(page, 'c-school');
    await expect(page.getByTestId('tree-add-row').first()).toBeVisible();
    await page.getByTestId('tree-filter').fill('ម៉ូឌុល');
    await expect(rowFor(page, 'level:m1')).toBeVisible();
    await expect(page.getByTestId('tree-add-row')).toHaveCount(0);
    await page.getByTestId('tree-filter').fill('add');
    await expect(page.getByTestId('tree-no-matches')).toBeVisible();
    await page.getByTestId('tree-filter-clear').click();
    await expect(page.getByTestId('tree-add-row').first()).toBeVisible();
  });

  test('with the single grade hidden, a module is added to that grade', async ({ page }) => {
    await open(page, 'c-hidden');
    await expect(addRow(page, 'cur:c-hidden')).toHaveText('+ Add module');
    await addRow(page, 'cur:c-hidden').click();
    await page.getByTestId('add-name').fill(NEW_MODULE);
    await page.getByTestId('add-name').press('Enter');
    await expect(page.getByTestId('node-heading')).toBeFocused();
    expect(writes(central)).toEqual([{ method: 'POST', path: '/level/create', body: { levelname: NEW_MODULE, gradeid: 'g9', levelorder: 2, quiz_points: 100, passing_points: 0 } }]);
  });

  test('with no grade and single tiers hidden, the grade is made first (named for the curriculum), then the module', async ({ page }) => {
    await open(page, 'c-nogrades');
    await expect(page.getByTestId('empty-add')).toHaveText('+ Add module');
    await page.getByTestId('empty-add').click();
    await page.getByTestId('add-name').fill(NEW_MODULE);
    await page.getByTestId('add-name').press('Enter');
    await expect(page.getByTestId('node-heading')).toBeFocused();
    expect(writes(central)).toEqual([
      { method: 'POST', path: '/grade/create', body: { gradename: CUR, curriculumid: 'c-nogrades', gradeorder: 1, passing_points: 0 } },
      { method: 'POST', path: '/level/create', body: { levelname: NEW_MODULE, gradeid: 'new-g1', levelorder: 1, quiz_points: 100, passing_points: 0 } },
    ]);
    await expect(notices(page)).toHaveCount(1);
    // the grade stays hidden: the tree shows the module directly under the curriculum
    await expect(rowFor(page, 'grade:new-g1')).toHaveCount(0);
    await expect(rowFor(page, 'level:new-m2')).toBeVisible();
  });

  test('if the module fails after the grade was made, the grade stays, one notice is shown, and a retry reuses the grade', async ({ page }) => {
    central.answers['POST /level/create'] = { status: 400, body: { error: true, errormessage: 'Not allowed', fields: [{ field: 'levelname', message: 'The module could not be created.' }] } };
    await open(page, 'c-nogrades');
    await page.getByTestId('empty-add').click();
    await page.getByTestId('add-name').fill(NEW_MODULE);
    await page.getByTestId('add-name').press('Enter');
    await expect(notices(page)).toHaveCount(1);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(page.getByTestId('add-name')).toHaveValue(NEW_MODULE);
    expect(central.rows['c-nogrades'].grades).toHaveLength(1);
    // retry: the module only, in the grade that was made
    central.answers['POST /level/create'] = undefined;
    await page.getByTestId('add-submit').click();
    await expect(page.getByTestId('node-heading')).toBeFocused();
    expect(writes(central).map((w) => w.path)).toEqual(['/grade/create', '/level/create', '/level/create']);
    expect(writes(central)[2].body.gradeid).toBe('new-g1');
    expect(central.rows['c-nogrades'].grades).toHaveLength(1);
  });

  test('an empty curriculum with grades shown adds a grade from its empty card', async ({ page }) => {
    await open(page, 'c-empty');
    await expect(page.getByTestId('empty-add')).toHaveText('+ Add track');
    await page.getByTestId('empty-add').click();
    await page.getByTestId('add-name').fill(NEW_GRADE);
    await page.getByTestId('add-name').press('Enter');
    await expect.poll(() => writes(central)).toEqual([{ method: 'POST', path: '/grade/create', body: { gradename: NEW_GRADE, curriculumid: 'c-empty', gradeorder: 1, passing_points: 0 } }]);
    await expect(page.getByTestId('workspace-title')).toHaveText(NEW_GRADE);
  });

  test('deleting a module with nothing in it: the words, the request, its grade selected, focus on its heading', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m2');
    await page.getByTestId('node-delete').click();
    await expect(page.getByTestId('delete-confirm')).toHaveAttribute('role', 'alertdialog');
    await expect(page.getByTestId('delete-title')).toHaveText(`Delete "${M2}"?`);
    await expect(page.getByTestId('delete-body')).toHaveText("It disappears from the workspace and from learners after the next publish. This can't be undone.");
    await expect(page.getByTestId('delete-cancel')).toBeFocused();
    await shot(page, '2b-delete-confirm');
    // Escape closes it, nothing sent, focus back on the button
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('delete-confirm')).toHaveCount(0);
    await expect(page.getByTestId('node-delete')).toBeFocused();
    expect(writes(central)).toHaveLength(0);
    await page.getByTestId('node-delete').click();
    await page.getByTestId('delete-ok').click();
    await expect.poll(() => writes(central)).toEqual([{ method: 'DELETE', path: '/level/m2', body: null }]);
    await expect(page).toHaveURL(/\?node=grade:g1$/);
    await expect(page.getByTestId('node-heading')).toBeFocused();
    await expect(page.getByTestId('workspace-title')).toHaveText(G1);
    await expect(rowFor(page, 'level:m2')).toHaveCount(0);
    await expect(notices(page)).toHaveCount(1);
  });

  test('deleting an empty grade selects the curriculum', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g2');
    await page.getByTestId('node-delete').click();
    await expect(page.getByTestId('delete-title')).toHaveText(`Delete "${G2}"?`);
    await page.getByTestId('delete-ok').click();
    await expect.poll(() => writes(central)).toEqual([{ method: 'DELETE', path: '/grade/g2', body: null }]);
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(CUR);
    await expect(page.getByTestId('settings-heading')).toBeFocused();
    await expect(rowFor(page, 'grade:g2')).toHaveCount(0);
  });

  test('a module with lessons cannot be deleted: no request, the list, links, Close', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m1');
    await page.getByTestId('node-delete').click();
    await expect(page.getByTestId('delete-blocked')).toHaveAttribute('role', 'dialog');
    await expect(page.getByTestId('delete-title')).toHaveText(`"${M1}" can't be deleted yet`);
    await expect(page.getByTestId('delete-caption')).toHaveText('Lessons · 2');
    await expect(page.getByTestId('delete-advice')).toHaveText('Remove these first, then you can delete it.');
    await expect(page.getByTestId('delete-blocker')).toHaveText(['មេរៀនមួយ', 'មេរៀនពីរ']);
    await expect(page.getByTestId('delete-blocker').first()).toHaveAttribute('href', '/curriculum/workspace/c-school?node=lesson:s1');
    await expect(page.getByTestId('delete-ok')).toHaveCount(0);
    await shot(page, '2b-delete-blocked');
    await page.getByTestId('delete-close').click();
    await expect(page.getByTestId('node-delete')).toBeFocused();
    expect(writes(central)).toHaveLength(0);
  });

  test('a grade with modules cannot be deleted; its links select the module', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    await page.getByTestId('node-delete').click();
    await expect(page.getByTestId('delete-title')).toHaveText(`"${G1}" can't be deleted yet`);
    await expect(page.getByTestId('delete-caption')).toHaveText('Modules · 2');
    await expect(page.getByTestId('delete-blocker')).toHaveText([M1, M2]);
    await page.getByTestId('delete-blocker').nth(1).click();
    await expect(page).toHaveURL(/\?node=level:m2$/);
    await expect(page.getByTestId('delete-blocked')).toHaveCount(0);
    await expect(page.getByTestId('node-heading')).toBeFocused();
    expect(writes(central)).toHaveLength(0);
  });

  test('a refusal from central is shown once and nothing changes', async ({ page }) => {
    central.answers['DELETE /level/m2'] = { status: 400, body: { error: true, errormessage: 'x', fields: [{ field: 'levelid', message: 'Track would be worth 0 points if it lost this module.' }] } };
    await open(page, 'c-school', '?node=level:m2');
    await page.getByTestId('node-delete').click();
    await page.getByTestId('delete-ok').click();
    await expect(notices(page)).toHaveCount(1);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(page.getByTestId('delete-confirm')).toHaveCount(0);
    await expect(page).toHaveURL(/\?node=level:m2$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(M2);
    await expect(page.getByTestId('node-delete')).toBeFocused();
    expect(writes(central)).toHaveLength(1);
  });

  test('Delete waits while the card has unsaved edits', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m2');
    await expect(page.getByTestId('node-delete')).toBeEnabled();
    await page.getByTestId('node-name').fill(NEW_MODULE);
    await expect(page.getByTestId('node-delete')).toBeDisabled();
    await expect(page.getByTestId('node-delete-dirty')).toHaveText('Save or discard your changes first.');
    await page.getByTestId('node-discard').click();
    await expect(page.getByTestId('node-delete')).toBeEnabled();
  });

  test('a module with lessons and a quiz counts only its lessons in the list heading', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m1');
    // two live lessons (the deleted one is gone) and a quiz row, which is listed but not counted
    await expect(page.getByTestId('child-row')).toHaveCount(3);
    await expect(page.locator('#children-h')).toHaveText('Lessons · 2');
  });

  test('a grade made by a failed try in one curriculum is not used in another', async ({ page }) => {
    central.answers['POST /level/create'] = { status: 400, body: { error: true, errormessage: 'Not allowed', fields: [{ field: 'levelname', message: 'The module could not be created.' }] } };
    await open(page, 'c-nogrades');
    await page.getByTestId('empty-add').click();
    await page.getByTestId('add-name').fill(NEW_MODULE);
    await page.getByTestId('add-name').press('Enter');
    await expect(notices(page)).toHaveCount(1);
    await expect.poll(() => writes(central).length).toBe(2);
    central.answers['POST /level/create'] = undefined;
    // the same page component moves to another curriculum (browser history)
    await page.evaluate(() => {
      history.pushState({}, '', '/curriculum/workspace/c-nogrades2');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByTestId('empty-state')).toBeVisible();
    await expect(page).toHaveURL(/c-nogrades2$/);
    await page.getByTestId('empty-add').click();
    await page.getByTestId('add-name').fill(NEW_MODULE);
    await page.getByTestId('add-name').press('Enter');
    await expect.poll(() => writes(central).length).toBe(4);
    const [, , grade2, level2] = writes(central);
    expect(grade2).toMatchObject({ path: '/grade/create', body: { curriculumid: 'c-nogrades2' } });
    expect(level2.path).toBe('/level/create');
    expect(level2.body.gradeid).toBe('new-g2');
    expect(level2.body.gradeid).not.toBe('new-g1');
  });

  test('while the tree is read again no second add can be sent, so two adds never share an order', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m2');
    await page.getByTestId('add-header').click();
    await page.getByTestId('add-name').fill(NEW_LESSON);
    central.treeDelay = 1500;
    await page.getByTestId('add-name').press('Enter');
    await expect.poll(() => writes(central).length).toBe(1);
    // the re-read is under way: every Add control waits
    await expect(page.getByTestId('add-header')).toBeDisabled();
    await expect(addRow(page, 'level:m2')).toHaveAttribute('aria-disabled', 'true');
    // the keyboard on the tree's Add row does nothing either: no form opens while the re-read is under way
    await addRow(page, 'level:m2').focus();
    await page.keyboard.press('Enter');
    await settled(page);
    await expect(page.getByTestId('add-row')).toHaveCount(0);
    await expect(page.getByTestId('tree-add-form')).toHaveCount(0);
    central.treeDelay = 0;
    await expect(page.getByTestId('add-header')).toBeEnabled();
    await page.getByTestId('add-header').click();
    await page.getByTestId('add-name').fill('មេរៀនទីពីរ');
    await page.getByTestId('add-name').press('Enter');
    await expect.poll(() => writes(central).length).toBe(2);
    expect(writes(central).map((w) => w.body.lessonorder)).toEqual([1, 2]);
  });

  test('arrowing onto the open form puts focus in its field, and Escape closes it back to the Add row', async ({ page }) => {
    await open(page, 'c-school');
    await addRow(page, 'level:m1').click();
    await expect(page.getByLabel('Lesson name', { exact: true }).and(page.locator('input'))).toBeFocused();
    await expect(page.getByTestId('tree-add-form')).toHaveAttribute('aria-label', 'Lesson name');
    await rowFor(page, 'quiz:m1').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('add-name')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('add-row')).toHaveCount(0);
    await expect(addRow(page, 'level:m1')).toBeFocused();
  });

  test('Enter in a form that is open does not send while the tree is read again', async ({ page }) => {
    central.answers['POST /level/create'] = { status: 400, body: { error: true, errormessage: 'Not allowed', fields: [{ field: 'levelname', message: 'The module could not be created.' }] } };
    await open(page, 'c-nogrades');
    await page.getByTestId('empty-add').click();
    await page.getByTestId('add-name').fill(NEW_MODULE);
    central.treeDelay = 2500;
    await page.getByTestId('add-name').press('Enter');
    await expect(notices(page)).toHaveCount(1);
    // the grade was made and the module refused; the form stays open while the tree is read again
    await expect(page.getByTestId('add-submit')).toBeDisabled();
    await page.getByTestId('add-name').press('Enter');
    await settled(page);
    expect(writes(central).map((w) => w.path)).toEqual(['/grade/create', '/level/create']);
  });

  test('a grade made first that answers without an id says so once and sends no module', async ({ page }) => {
    central.gradeAnswersWithoutId = true;
    await open(page, 'c-nogrades');
    await page.getByTestId('empty-add').click();
    await page.getByTestId('add-name').fill(NEW_MODULE);
    await page.getByTestId('add-name').press('Enter');
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('The module could not be added. Try again.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    expect(writes(central).map((w) => w.path)).toEqual(['/grade/create']);
    await expect(page.getByTestId('add-name')).toHaveValue(NEW_MODULE);
    // the grade was made all the same: a retry finds it in the re-read tree and puts the module in it, making no second grade
    central.gradeAnswersWithoutId = false;
    central.answers['POST /grade/create'] = undefined;
    await expect(page.getByTestId('add-submit')).toBeEnabled();
    await page.getByTestId('add-submit').click();
    await expect(page.getByTestId('node-heading')).toBeFocused();
    expect(writes(central).map((w) => w.path)).toEqual(['/grade/create', '/level/create']);
    expect(writes(central)[1].body.gradeid).toBe('new-g1');
    expect(central.rows['c-nogrades'].grades).toHaveLength(1);
  });
});

test.describe('without permission', () => {
  test('no Add rows, buttons or empty-card add without create permissions, and no Delete without delete permissions', async ({ page }) => {
    const central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, VIEW);
    await open(page, 'c-school', '?node=level:m2');
    await expect(page.getByTestId('node-name')).toBeEnabled();
    await expect(page.getByTestId('node-delete')).toHaveCount(0);
    await expect(page.getByTestId('add-header')).toHaveCount(0);
    await expect(page.getByTestId('tree-add-row')).toHaveCount(0);
    await open(page, 'c-empty');
    await expect(page.getByTestId('empty-state')).toBeVisible();
    await expect(page.getByTestId('empty-add')).toHaveCount(0);
  });

  test('a person who may add lessons only gets the lesson rows', async ({ page }) => {
    const central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, [...VIEW, 'create_lesson']);
    await open(page, 'c-school');
    await expect(page.getByTestId('tree-add-row')).toHaveCount(2);
    await expect(addRow(page, 'level:m1')).toBeVisible();
    await expect(addRow(page, 'level:m2')).toBeVisible();
  });
});
