import { mkdirSync } from 'node:fs';
import { Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, slice 3b: selecting a lesson, its card (title, description, visibility, the points card,
 * translations, delete), its four sections, and the retired lesson list, create and edit addresses.
 * Every answer is a mocked route and the session is a token written into session storage: no API, no sign-in, no database.
 * Names are invented, in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const READ = ['view_curriculum', 'view_lesson', 'view_level', 'view_grade', 'view_level_quiz'];
const WRITE = ['update_curriculum', 'update_lesson', 'delete_lesson', 'publish_curriculum', 'update_level', 'update_grade'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.SHOTS_DIR ?? '';

const CUR = 'ការថែទាំអតិថិជន';
const G1 = 'ថ្នាក់ទីមួយ';
const M1 = 'ម៉ូឌុលមួយ';
const M2 = 'ម៉ូឌុលពីរ';
const L1 = 'មេរៀនទីមួយ';
const L2 = 'មេរៀនទីពីរ';
const L3 = 'មេរៀនទីបី';
const L4 = 'មេរៀនម៉ូឌុលពីរ';

const qlink = (id: string, questionid: string, identifier: string, text: string) => ({ id, questionid, status: true, order: 1, questionidentifier: identifier, questiontext: text, templatetypeid: 1, questionstatus: true, isdeleted: false });
const lessonRow = (id: string, name: string, order: number, extra: Record<string, unknown> = {}) => ({ lessonid: id, lessonname: name, lessonorder: order, lessonstatus: true, isdeleted: false, state: 'never', ...extra });
const levelRow = (id: string, name: string, order: number, lessons: unknown[]) => ({
  levelid: id,
  levelname: name,
  leveldescription: `ពិពណ៌នា ${name}`,
  levelorder: order,
  levelstatus: true,
  isdeleted: false,
  state: 'never',
  points: 300,
  quiz_points: 100,
  passing_points: 100,
  lessons,
  levelquiz: { questioncount: 2, activequestioncount: 2 },
});
const tree = () => ({
  curriculumid: 'c-school',
  curriculumname: CUR,
  curriculumdescription: 'ជំនាញមូលដ្ឋាន',
  curriculumstatus: true,
  isdeleted: false,
  organisationid: 'o-1',
  state: 'changed',
  publicationstatus: 'published',
  publishedat: '2026-10-14T12:00:00.000Z',
  labels: { hideSingleItemTiers: false, labelsresolved: { lesson: { en: { one: 'Lesson', other: 'Lessons' } }, level: { en: { one: 'Module', other: 'Modules' } }, grade: { en: { one: 'Track', other: 'Tracks' } } } },
  countryid: ['k-1'],
  subjectid: 's-1',
  grades: [
    {
      gradeid: 'g1',
      gradename: G1,
      gradedescription: 'ពិពណ៌នា',
      gradeorder: 1,
      gradestatus: true,
      isdeleted: false,
      state: 'never',
      points: 600,
      passing_points: 300,
      levels: [levelRow('m1', M1, 1, [lessonRow('s1', L1, 1), lessonRow('s2', L2, 2, { lessonstatus: false }), lessonRow('s3', L3, 3)]), levelRow('m2', M2, 2, [lessonRow('s4', L4, 1)])],
    },
  ],
});

interface Call {
  method: string;
  path: string;
  body: any;
}
type Answer = { status: number; body: unknown } | null;

/** The invented central: one curriculum, and the lessons' content as the one-read answers it. */
class Central {
  row: any = tree();
  calls: Call[] = [];
  patchAnswer: Answer = null;
  switchAnswer: Answer = null;
  deleteAnswer: Answer = null;
  /** Statuses answered to a plain read of a lesson, a module or a grade (the old address's lookups). */
  fail: Record<string, number> = {};
  treeDelay = 0;
  contentDelay = 0;
  /** Lessons whose content read has no learning, practice, quiz or plan. */
  emptyLessons = new Set<string>();
  /** The translations of a lesson by its id; one made `from` a text is stale as soon as the lesson's text differs from it (as central works it out). */
  translations: Record<string, Array<{ field: string; language: string; text: string; from: string }>> = {};
  contentFor(id: string): any {
    for (const g of this.row.grades) for (const l of g.levels) for (const s of l.lessons) if (s.lessonid === id) return { lessonid: id, levelid: l.levelid, levelname: l.levelname, row: s };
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
    const failing = this.fail[`${method} ${path}`];
    if (failing) return reply(json(failing, { error: true, errormessage: 'x', fields: [] }));
    const treeM = /^\/curriculum\/tree\/(.+)$/.exec(path);
    if (method === 'GET' && treeM) {
      if (this.treeDelay) await new Promise((done) => setTimeout(done, this.treeDelay));
      return treeM[1] === 'c-school' ? reply(json(200, { error: false, data: [this.row] })) : reply(json(400, { error: true, errormessage: 'x', fields: [] }));
    }
    if (method === 'GET' && /^\/curriculum\/publication\//.test(path)) return reply(json(200, { error: false, data: { curriculumid: 'c-school', publicationstatus: 'published', publishedat: null, changedsincepublish: true, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    if (method === 'PUT' && /^\/curriculum\/publish\//.test(path)) return reply(json(200, { error: false, data: { publicationid: 'p-1', push: { status: 'sent' } } }));
    if (method === 'GET' && path === '/curriculum/c-school') return reply(json(200, { error: false, data: this.row }));
    const trans = /^\/translations\/lessons\/([^/]+)$/.exec(path);
    if (method === 'GET' && trans) {
      const row = this.contentFor(trans[1])?.row;
      const list = (this.translations[trans[1]] ?? []).map((t) => ({ translationid: `t-${t.field}`, tablename: 'lessons', rowid: trans[1], field: t.field, subkey: '', language: t.language, text: t.text, sourcehash: 'h', lastupdated: '2026-10-14T12:00:00.000Z', stale: row?.[t.field] !== t.from }));
      return reply(json(200, { error: false, data: { tablename: 'lessons', rowid: trans[1], contentlanguage: 'en', translations: list } }));
    }
    const content = /^\/lesson\/content\/([^/]+)$/.exec(path);
    if (method === 'GET' && content) {
      this.calls.push({ method, path, body: null });
      if (this.contentDelay) await new Promise((done) => setTimeout(done, this.contentDelay));
      const hit = this.contentFor(content[1]);
      if (!hit) return reply(json(404, { error: true, errormessage: 'Not found' }));
      const s = hit.row;
      return reply(
        json(200, {
          error: false,
          data: {
            lessonid: hit.lessonid,
            levelid: hit.levelid,
            levelname: hit.levelname,
            lessonname: s.lessonname,
            lessondescription: s.lessondescription ?? `ពិពណ៌នា ${s.lessonname}`,
            lessonorder: s.lessonorder,
            lessonstatus: s.lessonstatus,
            total_points: s.total_points ?? 100,
            passing_points: s.passing_points ?? 60,
            learning_points: 20,
            practices_points: 30,
            quizzes_points: 50,
            learnings: this.emptyLessons.has(hit.lessonid) ? [] : [{ lessonlearningid: `${hit.lessonid}-ln1`, lessonlearningname: 'វីដេអូណែនាំ', lessonlearningstatus: true }],
            practices: this.emptyLessons.has(hit.lessonid) ? [] : [
              { lessonpracticeid: `${hit.lessonid}-p1`, lessonpracticename: 'អនុវត្តមួយ', lessonpracticestatus: true, questions: [qlink('l1', 'q1', 'សំណួរ-001', 'តើអ្វីជាមួយ?'), qlink('l2', 'q2', 'សំណួរ-002', 'តើអ្វីជាពីរ?'), { ...qlink('l3', 'q3', 'សំណួរ-003', 'តើអ្វីជាបី?'), isdeleted: true }] },
              { lessonpracticeid: `${hit.lessonid}-p2`, lessonpracticename: 'អនុវត្តពីរ', lessonpracticestatus: false, questions: [] },
            ],
            quizzes: this.emptyLessons.has(hit.lessonid) ? [] : [{ lessonquizid: `${hit.lessonid}-z1`, lessonquizname: 'ប្រលងមួយ', lessonquizstatus: true, questions: [qlink('z1', 'q9', 'សំណួរ-009', 'តើអ្វីជាប្រាំបួន?')] }],
            plans: this.emptyLessons.has(hit.lessonid) ? [] : [{ lessonplanid: `${hit.lessonid}-pl1`, lessonplanname: 'ផែនការគ្រូ', lessonplanstatus: true }],
          },
        }),
      );
    }
    const one = /^\/(lesson|level|grade)\/([^/]+)$/.exec(path);
    if (method === 'GET' && one) {
      this.calls.push({ method, path, body: null });
      if (one[1] === 'lesson') {
        const hit = this.contentFor(one[2]);
        return hit ? reply(json(200, { error: false, data: { lessonid: one[2], levelid: hit.levelid } })) : reply(json(404, { error: true, errormessage: 'Not found' }));
      }
      if (one[1] === 'level') return reply(json(200, { error: false, data: { levelid: one[2], gradeid: 'g1' } }));
      return reply(json(200, { error: false, data: { gradeid: one[2], curriculumid: 'c-school' } }));
    }
    const lessonWrite = /^\/lesson\/(?:(activate|deactivate)\/)?([^/]+)$/.exec(path);
    if (lessonWrite && method !== 'GET') {
      this.calls.push({ method, path, body: body() });
      const hit = this.contentFor(lessonWrite[2]);
      if (method === 'PATCH') {
        if (this.patchAnswer) return reply(json(this.patchAnswer.status, this.patchAnswer.body));
        Object.assign(hit.row, body());
        return reply(json(200, { error: false, data: hit.row }));
      }
      if (method === 'PUT') {
        if (this.switchAnswer) return reply(json(this.switchAnswer.status, this.switchAnswer.body));
        hit.row.lessonstatus = lessonWrite[1] === 'activate';
        return reply(json(200, { error: false }));
      }
      if (method === 'DELETE') {
        if (this.deleteAnswer) return reply(json(this.deleteAnswer.status, this.deleteAnswer.body));
        for (const g of this.row.grades) for (const l of g.levels) l.lessons = l.lessons.filter((s: any) => s.lessonid !== lessonWrite[2]);
        return reply(json(200, { error: false }));
      }
    }
    if (method === 'GET' && path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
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
const crumbs = (page: Page) => page.locator('nav[aria-label="Breadcrumb"]');
const rowFor = (page: Page, key: string) => page.locator(`[data-testid="tree-row"][data-key="${key}"]`);
const patches = (c: Central) => c.calls.filter((x) => x.method === 'PATCH');
const writes = (c: Central) => c.calls.filter((x) => x.method !== 'GET');
async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/curriculum/workspace/c-school${query}`);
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

test.describe('the workspace: a lesson', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, [...READ, ...WRITE]);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a lesson is selected from the tree and from the module\'s child list, with its place, breadcrumb and card', async ({ page }) => {
    await open(page);
    await rowFor(page, 'lesson:s3').click();
    await expect(page).toHaveURL(/\?node=lesson:s3$/);
    await expect(rowFor(page, 'lesson:s3')).toHaveAttribute('aria-selected', 'true');
    await expect(rowFor(page, 'lesson:s3')).toBeFocused();
    await expect(page.getByTestId('workspace-title')).toHaveText(L3);
    await expect(page.getByTestId('lesson-where')).toHaveText(`Lesson 3 of 3 in ${M1}`);
    await expect(crumbs(page).locator('li')).toHaveText(['Content', 'Curricula', CUR, G1, M1, L3]);
    await expect(page.getByTestId('lesson-name')).toHaveValue(L3);
    await expect(page.getByTestId('lesson-description')).toHaveValue(`ពិពណ៌នា ${L3}`);
    // a module's child list opens a lesson in place, with focus on the card heading
    await rowFor(page, 'level:m1').click();
    await expect(page.getByTestId('child-name').first()).toHaveText(L1);
    await page.getByTestId('child-open').first().click();
    await expect(page).toHaveURL(/\?node=lesson:s1$/);
    await expect(page.getByTestId('lesson-where')).toHaveText(`Lesson 1 of 3 in ${M1}`);
    await expect(page.getByTestId('lesson-heading')).toBeFocused();
    await shot(page, '3b-lesson-card');
  });

  test('a reload with ?node=lesson: lands on the lesson; a deleted or unknown lesson falls back to the curriculum with no notice', async ({ page }) => {
    await open(page, '?node=lesson:s4');
    await expect(page.getByTestId('workspace-title')).toHaveText(L4);
    await expect(page.getByTestId('lesson-where')).toHaveText(`Lesson 1 of 1 in ${M2}`);
    await page.reload();
    await expect(page.getByTestId('workspace-title')).toHaveText(L4);
    await expect(page.getByTestId('lesson-name')).toHaveValue(L4);
    await open(page, '?node=lesson:nope');
    await expect(page.getByTestId('workspace-title')).toHaveText(CUR);
    await settled(page);
    expect(await notices(page).count()).toBe(0);
  });

  test('the points card shows the total and pass mark to edit and the split read-only, with its note', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await expect(page.getByTestId('lesson-total')).toHaveValue('100');
    await expect(page.getByTestId('lesson-total')).toBeEnabled();
    await expect(page.getByTestId('lesson-pass')).toHaveValue('60');
    await expect(page.getByTestId('lesson-split-learning')).toHaveText('20');
    await expect(page.getByTestId('lesson-split-practice')).toHaveText('30');
    await expect(page.getByTestId('lesson-split-quiz')).toHaveText('50');
    await expect(page.getByTestId('lesson-split').locator('input')).toHaveCount(0);
    await expect(page.getByTestId('lesson-split-note')).toHaveText('Shared out automatically. Changing the total shares it out again.');
    await expect(page.getByTestId('lesson-pass-hint')).toHaveText('');
    await page.getByTestId('lesson-pass').fill('0');
    await expect(page.getByTestId('lesson-pass-hint')).toHaveText('0 (80% of the total)');
  });

  test('saving the title sends only the title, and the card stays locked until the tree and the lesson have both been read again', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await expect(page.getByTestId('lesson-save')).toBeDisabled();
    await page.getByTestId('lesson-name').fill('មេរៀនថ្មី');
    central.treeDelay = 1500;
    await page.getByTestId('lesson-save').click();
    await expect(notices(page)).toHaveCount(1);
    await expect(page.getByTestId('lesson-name')).toBeDisabled();
    await expect(page.getByTestId('lesson-total')).toBeDisabled();
    await expect(page.getByTestId('lesson-save')).toBeDisabled();
    await expect(page.getByTestId('lesson-switch').locator('button')).toBeDisabled();
    // the tree answers first: the lesson's own read is then slow, and the fields wait for it too
    central.treeDelay = 0;
    central.contentDelay = 2500;
    await expect(page.getByTestId('workspace-title')).toHaveText('មេរៀនថ្មី');
    await expect(page.getByTestId('lesson-name')).toBeDisabled();
    await expect(page.getByTestId('lesson-total')).toBeDisabled();
    await expect(page.getByTestId('lesson-switch').locator('button')).toBeDisabled();
    await expect(page.getByTestId('lesson-name')).toBeEnabled();
    central.contentDelay = 0;
    await expect(notices(page).first()).toContainText('Changes saved');
    expect(patches(central).map((c) => ({ path: c.path, body: c.body }))).toEqual([{ path: '/lesson/s1', body: { lessonname: 'មេរៀនថ្មី' } }]);
    await expect(rowFor(page, 'lesson:s1').getByTestId('tree-row-name')).toHaveText('មេរៀនថ្មី');
    await expect(page.getByTestId('lesson-save')).toBeDisabled();
  });

  test('what is typed survives a re-read of the lesson, and Save then sends only that field', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-description').fill('ពិពណ៌នាថ្មី');
    const reads = () => central.calls.filter((c) => c.method === 'GET' && c.path === '/lesson/content/s1').length;
    const before = reads();
    // Publish reads the tree again, which makes the card read the lesson again
    await page.getByTestId('publish-curriculum').click();
    await expect(page.getByTestId('publish-drawer')).toBeVisible();
    await page.getByTestId('confirm-publish').click();
    await expect.poll(reads).toBeGreaterThan(before);
    await expect(page.getByTestId('lesson-name')).toBeEnabled();
    await expect(page.getByTestId('lesson-description')).toHaveValue('ពិពណ៌នាថ្មី');
    await expect(page.getByTestId('lesson-save')).toBeEnabled();
    await page.getByTestId('lesson-save').click();
    await expect(notices(page).filter({ hasText: 'Changes saved' })).toHaveCount(1);
    expect(patches(central).map((c) => c.body)).toEqual([{ lessondescription: 'ពិពណ៌នាថ្មី' }]);
  });

  test('a changed total and pass mark are sent as numbers, and nothing else', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-total').fill('200');
    await page.getByTestId('lesson-pass').fill('150');
    await page.getByTestId('lesson-save').click();
    await page.getByTestId('lesson-save-confirm-ok').click();
    await expect(notices(page).first()).toContainText('Changes saved');
    expect(patches(central).map((c) => c.body)).toEqual([{ total_points: 200, passing_points: 150 }]);
    // a description cleared is sent as an empty text
    await page.getByTestId('lesson-description').fill('');
    await page.getByTestId('lesson-save').click();
    await expect.poll(() => patches(central).length).toBe(2);
    expect(patches(central)[1].body).toEqual({ lessondescription: '' });
  });

  test('a pass mark above the total, a total of 0 and a short title are refused in the form with their reasons, and nothing is sent', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-pass').fill('101');
    await page.getByTestId('lesson-save').click();
    await expect(page.getByTestId('lesson-pass-error')).toHaveText("The pass mark can't be more than the lesson's 100 points.");
    await page.getByTestId('lesson-pass').fill('60');
    await page.getByTestId('lesson-total').fill('0');
    await page.getByTestId('lesson-name').fill('ab');
    await page.getByTestId('lesson-save').click();
    await expect(page.getByTestId('lesson-total-error')).toHaveText('Enter a whole number from 1 to 100,000.');
    await expect(page.getByTestId('lesson-name-error')).toHaveText('A name needs 3 to 50 characters.');
    // lowering the total below the stored pass mark is refused on the pass mark
    await page.getByTestId('lesson-name').fill(L1);
    await page.getByTestId('lesson-total').fill('50');
    await page.getByTestId('lesson-save').click();
    await expect(page.getByTestId('lesson-pass-error')).toHaveText("The pass mark can't be more than the lesson's 50 points.");
    await settled(page);
    expect(writes(central)).toHaveLength(0);
    expect(await notices(page).count()).toBe(0);
  });

  test('a changed total or pass mark asks first, with the warning; Cancel sends nothing; a title alone does not ask', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-total').fill('200');
    await page.getByTestId('lesson-save').click();
    await expect(page.getByTestId('lesson-save-confirm-text')).toHaveText("After you publish, learners' percentages are worked out of the new total. Learners who already finished may show as unfinished.");
    expect(patches(central)).toHaveLength(0);
    await page.getByTestId('lesson-save-confirm-cancel').click();
    await expect(page.getByTestId('lesson-save-confirm')).toHaveCount(0);
    await settled(page);
    expect(patches(central)).toHaveLength(0);
    await page.getByTestId('lesson-save').click();
    await page.getByTestId('lesson-save-confirm-ok').click();
    await expect(notices(page).first()).toContainText('Changes saved');
    expect(patches(central).map((c) => c.body)).toEqual([{ total_points: 200 }]);
    await page.getByTestId('lesson-name').fill(L2);
    await page.getByTestId('lesson-save').click();
    await expect(page.getByTestId('lesson-save-confirm')).toHaveCount(0);
    await expect.poll(() => patches(central).length).toBe(2);
  });

  test('only the pass mark changed: the question leaves out the part about percentages', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-pass').fill('50');
    await page.getByTestId('lesson-save').click();
    await expect(page.getByTestId('lesson-save-confirm-text')).toHaveText('After you publish, learners who already finished may show as unfinished.');
    // the total as well: the whole question
    await page.getByTestId('lesson-total').fill('200');
    await page.getByTestId('lesson-save').click();
    await expect(page.getByTestId('lesson-save-confirm-text')).toHaveText("After you publish, learners' percentages are worked out of the new total. Learners who already finished may show as unfinished.");
    expect(patches(central)).toHaveLength(0);
  });

  test('Discard closes the points question and puts the typed values back', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-total').fill('200');
    await page.getByTestId('lesson-save').click();
    await expect(page.getByTestId('lesson-save-confirm')).toBeVisible();
    await page.getByTestId('lesson-discard').click();
    await expect(page.getByTestId('lesson-save-confirm')).toHaveCount(0);
    await expect(page.getByTestId('lesson-total')).toHaveValue('100');
    await settled(page);
    expect(patches(central)).toHaveLength(0);
  });

  test('a renamed lesson with a Khmer title says to update the Khmer; put back to what was translated, or with only the points changed, it says nothing', async ({ page }) => {
    central.translations['s1'] = [{ field: 'lessonname', language: 'km', text: 'មេរៀនជាខ្មែរ', from: L1 }];
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-name').fill(L2);
    await page.getByTestId('lesson-save').click();
    await expect(notices(page).filter({ hasText: 'Changes saved. Update the Khmer too. Until you do, learners see the new text in English.' })).toHaveCount(1);
    await expect(page.getByTestId('lesson-name')).toBeEnabled();
    await page.getByTestId('lesson-name').fill(L1);
    await page.getByTestId('lesson-save').click();
    await expect.poll(() => patches(central).length).toBe(2);
    await expect(notices(page).filter({ hasText: /Changes saved$/ })).toHaveCount(1);
    await expect(notices(page).filter({ hasText: 'Update the' })).toHaveCount(1);
  });

  test('an empty lesson that is switched on says learners will see it empty; a lesson with content, or one that is off, does not', async ({ page }) => {
    central.emptyLessons.add('s1');
    central.emptyLessons.add('s2');
    await open(page, '?node=lesson:s1');
    await expect(page.getByTestId('lesson-empty-on')).toHaveText('Learners will see an empty lesson after the next publish. Switch it off until it is ready.');
    await shot(page, '5-empty-lesson-on');
    // switched off: nothing to warn about
    await open(page, '?node=lesson:s2');
    await expect(page.getByTestId('lesson-vis-state')).toHaveText('Hidden from learners');
    await expect(page.getByTestId('lesson-empty-on')).toHaveCount(0);
    // with content
    await open(page, '?node=lesson:s3');
    await expect(page.getByTestId('lesson-vis-state')).toHaveText('Visible to learners');
    await expect(page.getByTestId('lesson-empty-on')).toHaveCount(0);
  });

  test('a pass mark central refuses (400) is its reason, shown once, and the form keeps what was typed', async ({ page }) => {
    central.patchAnswer = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'passing_points', message: 'The pass mark is more than learners can reach.' }] } };
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-pass').fill('90');
    await page.getByTestId('lesson-save').click();
    await page.getByTestId('lesson-save-confirm-ok').click();
    await expect(notices(page).filter({ hasText: 'The pass mark is more than learners can reach.' })).toHaveCount(1);
    await settled(page);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(page.getByTestId('lesson-pass')).toHaveValue('90');
    await expect(page.getByTestId('lesson-save')).toBeEnabled();
  });

  test('a taken title (409) is said once, and the typed title is kept', async ({ page }) => {
    central.patchAnswer = { status: 409, body: { error: true, code: 'ALREADY_EXISTS', errormessage: 'That lesson already exists.' } };
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-name').fill(L2);
    await page.getByTestId('lesson-save').click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That lesson already exists.');
    await expect(page.getByTestId('lesson-name')).toHaveValue(L2);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('the switch asks first, switches off, shows the state in the tree, and switches back on', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await expect(page.getByTestId('lesson-vis-state')).toHaveText('Visible to learners');
    await page.getByTestId('lesson-switch').click();
    await expect(page.getByTestId('lesson-confirm-text')).toHaveText(`Switch off ${L1}? After you publish, learners won't see this lesson.`);
    await expect(page.getByTestId('lesson-confirm-ok')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lesson-confirm')).toHaveCount(0);
    expect(writes(central)).toHaveLength(0);
    await page.getByTestId('lesson-switch').click();
    await page.getByTestId('lesson-confirm-ok').click();
    await expect(notices(page).first()).toContainText(`${L1} is switched off. Publish the curriculum for learners to see the change.`);
    expect(writes(central).map((c) => `${c.method} ${c.path}`)).toEqual(['PUT /lesson/deactivate/s1']);
    await expect(page.getByTestId('lesson-vis-state')).toHaveText('Hidden from learners');
    await expect(rowFor(page, 'lesson:s1').locator('[aria-label="Hidden from learners"]')).toHaveCount(1);
    await page.getByTestId('lesson-switch').click();
    await expect(page.getByTestId('lesson-confirm-text')).toHaveText(`Switch on ${L1}? After you publish, learners will see this lesson.`);
    await page.getByTestId('lesson-confirm-ok').click();
    await expect(page.getByTestId('lesson-vis-state')).toHaveText('Visible to learners');
  });

  test('a switch central refuses (400) is its reason, shown once, and the state is unchanged', async ({ page }) => {
    central.switchAnswer = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'lessonid', message: 'The track would be worth 0 points.' }] } };
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-switch').click();
    await page.getByTestId('lesson-confirm-ok').click();
    await expect(notices(page).first()).toContainText('The track would be worth 0 points.');
    await settled(page);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(page.getByTestId('lesson-vis-state')).toHaveText('Visible to learners');
  });

  test('unsaved edits disable the switch and Delete, with the reason', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-name').fill('មេរៀនកែ');
    await expect(page.getByTestId('lesson-switch').locator('button')).toBeDisabled();
    await expect(page.getByTestId('lesson-delete')).toBeDisabled();
    await expect(page.getByTestId('lesson-vis-dirty')).toHaveText('Save or discard your changes first.');
    await page.getByTestId('lesson-discard').click();
    await expect(page.getByTestId('lesson-delete')).toBeEnabled();
    await expect(page.getByTestId('lesson-name')).toHaveValue(L1);
  });

  test('without update and delete permission the card is read-only, with no Save, switch action or Delete', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, READ);
    await open(page, '?node=lesson:s1');
    await expect(page.getByTestId('lesson-name')).toHaveValue(L1);
    await expect(page.getByTestId('lesson-name')).toBeDisabled();
    await expect(page.getByTestId('lesson-total')).toBeDisabled();
    await expect(page.getByTestId('lesson-pass')).toBeDisabled();
    await expect(page.getByTestId('lesson-save')).toHaveCount(0);
    await expect(page.getByTestId('lesson-delete')).toHaveCount(0);
    await expect(page.getByTestId('lesson-switch').locator('button')).toBeDisabled();
    await expect(page.getByTestId('open-translations')).toHaveCount(0);
  });

  test('the translations panel for lessons is on the card', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await expect(page.getByTestId('lesson-card').getByTestId('open-translations')).toBeVisible();
  });

  test('Delete asks in plain words, sends one request, and selects the module with focus on its heading', async ({ page }) => {
    await open(page, '?node=lesson:s2');
    await page.getByTestId('lesson-delete').click();
    await expect(page.getByTestId('delete-confirm')).toHaveAttribute('role', 'alertdialog');
    await expect(page.getByTestId('delete-title')).toHaveText(`Delete "${L2}"?`);
    await expect(page.getByTestId('delete-body')).toHaveText("Its learning, practice, quiz and teacher plan go with it. Learners stop seeing it after the next publish. This can't be undone.");
    await shot(page, '3b-lesson-delete');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('delete-confirm')).toHaveCount(0);
    await expect(page.getByTestId('lesson-delete')).toBeFocused();
    expect(writes(central)).toHaveLength(0);
    await page.getByTestId('lesson-delete').click();
    await page.getByTestId('delete-ok').click();
    await expect.poll(() => writes(central)).toEqual([{ method: 'DELETE', path: '/lesson/s2', body: null }]);
    await expect(page).toHaveURL(/\?node=level:m1$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(M1);
    await expect(page.getByTestId('node-heading')).toBeFocused();
    await expect(rowFor(page, 'lesson:s2')).toHaveCount(0);
    await expect(notices(page).first()).toContainText(`${L2} was deleted.`);
  });

  test('a delete central refuses is its reason, shown once, and the lesson stays', async ({ page }) => {
    central.deleteAnswer = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'lessonid', message: 'The track would be worth 0 points.' }] } };
    await open(page, '?node=lesson:s1');
    await page.getByTestId('lesson-delete').click();
    await page.getByTestId('delete-ok').click();
    await expect(notices(page).first()).toContainText('The track would be worth 0 points.');
    await settled(page);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(page.getByTestId('delete-confirm')).toHaveCount(0);
    await expect(page).toHaveURL(/\?node=lesson:s1$/);
    await expect(rowFor(page, 'lesson:s1')).toHaveCount(1);
  });

  test('the four sections list their rows and counts, with no link to an old screen', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await expect(page.getByTestId('section-title')).toHaveText(['Learning · 1 item', 'Practice · 2 questions', 'Quiz · 1 question', 'Teacher plan · 1 item']);
    await expect(page.getByTestId('section-subline')).toHaveText(['Media learners watch or read', 'Ungraded · unlimited retries', 'Graded · counts toward the pass mark', 'For the facilitator, not shown to learners']);
    const practice = page.getByTestId('section-practice');
    await expect(practice.getByTestId('group-name')).toHaveText(['អនុវត្តមួយ', 'អនុវត្តពីរ']);
    await expect(practice.getByTestId('group-state')).toHaveText(['On', 'Off']);
    await expect(practice.getByTestId('question-text')).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'តើអ្វីជាបី?']);
    await expect(page.getByTestId('section-quiz').getByTestId('question-text')).toHaveText(['តើអ្វីជាប្រាំបួន?']);
    await expect(page.getByTestId('section-edit')).toHaveCount(0);
    await expect(page.getByTestId('section-row-edit')).toHaveCount(0);
    await expect(page.getByText('Edit in the old screen')).toHaveCount(0);
    if (SHOTS) {
      await page.getByTestId('section-quiz').scrollIntoViewIfNeeded();
      await page.getByTestId('section-plan').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/3b-lesson-sections.png` });
    }
  });

  test('the sections follow the selected lesson', async ({ page }) => {
    await open(page, '?node=lesson:s1');
    await expect(page.getByTestId('section-practice').getByTestId('group-name')).toHaveCount(2);
    await rowFor(page, 'lesson:s3').click();
    await expect(page.getByTestId('workspace-title')).toHaveText(L3);
    await expect(page.getByTestId('lesson-name')).toHaveValue(L3);
    await expect(page.getByTestId('section-practice').getByTestId('group-name')).toHaveCount(2);
  });

  test('a lesson whose read says not found shows that in the card, with no second notice', async ({ page }) => {
    central.fail['GET /lesson/content/s1'] = 404;
    await open(page, '?node=lesson:s1');
    await expect(page.getByTestId('lesson-missing')).toBeVisible();
    await expect(page.getByTestId('section-learning')).toHaveCount(0);
    await settled(page);
    expect(await notices(page).count()).toBe(0);
  });

  test('a module\'s quiz row still opens the old module quiz screen', async ({ page }) => {
    await open(page, '?node=level:m1');
    await rowFor(page, 'quiz:m1').click();
    await expect(page).toHaveURL(/\/level\/quiz\/m1$/);
  });
});

test.describe('the retired lesson list, create and edit addresses', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, [...READ, ...WRITE]);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
  const lookups = (c: Central) => c.calls.filter((x) => x.method === 'GET' && /^\/(lesson|level|grade)\/[^/]+$/.test(x.path));

  for (const url of ['/lesson', '/lesson/index', '/lesson/create']) {
    test(`${url} goes to the curriculum list with no notice`, async ({ page }) => {
      await page.goto(url);
      await expect(page).toHaveURL(/\/curriculum\/index$/);
      await settled(page);
      expect(await notices(page).count()).toBe(0);
      expect(lookups(central)).toEqual([]);
    });
  }

  test('/lesson/update/<id> goes to the curriculum\'s workspace with the lesson selected', async ({ page }) => {
    await page.goto('/lesson/update/s3');
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s3$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(L3);
    await expect(rowFor(page, 'lesson:s3')).toHaveAttribute('aria-selected', 'true');
    await settled(page);
    expect(await notices(page).count()).toBe(0);
    expect(lookups(central).map((c) => c.path)).toEqual(['/lesson/s3', '/level/m1', '/grade/g1']);
  });

  for (const section of ['learning', 'teacher-plan']) {
    test(`the retired /lesson/${section}/<id> screen goes to the lesson's page in the workspace`, async ({ page }) => {
      await page.goto(`/lesson/${section}/s3`);
      await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s3$/);
      await expect(page.getByTestId('workspace-title')).toHaveText(L3);
      await expect(rowFor(page, 'lesson:s3')).toHaveAttribute('aria-selected', 'true');
      await settled(page);
      expect(await notices(page).count()).toBe(0);
    });
    test(`an unknown lesson at /lesson/${section}/<id> goes to the list with one notice`, async ({ page }) => {
      await page.goto(`/lesson/${section}/nope`);
      await expect(page).toHaveURL(/\/curriculum\/index$/);
      await expect(notices(page)).toHaveCount(1);
      await expect(notices(page).first()).toContainText('That lesson could not be found.');
    });
  }

  test('an unknown lesson goes to the list with one notice', async ({ page }) => {
    await page.goto('/lesson/update/nope');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That lesson could not be found.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('a refused read says so once; a server error says it could not be opened once', async ({ page }) => {
    central.fail['GET /lesson/s1'] = 403;
    await page.goto('/lesson/update/s1');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText("You don't have access to that lesson.");
    central.fail['GET /lesson/s1'] = 500;
    await page.goto('/lesson/update/s1');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page).last()).toContainText('That lesson could not be opened. Check the connection and try again.');
  });

  test('the practice and quiz addresses of a lesson go to the workspace with that lesson selected', async ({ page }) => {
    for (const address of ['/lesson/practice/s1', '/lesson/quiz/s1']) {
      await page.goto(address);
      await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
    }
  });

  test('a lesson clicked on the Map lands in the workspace', async ({ page }) => {
    const nodes = [
      {
        title: `${CUR} (Curriculum)`,
        key: 'c-school',
        expanded: true,
        data: { curriculumid: 'c-school', type: 'CURRICULUM', status: true },
        children: [
          { title: `${G1} (Grade)`, key: 'g1', expanded: true, data: { gradeid: 'g1', type: 'GRADE', status: true }, children: [{ title: `${M1} (Level)`, key: 'm1', expanded: true, data: { levelid: 'm1', type: 'LEVEL', status: true }, children: [{ title: `${L1} (Lesson)`, key: 's1', isLeaf: true, data: { lessonid: 's1', type: 'LESSON', status: true }, children: [] }] }] },
        ],
      },
    ];
    await page.addInitScript((n) => sessionStorage.setItem('JqGJMqfgE9HEU6hC', JSON.stringify(n)), nodes);
    await page.goto('/map/index');
    await page.getByText(`${L1} (Lesson)`).click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
    await expect(page.getByTestId('workspace-title')).toHaveText(L1);
  });
});
