import { mkdirSync } from 'node:fs';
import { Locator, Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, slice 2c: reordering grades, modules and lessons in the child lists, by mouse and keyboard. Every
 * answer is a mocked route and the session is a token written into session storage: no API, no sign-in, no database. Names are
 * invented, in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const VIEW = ['view_curriculum', 'update_curriculum', 'publish_curriculum', 'view_lesson', 'view_level_quiz'];
const UPDATE = ['update_grade', 'update_level', 'update_lesson'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.SHOTS_DIR ?? '';

const CUR = 'ការថែទាំអតិថិជន';
const G1 = 'ថ្នាក់ទីមួយ';
const G2 = 'ថ្នាក់ទីពីរ';
const M1 = 'ម៉ូឌុលមួយ';
const M2 = 'ម៉ូឌុលពីរ';
const M3 = 'ម៉ូឌុលបី';
const S1 = 'មេរៀនមួយ';
const S2 = 'មេរៀនពីរ';
const S3 = 'មេរៀនបី';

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

/** The invented central: it keeps the order of every list and applies a reorder as the real one does (one to n, in the order given). */
class Central {
  rows: Record<string, any> = {};
  calls: Call[] = [];
  /** Answers per request, as `METHOD path`; absent means succeed and apply. */
  answers: Record<string, { status: number; body: unknown } | undefined> = {};
  /** Milliseconds a reorder waits before answering. */
  reorderDelay = 0;
  /** Milliseconds the tree read waits before answering. */
  treeDelay = 0;
  constructor() {
    this.reset();
  }
  reset(): void {
    this.rows = {
      // grade one: three modules, the middle one switched off, and a deleted one; the first has three lessons (the middle off, one deleted) and a quiz
      'c-school': curriculum('c-school', [
        grade('g1', G1, 1, [
          level('m1', M1, 1, [lesson('s1', S1, 1), lesson('s2', S2, 2, { lessonstatus: false }), lesson('s3', S3, 3), lesson('s-gone', 'មេរៀនដែលលុប', 9, { isdeleted: true })], { levelquiz: { questioncount: 2, activequestioncount: 2 } }),
          level('m2', M2, 2, [], { levelstatus: false }),
          level('m3', M3, 3, [lesson('t1', 'មេរៀនតែមួយ', 1)]),
          level('m-gone', 'ម៉ូឌុលដែលលុប', 7, [], { isdeleted: true }),
        ]),
        grade('g2', G2, 2, [level('n1', 'ម៉ូឌុលតែមួយ', 1)]),
      ]),
      'c-hidden': curriculum('c-hidden', [grade('g9', G1, 1, [level('h1', M1, 1), level('h2', M2, 2), level('h3', M3, 3)])], true),
    };
  }
  private listFor(kind: string, id: string): any[] | null {
    for (const c of Object.values(this.rows)) {
      if (kind === 'grade' && c.curriculumid === id) return c.grades;
      for (const g of c.grades) {
        if (kind === 'level' && g.gradeid === id) return g.levels;
        for (const l of g.levels) if (kind === 'lesson' && l.levelid === id) return l.lessons;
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
      return found ? reply(json(200, { error: false, data: [structuredClone(found)] })) : reply(json(400, { error: true, errormessage: 'x', fields: [] }));
    }
    const pub = /^\/curriculum\/publication\/(.+)$/.exec(path);
    if (method === 'GET' && pub) return reply(json(200, { error: false, data: { curriculumid: pub[1], publicationstatus: 'never', publishedat: null, changedsincepublish: false, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    const one = /^\/curriculum\/([^/]+)$/.exec(path);
    if (method === 'GET' && one && this.rows[one[1]]) return reply(json(200, { error: false, data: this.rows[one[1]] }));
    if (method === 'GET' && path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
    if (method === 'POST' && path === '/country') return reply(json(200, { error: false, data: { data: [{ countryid: 'k-1', countryname: 'Testland' }] } }));
    if (method === 'POST' && path === '/subject') return reply(json(200, { error: false, data: { data: [{ subjectid: 's-1', subjectname: 'Design' }] } }));

    if (['POST', 'DELETE', 'PATCH', 'PUT'].includes(method)) {
      this.calls.push({ method, path, body: body() });
      const said = this.answers[`${method} ${path}`];
      if (said) return reply(json(said.status, said.body));
    }
    const re = /^\/(grade|level|lesson)\/reorder\/([^/]+)$/.exec(path);
    if (method === 'PUT' && re) {
      if (this.reorderDelay) await new Promise((done) => setTimeout(done, this.reorderDelay));
      const kind = re[1];
      const list = this.listFor(kind, re[2]);
      if (list === null) return reply(json(404, { error: true, errormessage: 'Not found' }));
      const ids: string[] = body()?.[`${kind}ids`] ?? [];
      const idOf = (r: any) => r[`${kind}id`];
      const live = list.filter((r) => !r.isdeleted).map(idOf);
      if (ids.length !== live.length || new Set(ids).size !== ids.length || !live.every((id) => ids.includes(id))) {
        return reply(json(400, { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: `${kind}ids`, message: `The list must hold every ${kind} once each, and no other.` }] }));
      }
      ids.forEach((id, i) => {
        list.find((r) => idOf(r) === id)[`${kind}order`] = i + 1;
      });
      list.sort((a, b) => a[`${kind}order`] - b[`${kind}order`]);
      return reply(json(200, { error: false, data: true }));
    }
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
const rows = (page: Page) => page.getByTestId('child-row');
const names = (page: Page) => page.getByTestId('child-name').allInnerTexts();
const handleOf = (page: Page, key: string): Locator => page.locator(`[data-testid="child-row"][data-key="${key}"] [data-testid="reorder-handle"]`);
const live = (page: Page) => page.getByTestId('reorder-live');
const reorders = (c: Central) => c.calls.filter((x) => x.method === 'PUT' && x.path.includes('/reorder/'));
const otherWrites = (c: Central) => c.calls.filter((x) => !x.path.includes('/reorder/'));
async function open(page: Page, id: string, query = ''): Promise<void> {
  await page.goto(`/curriculum/workspace/${id}${query}`);
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('tree-row').first()).toBeVisible();
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    // the list is what is shown: scrolled to, with the focus ring still on its handle
    await page.getByTestId('child-list').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};
/** Drags one handle onto another row with the mouse, in small steps as a hand does. */
async function drag(page: Page, from: Locator, to: Locator, below = true): Promise<void> {
  // both ends must be on screen: the pointer cannot go below the window
  await to.scrollIntoViewIfNeeded();
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  const x = a.x + a.width / 2;
  const y = a.y + a.height / 2;
  // a mouse goes where the eye sees the handle: wait out the page's loading overlay, which would take the press
  await expect.poll(() => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-testid="reorder-handle"]') !== null, [x, y])).toBe(true);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + (below ? 40 : -40), { steps: 8 });
  await page.mouse.move(x + 10, b.y + (below ? b.height * 0.8 : b.height * 0.2), { steps: 12 });
  // a frame for the list to settle on the place under the pointer before it is let go
  await page.waitForTimeout(250);
  await page.mouse.up();
}

test.describe('the workspace: reorder', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, [...VIEW, ...UPDATE]);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a module dragged down by mouse: the whole list is sent, the switched-off module in it, the new order shown, one notice', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    expect(await names(page)).toEqual([M1, M2, M3]);
    await expect(handleOf(page, 'level:m1')).toHaveAccessibleName(`Drag to reorder ${M1}`);
    await drag(page, handleOf(page, 'level:m1'), rows(page).nth(2));
    await expect.poll(() => reorders(central)).toEqual([{ method: 'PUT', path: '/level/reorder/g1', body: { levelids: ['m2', 'm3', 'm1'] } }]);
    await expect.poll(() => names(page)).toEqual([M2, M3, M1]);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('Order saved.');
    // the tile numbers follow the order, and the tree has been read again in that order
    await expect(page.getByTestId('child-row').first().locator('.child-tile')).toHaveText('1');
    await expect(page.locator('[data-testid="tree-row"][data-key^="level:"]').first()).toHaveAttribute('data-key', 'level:m2');
    expect(otherWrites(central)).toEqual([]);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('keyboard: Space grabs, the arrows move, Space drops; the words are said and focus stays on the moved row\'s handle', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    const handle = handleOf(page, 'level:m1');
    await handle.focus();
    await page.keyboard.press('Space');
    await expect(live(page)).toHaveText(`${M1} grabbed. Position 1 of 3. Use the arrow keys to move, Space to drop, Escape to cancel.`);
    await expect(handle).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(live(page)).toHaveText(`${M1} moved. Position 2 of 3.`);
    await expect(handle).toBeFocused();
    expect(await names(page)).toEqual([M2, M1, M3]);
    await page.keyboard.press('ArrowDown');
    await expect(live(page)).toHaveText(`${M1} moved. Position 3 of 3.`);
    await expect(handle).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(live(page)).toHaveText(`${M1} cannot move further. Position 3 of 3.`);
    await page.keyboard.press('ArrowUp');
    await expect(live(page)).toHaveText(`${M1} moved. Position 2 of 3.`);
    await shot(page, '2c-keyboard-move');
    expect(reorders(central)).toEqual([]);
    await page.keyboard.press('Enter');
    await expect(live(page)).toHaveText(`${M1} dropped. Position 2 of 3.`);
    await expect.poll(() => reorders(central)).toEqual([{ method: 'PUT', path: '/level/reorder/g1', body: { levelids: ['m2', 'm1', 'm3'] } }]);
    await expect(notices(page)).toHaveCount(1);
    await expect(handle).toHaveAttribute('aria-pressed', 'false');
    await expect(handle).toBeFocused();
    expect(await names(page)).toEqual([M2, M1, M3]);
    await shot(page, '2c-after-drop');
  });

  test('Escape puts the row back with no request, and says so', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    const handle = handleOf(page, 'level:m2');
    await handle.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    expect(await names(page)).toEqual([M2, M1, M3]);
    await page.keyboard.press('Escape');
    await expect(live(page)).toHaveText(`${M2} put back. Position 2 of 3.`);
    expect(await names(page)).toEqual([M1, M2, M3]);
    await expect(handle).toBeFocused();
    await settled(page);
    expect(central.calls).toEqual([]);
    expect(await notices(page).count()).toBe(0);
  });

  test('a grab dropped where it started sends nothing', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    await handleOf(page, 'level:m2').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Space');
    await settled(page);
    expect(central.calls).toEqual([]);
    expect(await notices(page).count()).toBe(0);
  });

  test('a refusal puts the old order back and its reason is shown once', async ({ page }) => {
    central.answers['PUT /level/reorder/g1'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'levelids', message: 'The list must hold every module once each.' }] } };
    await open(page, 'c-school', '?node=grade:g1');
    await handleOf(page, 'level:m1').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('The list must hold every module once each.');
    await expect.poll(() => names(page)).toEqual([M1, M2, M3]);
    await expect(handleOf(page, 'level:m1')).toBeFocused();
    await expect(handleOf(page, 'level:m1')).not.toHaveAttribute('aria-disabled', 'true');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    expect(reorders(central)).toHaveLength(1);
  });

  test('every handle of the list is locked from the drop until the save and the re-read have answered', async ({ page }) => {
    central.reorderDelay = 700;
    await open(page, 'c-school', '?node=grade:g1');
    await handleOf(page, 'level:m1').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    for (const key of ['level:m1', 'level:m2', 'level:m3']) await expect(handleOf(page, key)).toHaveAttribute('aria-disabled', 'true');
    // keys do nothing while it is locked
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    expect(await names(page)).toEqual([M2, M1, M3]);
    await expect(handleOf(page, 'level:m1')).not.toHaveAttribute('aria-disabled', 'true', { timeout: 5000 });
    for (const key of ['level:m2', 'level:m3']) await expect(handleOf(page, key)).not.toHaveAttribute('aria-disabled', 'true');
    expect(reorders(central)).toHaveLength(1);
  });

  test('the lock also covers the re-read of the tree: after "Order saved." the handles stay locked until the read answers', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    central.treeDelay = 1500;
    await handleOf(page, 'level:m3').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');
    const saved = page.waitForResponse((r) => r.url().includes('/level/reorder/g1') && r.request().method() === 'PUT');
    await page.keyboard.press('Space');
    await saved;
    await expect(notices(page).first()).toContainText('Order saved.');
    // the save has answered and said so; the re-read is still open
    for (const key of ['level:m1', 'level:m2', 'level:m3']) await expect(handleOf(page, key)).toHaveAttribute('aria-disabled', 'true');
    expect(await names(page)).toEqual([M1, M3, M2]);
    await expect(handleOf(page, 'level:m3')).not.toHaveAttribute('aria-disabled', 'true', { timeout: 6000 });
  });

  test('a refusal because the list was stale is not a dead end: the tree is read again and the next try sends the new row too', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    // a module added elsewhere after this page was opened
    central.rows['c-school'].grades[0].levels.push(level('m4', 'ម៉ូឌុលបួន', 4));
    central.treeDelay = 600;
    await handleOf(page, 'level:m1').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(notices(page)).toHaveCount(1);
    expect(reorders(central)).toEqual([{ method: 'PUT', path: '/level/reorder/g1', body: { levelids: ['m2', 'm1', 'm3'] } }]);
    // the lock holds until the re-read has answered
    await expect(handleOf(page, 'level:m2')).toHaveAttribute('aria-disabled', 'true');
    await expect(handleOf(page, 'level:m2')).not.toHaveAttribute('aria-disabled', 'true', { timeout: 6000 });
    expect(await names(page)).toEqual([M1, M2, M3, 'ម៉ូឌុលបួន']);
    await handleOf(page, 'level:m1').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect.poll(() => reorders(central).length).toBe(2);
    expect(reorders(central)[1].body).toEqual({ levelids: ['m2', 'm1', 'm3', 'm4'] });
    await expect(notices(page).last()).toContainText('Order saved.');
    await expect.poll(() => names(page)).toEqual([M2, M1, M3, 'ម៉ូឌុលបួន']);
  });

  test('a row held by the keyboard is put back when focus goes to a blank part of the page, so a later drop cannot save it', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    await handleOf(page, 'level:m1').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    expect(await names(page)).toEqual([M2, M1, M3]);
    await page.getByTestId('workspace-title').click();
    await expect.poll(() => names(page)).toEqual([M1, M2, M3]);
    await expect(handleOf(page, 'level:m1')).toHaveAttribute('aria-pressed', 'false');
    await expect(live(page)).toHaveText(`${M1} put back. Position 1 of 3.`);
    await settled(page);
    expect(central.calls).toEqual([]);
  });

  test('a row held by the keyboard is put back when another handle is clicked', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    await handleOf(page, 'level:m1').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await handleOf(page, 'level:m3').click();
    await expect.poll(() => names(page)).toEqual([M1, M2, M3]);
    await expect(handleOf(page, 'level:m1')).toHaveAttribute('aria-pressed', 'false');
    await settled(page);
    expect(central.calls).toEqual([]);
  });

  test('a mouse drag cannot start while a row is held: the first press only puts it back, the next drag saves the right order', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    await handleOf(page, 'level:m1').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    expect(await names(page)).toEqual([M2, M1, M3]);
    // m2 is first in the held order and second in the tree's: its index differs between the two
    await drag(page, handleOf(page, 'level:m2'), rows(page).nth(2));
    await expect.poll(() => names(page)).toEqual([M1, M2, M3]);
    await settled(page);
    expect(central.calls).toEqual([]);
    await drag(page, handleOf(page, 'level:m2'), rows(page).nth(2));
    await expect.poll(() => reorders(central)).toEqual([{ method: 'PUT', path: '/level/reorder/g1', body: { levelids: ['m1', 'm3', 'm2'] } }]);
    await expect.poll(() => names(page)).toEqual([M1, M3, M2]);
  });

  test('lessons reorder inside their module: the quiz row stays last, has no handle, and is not in the request', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m1');
    expect(await names(page)).toEqual([S1, S2, S3, `${M1} quiz`]);
    await expect(rows(page)).toHaveCount(4);
    await expect(page.locator('[data-testid="child-row"][data-key="quiz:m1"] [data-testid="reorder-handle"]')).toHaveCount(0);
    await expect(page.getByTestId('reorder-handle')).toHaveCount(3);
    await handleOf(page, 'lesson:s3').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(live(page)).toHaveText(`${S3} cannot move further. Position 1 of 3.`);
    await page.keyboard.press('Space');
    // the switched-off lesson is in the list; the deleted one is not
    await expect.poll(() => reorders(central)).toEqual([{ method: 'PUT', path: '/lesson/reorder/m1', body: { lessonids: ['s3', 's1', 's2'] } }]);
    await expect.poll(async () => (await names(page)).slice(0, 3)).toEqual([S3, S1, S2]);
    expect((await names(page))[3]).toBe(`${M1} quiz`);
  });

  test('a lesson dragged past the quiz row stays before it', async ({ page }) => {
    await open(page, 'c-school', '?node=level:m1');
    await drag(page, handleOf(page, 'lesson:s1'), rows(page).nth(3));
    await expect.poll(() => reorders(central)).toEqual([{ method: 'PUT', path: '/lesson/reorder/m1', body: { lessonids: ['s2', 's3', 's1'] } }]);
    await expect.poll(async () => await rows(page).last().getAttribute('data-key')).toBe('quiz:m1');
  });

  test('with the single grade hidden, the curriculum\'s modules reorder under the hidden grade', async ({ page }) => {
    await open(page, 'c-hidden');
    expect(await names(page)).toEqual([M1, M2, M3]);
    await handleOf(page, 'level:h3').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Space');
    await expect.poll(() => reorders(central)).toEqual([{ method: 'PUT', path: '/level/reorder/g9', body: { levelids: ['h3', 'h1', 'h2'] } }]);
    await expect.poll(() => names(page)).toEqual([M3, M1, M2]);
  });

  test('the curriculum\'s grades reorder under the curriculum', async ({ page }) => {
    await open(page, 'c-school');
    expect(await names(page)).toEqual([G1, G2]);
    await drag(page, handleOf(page, 'grade:g2'), rows(page).nth(0), false);
    await expect.poll(() => reorders(central)).toEqual([{ method: 'PUT', path: '/grade/reorder/c-school', body: { gradeids: ['g2', 'g1'] } }]);
    await expect.poll(() => names(page)).toEqual([G2, G1]);
  });

  test('no handles without the permission of that tier; the other tiers keep theirs', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, [...VIEW, 'update_grade']);
    await open(page, 'c-school');
    await expect(page.getByTestId('reorder-handle')).toHaveCount(2);
    await page.goto('/curriculum/workspace/c-school?node=grade:g1');
    await expect(page.getByTestId('child-row').first()).toBeVisible();
    await expect(page.getByTestId('reorder-handle')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(3);
  });

  test('no handles for a list of one row', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g2');
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByTestId('reorder-handle')).toHaveCount(0);
    await page.goto('/curriculum/workspace/c-school?node=level:m3');
    // its one lesson and the module's quiz row
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByTestId('reorder-handle')).toHaveCount(0);
  });

  test('no handles while the tree is filtered, and they come back when the filter is cleared', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    await expect(page.getByTestId('reorder-handle')).toHaveCount(3);
    await page.getByTestId('tree-filter').fill(M1);
    await expect(page.getByTestId('tree-filter')).toHaveValue(M1);
    await expect(page.getByTestId('reorder-handle')).toHaveCount(0);
    await page.getByTestId('tree-filter-clear').click();
    await expect(page.getByTestId('reorder-handle')).toHaveCount(3);
  });

  test('a row held by the keyboard is put back when another node is selected, with no request', async ({ page }) => {
    await open(page, 'c-school', '?node=grade:g1');
    await handleOf(page, 'level:m1').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.locator('[data-testid="tree-row"][data-key="grade:g2"]').click();
    await expect(page).toHaveURL(/node=grade:g2$/);
    await page.locator('[data-testid="tree-row"][data-key="grade:g1"]').click();
    await expect.poll(() => names(page)).toEqual([M1, M2, M3]);
    await expect(handleOf(page, 'level:m1')).toHaveAttribute('aria-pressed', 'false');
    expect(central.calls).toEqual([]);
  });
});
