import { mkdirSync } from 'node:fs';
import { Locator, Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, slice 3d: the lesson page's Practice and Quiz sections are edited in place (rows with a drag handle, a
 * switch, edit and remove; "Add from bank" and its question picker; reorder by mouse and keyboard), and the old practice and quiz
 * screens are retired. Every answer is a mocked route and the session is a token written into session storage: no API, no
 * sign-in, no database. Names and questions are invented, in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const READ = ['view_curriculum', 'view_lesson', 'view_level', 'view_grade', 'view_level_quiz', 'view_lessonpractice', 'view_lessonquiz'];
const EDIT = [
  'update_curriculum', 'update_lesson', 'delete_lesson', 'publish_curriculum', 'update_level', 'update_grade',
  'create_lessonpractice', 'update_lessonpractice', 'delete_lessonpractice', 'create_lessonquiz', 'update_lessonquiz', 'delete_lessonquiz',
  'edit_practice_question', 'edit_quiz_question', 'view_question', 'update_question',
];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.SHOTS_DIR ?? '';

const CUR = 'ការថែទាំអតិថិជន';
const L1 = 'មេរៀនទីមួយ';
const P1 = 'អនុវត្តមួយ';
const P2 = 'អនុវត្តពីរ';

interface Bank { organisationid: string; questionid: string; questionidentifier: string; questiontext: string; templatetypeid: number; questiontags: string[]; questionstatus: boolean; isdeleted: boolean }
const bank = (n: string, text: string, extra: Partial<Bank> = {}): Bank => ({ organisationid: 'o-1', questionid: `q${n}`, questionidentifier: `សំណួរ-${n}`, questiontext: text, templatetypeid: 1, questiontags: [], questionstatus: true, isdeleted: false, ...extra });
const BANK: Bank[] = [
  bank('1', 'តើអ្វីជាមួយ?'),
  bank('2', 'តើអ្វីជាពីរ?'),
  bank('3', 'បំពេញចន្លោះទទេ ៣', { templatetypeid: 8, questiontags: ['ក្រុមក'] }),
  bank('4', 'សំណួរប្រភេទដប់', { templatetypeid: 10 }),
  bank('5', 'សំណួរបិទក្នុងធនាគារ', { questionstatus: false }),
  bank('6', 'សំណួរត្រូវបានលុប', { isdeleted: true }),
  bank('7', 'សំណួរប្រាំពីរ', { questiontags: ['ក្រុមក', 'ក្រុមខ'] }),
  bank('8', 'សំណួរប្រាំបី'),
];

interface Link { id: string; questionid: string; status: boolean; order: number }
interface Group { id: string; name: string; status: boolean; order: number; points: number; links: Link[] }
interface Call { method: string; path: string; body: any }
type Answer = { status: number; body: unknown } | null;

const tree = () => ({
  curriculumid: 'c-school', curriculumname: CUR, curriculumdescription: 'ជំនាញមូលដ្ឋាន', curriculumstatus: true, isdeleted: false, organisationid: 'o-1', state: 'changed', publicationstatus: 'published', publishedat: '2026-10-14T12:00:00.000Z',
  labels: { hideSingleItemTiers: false, labelsresolved: { lesson: { en: { one: 'Lesson', other: 'Lessons' } }, level: { en: { one: 'Module', other: 'Modules' } }, grade: { en: { one: 'Track', other: 'Tracks' } } } },
  countryid: ['k-1'], subjectid: 's-1',
  grades: [{ gradeid: 'g1', gradename: 'ថ្នាក់ទីមួយ', gradedescription: 'ពិពណ៌នា', gradeorder: 1, gradestatus: true, isdeleted: false, state: 'never', points: 100, passing_points: 50,
    levels: [{ levelid: 'm1', levelname: 'ម៉ូឌុលមួយ', leveldescription: 'ពិពណ៌នា', levelorder: 1, levelstatus: true, isdeleted: false, state: 'never', points: 100, quiz_points: 0, passing_points: 50, lessons: [{ lessonid: 's1', lessonname: L1, lessonorder: 1, lessonstatus: true, isdeleted: false, state: 'never' }], levelquiz: { questioncount: 0, activequestioncount: 0 } }] }],
});

/** The invented central: one lesson with a practice (and no quiz), a question bank, and the writes of both sections. */
class Central {
  row: any = tree();
  calls: Call[] = [];
  practices: Group[] = [{ id: 'p1', name: P1, status: true, order: 1, points: 50, links: [{ id: 'l1', questionid: 'q1', status: true, order: 1 }, { id: 'l2', questionid: 'q2', status: true, order: 2 }, { id: 'l3', questionid: 'q7', status: false, order: 3 }] }];
  quizzes: Group[] = [];
  bank: Bank[] = [...BANK];
  tags: string[] = ['ក្រុមក', 'ក្រុមខ'];
  answers: Record<string, Answer> = {};
  counts: Record<string, number> = {};
  next = 1;
  tagsFail = false;
  /** Added to the total central answers: its count can say there are more pages than the exact matches fill. */
  padTotal = 0;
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
    const key = `${method} ${path}`;
    if (method !== 'GET' && path !== '/question' && path !== '/questiontag') {
      this.counts[key] = (this.counts[key] ?? 0) + 1;
      const said = this.answers[`${key}#${this.counts[key]}`] ?? this.answers[key];
      if (said) {
        this.calls.push({ method, path, body: body() });
        return reply(json(said.status, said.body));
      }
    }
    if (method === 'GET' && /^\/curriculum\/tree\//.test(path)) return reply(json(200, { error: false, data: [this.row] }));
    if (method === 'GET' && /^\/curriculum\/publication\//.test(path)) return reply(json(200, { error: false, data: { curriculumid: 'c-school', publicationstatus: 'published', publishedat: null, changedsincepublish: true, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    if (method === 'GET' && path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
    const links = /^\/lesson\/(practice|quiz)\/question\/([^/]+)$/.exec(path);
    if (method === 'GET' && links) {
      this.calls.push({ method, path, body: null });
      const groups = links[1] === 'practice' ? this.practices : this.quizzes;
      const g = groups.find((x) => x.id === links[2]);
      if (links[2] === 'p-empty') return reply(json(200, { error: false, data: [] }));
      if (!g) return reply(json(404, { error: true, errormessage: 'Not found' }));
      return reply(json(200, { error: false, data: g.links.map((l) => ({ lessonid: 's1', lessonname: L1, questionid: l.questionid })) }));
    }
    const one = /^\/(lesson|level|grade)\/([^/]+)$/.exec(path);
    if (method === 'GET' && one) {
      this.calls.push({ method, path, body: null });
      if (one[2] === 'nope') return reply(json(404, { error: true, errormessage: 'Not found' }));
      if (one[1] === 'lesson') return reply(json(200, { error: false, data: { lessonid: one[2], levelid: 'm1' } }));
      if (one[1] === 'level') return reply(json(200, { error: false, data: { levelid: one[2], gradeid: 'g1' } }));
      return reply(json(200, { error: false, data: { gradeid: one[2], curriculumid: 'c-school' } }));
    }
    const content = /^\/lesson\/content\/([^/]+)$/.exec(path);
    if (method === 'GET' && content) {
      this.calls.push({ method, path, body: null });
      if (content[1] !== 's1') return reply(json(404, { error: true, errormessage: 'Not found' }));
      const sorted = (g: Group[]) => [...g].sort((a, b) => a.order - b.order);
      const questionsOf = (g: Group) =>
        [...g.links].sort((a, b) => a.order - b.order).map((l) => {
          const q = this.bank.find((b) => b.questionid === l.questionid);
          return { id: l.id, questionid: l.questionid, status: l.status, order: l.order, questionidentifier: q?.questionidentifier ?? null, questiontext: q?.questiontext ?? null, templatetypeid: q?.templatetypeid ?? null, questionstatus: q?.questionstatus ?? null, isdeleted: q?.isdeleted ?? null };
        });
      return reply(json(200, { error: false, data: {
        lessonid: 's1', levelid: 'm1', levelname: 'ម៉ូឌុលមួយ', lessonname: L1, lessondescription: 'ពិពណ៌នា', lessonorder: 1, lessonstatus: true, total_points: 100, passing_points: 50, learning_points: 0, practices_points: 50, quizzes_points: 50,
        learnings: [],
        practices: sorted(this.practices).map((g) => ({ lessonpracticeid: g.id, lessonpracticename: g.name, lessonpracticedescription: g.name, lessonpracticestatus: g.status, lessonpracticeorder: g.order, points: g.points, questions: questionsOf(g) })),
        quizzes: sorted(this.quizzes).map((g) => ({ lessonquizid: g.id, lessonquizname: g.name, lessonquizdescription: g.name, lessonquizstatus: g.status, lessonquizorder: g.order, points: g.points, questions: questionsOf(g) })),
        plans: [],
      } }));
    }
    if (method === 'POST' && path === '/questiontag') {
      this.calls.push({ method, path, body: body() });
      if (this.tagsFail) return reply(json(403, { error: true, errormessage: 'No' }));
      return reply(json(200, { error: false, data: { total: this.tags.length, data: this.tags.map((t) => ({ questiontagname: t })) } }));
    }
    if (method === 'POST' && path === '/question') {
      const b = body();
      this.calls.push({ method, path, body: b });
      let rows = this.bank.filter((q) => !q.isdeleted);
      for (const f of b.filter ?? []) {
        if (f.key === 'organisationid') rows = rows.filter((q) => q.organisationid === f.value);
        if (f.key === 'questionstatus') rows = rows.filter((q) => q.questionstatus === (f.value === 'true'));
        if (f.key === 'questionidentifier') rows = rows.filter((q) => q.questionidentifier.includes(f.value));
        // central matches a type as text, so a type of 1 also finds 10, 11 and the rest
        if (f.key === 'templatetypeid') rows = rows.filter((q) => String(q.templatetypeid).includes(f.value));
        if (f.key === 'questiontags') rows = rows.filter((q) => JSON.stringify(q.questiontags).includes(f.value));
      }
      const size = b.pagesize ?? 20;
      const at = ((b.pageindex ?? 1) - 1) * size;
      return reply(json(200, { error: false, data: { total: rows.length + this.padTotal, data: rows.slice(at, at + size) } }));
    }
    const row = /^\/lesson\/(practice|quiz)\/(?:(activate|deactivate)\/)?([^/]+)$/.exec(path);
    if (row && method !== 'GET') {
      const groups = row[1] === 'practice' ? this.practices : this.quizzes;
      const b = body();
      this.calls.push({ method, path, body: b });
      if (method === 'POST') {
        const prefix = row[1] === 'practice' ? 'lessonpractice' : 'lessonquiz';
        const made: Group = { id: `${row[1][0]}-new${this.next++}`, name: b[`${prefix}name`], status: true, order: b[`${prefix}order`], points: 50, links: [] };
        groups.push(made);
        return reply(json(200, { error: false, data: { [`${prefix}id`]: made.id, [`${prefix}name`]: made.name, points: made.points } }));
      }
      if (method === 'PUT') {
        groups.find((g) => g.id === row[3])!.status = row[2] === 'activate';
        return reply(json(200, { error: false }));
      }
    }
    const link = /^\/lesson\/(practice|quiz)\/question\/(?:(activate|deactivate|reorder)\/)?([^/]+)(?:\/([^/]+)\/([^/]+))?$/.exec(path);
    if (link && method !== 'GET') {
      const groups = link[1] === 'practice' ? this.practices : this.quizzes;
      const b = body();
      this.calls.push({ method, path, body: b });
      if (method === 'POST') {
        groups.find((g) => g.id === link[3])!.links.push({ id: `k${this.next++}`, questionid: link[4], status: true, order: Number(link[5]) });
        return reply(json(200, { error: false, data: true }));
      }
      if (method === 'PUT' && link[2] === 'reorder') {
        const g = groups.find((x) => x.id === link[3])!;
        const ids: string[] = b[link[1] === 'practice' ? 'lessonpracticequestionids' : 'lessonquizquestionids'];
        ids.forEach((id, i) => (g.links.find((l) => l.id === id)!.order = i + 1));
        return reply(json(200, { error: false }));
      }
      if (method === 'PUT') {
        for (const g of groups) {
          const l = g.links.find((x) => x.id === link[3]);
          if (l) l.status = link[2] === 'activate';
        }
        return reply(json(200, { error: false }));
      }
      if (method === 'DELETE') {
        for (const g of groups) g.links = g.links.filter((x) => x.id !== link[3]);
        return reply(json(200, { error: false }));
      }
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
const writes = (c: Central) => c.calls.filter((x) => x.method !== 'GET' && !(x.method === 'POST' && (x.path === '/question' || x.path === '/questiontag')));
const rereads = (c: Central) => c.calls.filter((x) => x.method === 'GET' && x.path === '/lesson/content/s1').length;
const practice = (page: Page) => page.getByTestId('section-practice');
const quiz = (page: Page) => page.getByTestId('section-quiz');
const texts = (section: Locator) => section.getByTestId('question-text');
const shot = async (page: Page, name: string) => {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};
async function open(page: Page): Promise<void> {
  await page.goto('/curriculum/workspace/c-school?node=lesson:s1');
  await expect(page.getByTestId('lesson-name')).toBeVisible();
  await expect(practice(page)).toBeVisible();
  await expect(quiz(page)).toBeVisible();
  await expect(practice(page).getByTestId('question-row').first()).toBeVisible();
}
const row = (page: Page, text: string) => page.getByTestId('qpicker-row').filter({ hasText: text });
async function pick(page: Page, ...texts: string[]): Promise<void> {
  for (const t of texts) await row(page, t).getByTestId('qpicker-check').check();
}
/** Drags one row's handle onto another, in small steps as a hand does. */
async function drag(page: Page, from: Locator, to: Locator, below = true): Promise<void> {
  await to.scrollIntoViewIfNeeded();
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  const x = a.x + a.width / 2;
  const y = a.y + a.height / 2;
  await expect.poll(() => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-testid="question-handle"]') !== null, [x, y])).toBe(true);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + (below ? 40 : -40), { steps: 8 });
  await page.mouse.move(x + 10, b.y + (below ? b.height * 0.8 : b.height * 0.2), { steps: 12 });
  await page.waitForTimeout(250);
  await page.mouse.up();
}

test.describe('the workspace: Practice and Quiz', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, [...READ, ...EDIT]);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('the practice lists its name, points and switch, and its questions with handle, tile, words, "type · identifier", switch, edit and remove', async ({ page }) => {
    await open(page);
    await expect(practice(page).getByTestId('group-name')).toHaveText([P1]);
    await expect(practice(page).getByTestId('group-points')).toHaveText('50 points');
    await expect(practice(page).getByTestId('group-switch')).toHaveAttribute('aria-checked', 'true');
    await expect(practice(page).getByTestId('group-switch')).toHaveAttribute('aria-label', `Practice: ${P1}`);
    await expect(texts(practice(page))).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ']);
    await expect(practice(page).getByTestId('question-meta').first()).toHaveText('MCQ (Single response) Text and Audio · សំណួរ-1');
    await expect(practice(page).getByTestId('question-tile').first()).toHaveText('MCQ');
    await expect(practice(page).getByTestId('question-switch').nth(2)).toHaveAttribute('aria-checked', 'false');
    await expect(practice(page).getByTestId('question-handle').first()).toHaveAttribute('aria-label', 'Drag to reorder តើអ្វីជាមួយ?');
    await expect(practice(page).getByTestId('question-remove').first()).toHaveAttribute('aria-label', 'Remove តើអ្វីជាមួយ? from the practice');
    await expect(practice(page).getByTestId('question-edit').first()).toHaveAttribute('href', '/question/update/q1;lesson=s1');
    await expect(practice(page).getByTestId('question-text').first()).toHaveAttribute('title', 'តើអ្វីជាមួយ?');
    // the lesson has no quiz: nothing is made until a question is added
    await expect(quiz(page).getByTestId('section-empty')).toHaveText('Nothing here yet.');
    await expect(quiz(page).getByTestId('question-add')).toHaveText('Add from bank');
    await expect(page.getByText('+ New question')).toHaveCount(0);
    expect(writes(central)).toEqual([]);
    await practice(page).scrollIntoViewIfNeeded();
    await expect(practice(page).locator('.sec-tile svg')).toHaveCount(1);
    await expect(quiz(page).locator('.sec-tile svg')).toHaveCount(1);
    await shot(page, '3d-sections');
    await shot(page, '4-lesson-practice-quiz');
  });

  test('the picker: title, subtitle, offers only questions that are on and not deleted, shows those added as "Already added"', async ({ page }) => {
    await open(page);
    await practice(page).getByTestId('question-add').click();
    const picker = page.getByTestId('question-picker');
    await expect(picker).toHaveAttribute('role', 'dialog');
    await expect(page.getByTestId('qpicker-title')).toHaveText('Add questions to Practice');
    await expect(page.getByTestId('qpicker-sub')).toHaveText(`${L1} · ungraded`);
    await expect(page.getByTestId('qpicker-text')).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'បំពេញចន្លោះទទេ ៣', 'សំណួរប្រភេទដប់', 'សំណួរប្រាំពីរ', 'សំណួរប្រាំបី']);
    await expect(row(page, 'តើអ្វីជាមួយ?').getByTestId('qpicker-held')).toHaveText('Already added');
    await expect(row(page, 'តើអ្វីជាមួយ?').getByTestId('qpicker-check')).toBeDisabled();
    // the third link of the practice is the seventh question: also added
    await expect(row(page, 'សំណួរប្រាំពីរ').getByTestId('qpicker-held')).toHaveText('Already added');
    await expect(row(page, 'សំណួរប្រាំបី').getByTestId('qpicker-held')).toHaveCount(0);
    await expect(page.getByTestId('qpicker-meta').nth(2)).toHaveText('Fill in the blanks · សំណួរ-3');
    await expect(page.getByTestId('qpicker-add')).toHaveText('Add questions');
    await expect(page.getByTestId('qpicker-add')).toHaveAttribute('aria-disabled', 'true');
    await shot(page, '3d-picker');
    await pick(page, 'បំពេញចន្លោះទទេ ៣');
    await expect(page.getByTestId('qpicker-count')).toHaveText('1 selected');
    await expect(page.getByTestId('qpicker-add')).toHaveText('Add 1 question');
  });

  test('a switch that is on, or can be turned on, has no description; the quiz group switch is named with its kind', async ({ page }) => {
    central.quizzes.push({ id: 'z1', name: L1, status: true, order: 1, points: 50, links: [] });
    await open(page);
    await expect(practice(page).getByTestId('question-switch').first()).not.toHaveAttribute('aria-describedby', /.+/);
    await expect(practice(page).getByTestId('group-switch')).toHaveAttribute('aria-label', `Practice: ${P1}`);
    await expect(quiz(page).getByTestId('group-switch')).toHaveAttribute('aria-label', `Quiz: ${L1}`);
  });

  test('with a type on, the pages are honest: "Page n" with no total, Next while central\'s page was full, and an empty page says so', async ({ page }) => {
    for (let n = 1; n <= 12; n += 1) central.bank.unshift(bank(`a${n}`, `សំណួរប្រភេទដប់ ${n}`, { templatetypeid: 10 }));
    await open(page);
    await practice(page).getByTestId('question-add').click();
    await expect(page.getByTestId('qpicker-page')).toHaveText('Page 1 of 2');
    await page.getByTestId('qpicker-type').selectOption('1');
    // central's first page is all type 10 (it matches text): none is exact
    await expect(page.getByTestId('qpicker-empty')).toHaveText('No MCQ (Single response) Text and Audio question on this page.');
    await expect(page.getByTestId('qpicker-page')).toHaveText('Page 1');
    await expect(page.getByTestId('qpicker-next')).not.toHaveAttribute('aria-disabled', 'true');
    await page.getByTestId('qpicker-next').click();
    await expect(page.getByTestId('qpicker-page')).toHaveText('Page 2');
    await expect(page.getByTestId('qpicker-text')).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', 'សំណួរប្រាំបី']);
    // central's second page was not full: that is the last
    await expect(page.getByTestId('qpicker-next')).toHaveAttribute('aria-disabled', 'true');
    await page.getByTestId('qpicker-next').click({ force: true });
    await expect(page.getByTestId('qpicker-page')).toHaveText('Page 2');
    // back to every type: the total is claimed again
    await page.getByTestId('qpicker-type').selectOption('');
    await expect(page.getByTestId('qpicker-page')).toHaveText('Page 1 of 2');
    // nothing at all (no raw rows) keeps the plain words
    await page.getByTestId('qpicker-search').fill('គ្មាន');
    await expect(page.getByTestId('qpicker-empty')).toHaveText('No question in the bank matches.');
  });

  test('with a type on, Next follows central\'s page being full, not its total: a short page ends the list even when the total says more', async ({ page }) => {
    central.padTotal = 100;
    for (let n = 1; n <= 12; n += 1) central.bank.unshift(bank(`a${n}`, `សំណួរប្រភេទដប់ ${n}`, { templatetypeid: 10 }));
    await open(page);
    await practice(page).getByTestId('question-add').click();
    await page.getByTestId('qpicker-type').selectOption('1');
    await expect(page.getByTestId('qpicker-page')).toHaveText('Page 1');
    // central's first page is full: more may follow
    await expect(page.getByTestId('qpicker-next')).not.toHaveAttribute('aria-disabled', 'true');
    await page.getByTestId('qpicker-next').click();
    await expect(page.getByTestId('qpicker-page')).toHaveText('Page 2');
    await expect(page.getByTestId('qpicker-text')).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', 'សំណួរប្រាំបី']);
    // central's second page is short: it is the last, whatever the total says
    await expect(page.getByTestId('qpicker-next')).toHaveAttribute('aria-disabled', 'true');
    await page.getByTestId('qpicker-next').click({ force: true });
    await expect(page.getByTestId('qpicker-page')).toHaveText('Page 2');
  });

  test('the picker lists only the questions of the curriculum\'s organisation (a platform user would otherwise see every one)', async ({ page }) => {
    central.bank.push(bank('o2', 'សំណួររបស់អង្គការផ្សេង', { organisationid: 'o-2' }));
    await open(page);
    await practice(page).getByTestId('question-add').click();
    await expect(page.getByTestId('qpicker-list')).toBeVisible();
    await expect(page.getByTestId('qpicker-text').filter({ hasText: 'សំណួររបស់អង្គការផ្សេង' })).toHaveCount(0);
    expect(central.calls.filter((c) => c.path === '/question').every((c) => c.body.filter.some((f: any) => f.key === 'organisationid' && f.value === 'o-1'))).toBe(true);
  });

  test('"Already added" has no opacity: its words keep a contrast of at least 4.5 to 1 on their own background', async ({ page }) => {
    await open(page);
    await practice(page).getByTestId('question-add').click();
    const held = page.getByTestId('qpicker-held').first();
    await expect(held).toBeVisible();
    const measured = await held.evaluate((el) => {
      const channels = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const lum = ([r, g, b]: number[]) => [r, g, b].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
      let opacity = 1;
      let bg = [255, 255, 255];
      let found = false;
      for (let n: Element | null = el; n; n = n.parentElement) {
        const st = getComputedStyle(n);
        opacity *= parseFloat(st.opacity);
        const b = st.backgroundColor;
        if (!found && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') {
          bg = channels(b);
          found = true;
        }
      }
      const a = lum(channels(getComputedStyle(el).color));
      const c = lum(bg);
      return { opacity, ratio: (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05) };
    });
    expect(measured.opacity).toBe(1);
    expect(measured.ratio).toBeGreaterThanOrEqual(4.5);
  });

  test('add two questions to the practice: two POSTs in the order picked, exact paths, one re-read, one notice, focus back on Add from bank', async ({ page }) => {
    await open(page);
    await practice(page).getByTestId('question-add').click();
    await pick(page, 'សំណួរប្រាំបី', 'បំពេញចន្លោះទទេ ៣');
    await expect(page.getByTestId('qpicker-add')).toHaveText('Add 2 questions');
    const before = rereads(central);
    await page.getByTestId('qpicker-add').click();
    await expect(notices(page).filter({ hasText: 'Added 2 questions.' })).toHaveCount(1);
    expect(writes(central)).toEqual([
      { method: 'POST', path: '/lesson/practice/question/p1/q8/4', body: {} },
      { method: 'POST', path: '/lesson/practice/question/p1/q3/5', body: {} },
    ]);
    await expect(page.getByTestId('question-picker')).toHaveCount(0);
    await expect(texts(practice(page))).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', 'សំណួរប្រាំបី', 'បំពេញចន្លោះទទេ ៣']);
    expect(rereads(central)).toBeGreaterThan(before);
    await expect(practice(page).getByTestId('question-add')).toBeFocused();
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('add to a lesson with no quiz: the quiz is made first (named after the lesson, order 1, 0 points), then the questions in order', async ({ page }) => {
    await open(page);
    await quiz(page).getByTestId('question-add').click();
    await expect(page.getByTestId('qpicker-title')).toHaveText('Add questions to Quiz');
    await expect(page.getByTestId('qpicker-sub')).toHaveText(`${L1} · graded`);
    await pick(page, 'សំណួរប្រាំបី', 'តើអ្វីជាមួយ?');
    await page.getByTestId('qpicker-add').click();
    await expect(notices(page).filter({ hasText: 'Added 2 questions.' })).toHaveCount(1);
    expect(writes(central)).toEqual([
      { method: 'POST', path: '/lesson/quiz/s1', body: { lessonquizorder: 1, lessonquizname: L1, lessonquizdescription: L1, points: 0 } },
      { method: 'POST', path: '/lesson/quiz/question/q-new1/q8/1', body: {} },
      { method: 'POST', path: '/lesson/quiz/question/q-new1/q1/2', body: {} },
    ]);
    await expect(quiz(page).getByTestId('group-name')).toHaveText([L1]);
    await expect(texts(quiz(page))).toHaveText(['សំណួរប្រាំបី', 'តើអ្វីជាមួយ?']);
    await expect(quiz(page).getByTestId('question-add')).toBeFocused();
  });

  test('a quiz that cannot be made says why once and adds nothing; the picker stays open', async ({ page }) => {
    central.answers['POST /lesson/quiz/s1'] = { status: 409, body: { error: true, errormessage: 'That quiz already exists.' } };
    await open(page);
    await quiz(page).getByTestId('question-add').click();
    await pick(page, 'សំណួរប្រាំបី');
    await page.getByTestId('qpicker-add').click();
    await expect(notices(page).first()).toContainText(`${L1}: That quiz already exists.`);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    expect(writes(central)).toHaveLength(1);
    await expect(page.getByTestId('question-picker')).toBeVisible();
  });

  test('a refusal part-way stops the rest, keeps what was added, and is shown once beside one success notice', async ({ page }) => {
    central.answers['POST /lesson/practice/question/p1/q3/5'] = { status: 409, body: { error: true, errormessage: 'That question is already there.' } };
    await open(page);
    await practice(page).getByTestId('question-add').click();
    await pick(page, 'សំណួរប្រាំបី', 'បំពេញចន្លោះទទេ ៣', 'សំណួរប្រភេទដប់');
    await page.getByTestId('qpicker-add').click();
    await expect(notices(page)).toHaveCount(2);
    await expect(notices(page).filter({ hasText: 'សំណួរ-3: That question is already there.' })).toHaveCount(1);
    await expect(notices(page).filter({ hasText: 'Added 1 question.' })).toHaveCount(1);
    expect(writes(central).map((c) => c.path)).toEqual(['/lesson/practice/question/p1/q8/4', '/lesson/practice/question/p1/q3/5']);
    await expect(texts(practice(page))).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', 'សំណួរប្រាំបី']);
    await settled(page);
    expect(await notices(page).count()).toBe(2);
  });

  test('a refusal with nothing added keeps the picker open and says why once', async ({ page }) => {
    central.answers['POST /lesson/practice/question/p1/q8/4'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'questionid', message: 'That question is switched off.' }] } };
    await open(page);
    await practice(page).getByTestId('question-add').click();
    await pick(page, 'សំណួរប្រាំបី');
    await page.getByTestId('qpicker-add').click();
    await expect(notices(page).first()).toContainText('សំណួរ-8: That question is switched off.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(page.getByTestId('question-picker')).toBeVisible();
    await expect(page.getByTestId('qpicker-add')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('question-picker')).toHaveCount(0);
    await expect(practice(page).getByTestId('question-add')).toBeFocused();
  });

  test('search by identifier is debounced and asks for questions that are on; a type shows exactly that type; Add questions with none picked does nothing', async ({ page }) => {
    await open(page);
    await practice(page).getByTestId('question-add').click();
    await expect(page.getByTestId('qpicker-list')).toBeVisible();
    await page.getByTestId('qpicker-add').click({ force: true });
    expect(writes(central)).toEqual([]);
    const asked = () => central.calls.filter((c) => c.path === '/question').map((c) => c.body);
    expect(asked()[0]).toEqual({ pageindex: 1, pagesize: 10, filter: [{ key: 'questionstatus', value: 'true' }, { key: 'organisationid', value: 'o-1' }] });
    await page.getByTestId('qpicker-search').fill('សំណួរ-8');
    await expect(page.getByTestId('qpicker-text')).toHaveText(['សំណួរប្រាំបី']);
    expect(asked().at(-1)).toEqual({ pageindex: 1, pagesize: 10, filter: [{ key: 'questionstatus', value: 'true' }, { key: 'organisationid', value: 'o-1' }, { key: 'questionidentifier', value: 'សំណួរ-8' }] });
    await page.getByTestId('qpicker-search').fill('');
    await expect(page.getByTestId('qpicker-text')).toHaveCount(6);
    // type 1: central also finds type 10 (it matches text), the page shows only type 1
    await page.getByTestId('qpicker-type').selectOption('1');
    await expect(page.getByTestId('qpicker-text')).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', 'សំណួរប្រាំបី']);
    expect(asked().at(-1)!.filter).toContainEqual({ key: 'templatetypeid', value: '1' });
    await page.getByTestId('qpicker-type').selectOption('');
    await page.getByTestId('qpicker-search').fill('គ្មាន');
    await expect(page.getByTestId('qpicker-empty')).toHaveText('No question in the bank matches.');
  });

  test('there is no Tag filter while central cannot match a tag, and the tags are not even read', async ({ page }) => {
    await open(page);
    await practice(page).getByTestId('question-add').click();
    await expect(page.getByTestId('qpicker-list')).toBeVisible();
    await expect(page.getByTestId('qpicker-tag')).toHaveCount(0);
    await expect(page.getByTestId('qpicker-type')).toHaveCount(1);
    expect(central.calls.filter((c) => c.path === '/questiontag')).toEqual([]);
    await settled(page);
    expect(await notices(page).count()).toBe(0);
  });

  test('the picker pages through the bank and keeps a selection across pages', async ({ page }) => {
    for (let n = 9; n <= 20; n += 1) central.bank.push(bank(String(n), `សំណួរបន្ថែម ${n}`));
    await open(page);
    await practice(page).getByTestId('question-add').click();
    await expect(page.getByTestId('qpicker-page')).toHaveText('Page 1 of 2');
    await pick(page, 'សំណួរប្រាំបី');
    await page.getByTestId('qpicker-next').click();
    await expect(page.getByTestId('qpicker-page')).toHaveText('Page 2 of 2');
    await pick(page, 'សំណួរបន្ថែម 20');
    await page.getByTestId('qpicker-add').click();
    await expect(notices(page).filter({ hasText: 'Added 2 questions.' })).toHaveCount(1);
    expect(writes(central).map((c) => c.path)).toEqual(['/lesson/practice/question/p1/q8/4', '/lesson/practice/question/p1/q20/5']);
  });

  test('Escape closes the picker and focus goes back to the button that opened it', async ({ page }) => {
    await open(page);
    await quiz(page).getByTestId('question-add').click();
    await expect(page.getByTestId('question-picker')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('question-picker')).toHaveCount(0);
    await expect(quiz(page).getByTestId('question-add')).toBeFocused();
    expect(writes(central)).toEqual([]);
  });

  test('switch a link off and on: one PUT each, the switch follows the re-read, one notice each', async ({ page }) => {
    await open(page);
    const sw = practice(page).getByTestId('question-switch').first();
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(notices(page).filter({ hasText: 'តើអ្វីជាមួយ? is switched off.' })).toHaveCount(1);
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(writes(central).map((c) => `${c.method} ${c.path}`)).toEqual(['PUT /lesson/practice/question/deactivate/l1', 'PUT /lesson/practice/question/activate/l1']);
    await expect(sw).toBeFocused();
  });

  test('a question deleted in the bank says so and its switch cannot be turned on; one that is on can still be switched off', async ({ page }) => {
    central.practices[0].links.push({ id: 'l4', questionid: 'q6', status: false, order: 4 }, { id: 'l5', questionid: 'q6', status: true, order: 5 });
    await open(page);
    const gone = practice(page).getByTestId('question-row').nth(3);
    await expect(gone.getByTestId('question-note')).toHaveText('Removed from the bank');
    await expect(gone.getByTestId('question-switch')).toHaveAttribute('aria-disabled', 'true');
    await expect(gone.getByTestId('question-switch')).toHaveAttribute('title', "This question was removed from the bank, so it can't be switched on.");
    const why = await gone.getByTestId('question-switch').getAttribute('aria-describedby');
    expect(why).toBeTruthy();
    await expect(page.locator(`#${why}`)).toHaveText("This question was removed from the bank, so it can't be switched on.");
    await expect(gone.getByTestId('question-edit')).toHaveCount(0);
    await gone.getByTestId('question-switch').click({ force: true });
    await settled(page);
    expect(writes(central)).toEqual([]);
    expect(await notices(page).count()).toBe(0);
    const still = practice(page).getByTestId('question-row').nth(4);
    await expect(still.getByTestId('question-switch')).not.toHaveAttribute('aria-disabled', 'true');
    await still.getByTestId('question-switch').click();
    await expect.poll(() => writes(central).map((c) => c.path)).toEqual(['/lesson/practice/question/deactivate/l5']);
    await shot(page, '3d-removed-from-bank');
  });

  test('a question off in the bank says so and its off link cannot be switched on', async ({ page }) => {
    central.practices[0].links.push({ id: 'l6', questionid: 'q5', status: false, order: 4 });
    await open(page);
    const off = practice(page).getByTestId('question-row').nth(3);
    await expect(off.getByTestId('question-note')).toHaveText('Off in the bank');
    await expect(off.getByTestId('question-switch')).toHaveAttribute('aria-disabled', 'true');
    await off.getByTestId('question-switch').click({ force: true });
    await settled(page);
    expect(writes(central)).toEqual([]);
  });

  test('another organisation\'s question shows "Question not available", has no switch to use and no edit, and can be removed', async ({ page }) => {
    central.practices[0].links.push({ id: 'l7', questionid: 'q-other', status: true, order: 4 });
    await open(page);
    const foreign = practice(page).getByTestId('question-row').nth(3);
    await expect(foreign.getByTestId('question-text')).toHaveText('Question not available');
    await expect(foreign.getByTestId('question-switch')).toHaveAttribute('aria-disabled', 'true');
    await expect(foreign.getByTestId('question-edit')).toHaveCount(0);
    await foreign.getByTestId('question-switch').click({ force: true });
    await settled(page);
    expect(writes(central)).toEqual([]);
    await foreign.getByTestId('question-remove').click();
    await page.getByTestId('question-remove-ok').click();
    await expect.poll(() => writes(central)).toEqual([{ method: 'DELETE', path: '/lesson/practice/question/l7', body: null }]);
    await expect(texts(practice(page))).toHaveCount(3);
  });

  test('remove asks first; Cancel sends nothing; Remove sends one DELETE, re-reads and says so once', async ({ page }) => {
    await open(page);
    const x = practice(page).getByTestId('question-remove').nth(1);
    await x.click();
    await expect(page.getByTestId('question-remove-title')).toHaveText('Remove this question from the practice?');
    await expect(page.getByTestId('question-remove-body')).toHaveText('It stays in the question bank.');
    await expect(page.getByTestId('question-remove-confirm')).toHaveAttribute('role', 'alertdialog');
    await page.getByTestId('question-remove-cancel').click();
    await expect(page.getByTestId('question-remove-confirm')).toHaveCount(0);
    expect(writes(central)).toEqual([]);
    await expect(x).toBeFocused();
    await x.click();
    await shot(page, '3d-remove-confirm');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('question-remove-confirm')).toHaveCount(0);
    await x.click();
    const before = rereads(central);
    await page.getByTestId('question-remove-ok').click();
    await expect(notices(page).filter({ hasText: 'The question was removed from the practice.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'DELETE', path: '/lesson/practice/question/l2', body: null }]);
    await expect(texts(practice(page))).toHaveText(['តើអ្វីជាមួយ?', 'សំណួរប្រាំពីរ']);
    expect(rereads(central)).toBeGreaterThan(before);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('a removal central refuses is its reason, shown once, and the question stays', async ({ page }) => {
    central.answers['DELETE /lesson/practice/question/l1'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'lessonpracticequestionid', message: 'The pass mark would be out of reach.' }] } };
    await open(page);
    await practice(page).getByTestId('question-remove').first().click();
    await page.getByTestId('question-remove-ok').click();
    await expect(notices(page).first()).toContainText('The pass mark would be out of reach.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(texts(practice(page))).toHaveCount(3);
  });

  test('the practice switch: one PUT; a central refusal is shown once and the switch is back where it was', async ({ page }) => {
    central.answers['PUT /lesson/practice/deactivate/p1'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'lessonpracticeid', message: 'The pass mark would be out of reach.' }] } };
    await open(page);
    const sw = practice(page).getByTestId('group-switch');
    await sw.click();
    await expect(notices(page).first()).toContainText('The pass mark would be out of reach.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    delete central.answers['PUT /lesson/practice/deactivate/p1'];
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(practice(page).getByTestId('group-state')).toHaveText('Off');
    await expect(practice(page).getByTestId('group-points')).toHaveCount(0);
  });

  test('a practice that is on with no question learners can be given warns "Learners will see an empty practice."', async ({ page }) => {
    central.practices[0].links = [{ id: 'l1', questionid: 'q1', status: false, order: 1 }, { id: 'l9', questionid: 'q5', status: true, order: 2 }];
    await open(page);
    await expect(practice(page).getByTestId('group-empty-warning')).toHaveText('Learners will see an empty practice.');
    await practice(page).getByTestId('question-switch').first().click();
    // the first link is switched on and its question can be given: once the lesson is read again there is nothing to warn about
    await expect(practice(page).getByTestId('question-switch').first()).toHaveAttribute('aria-checked', 'true');
    await expect(practice(page).getByTestId('group-empty-warning')).toHaveCount(0);
    central.practices[0].links.push({ id: 'l10', questionid: 'q2', status: true, order: 3 });
    await page.reload();
    await expect(practice(page).getByTestId('question-row')).toHaveCount(3);
    await expect(practice(page).getByTestId('group-empty-warning')).toHaveCount(0);
    // a lesson with a quiz that has nothing in it, on, warns with its own word
    central.quizzes.push({ id: 'z1', name: 'ប្រលងមួយ', status: true, order: 1, points: 50, links: [] });
    await page.reload();
    await expect(quiz(page).getByTestId('group-empty-warning')).toHaveText('Learners will see an empty quiz.');
  });

  test('a lesson with several practices shows each as its own group with the note, and no way to add another', async ({ page }) => {
    central.practices.push({ id: 'p2', name: P2, status: false, order: 2, points: 0, links: [{ id: 'm1', questionid: 'q8', status: true, order: 1 }] });
    await open(page);
    await expect(practice(page).getByTestId('group-name')).toHaveText([P1, P2]);
    await expect(practice(page).getByTestId('section-several')).toHaveText('This lesson has 2 practices. New lessons get one.');
    await expect(practice(page).getByTestId('question-add')).toHaveCount(2);
    // each group adds to itself
    await practice(page).getByTestId('question-add').nth(1).click();
    await expect(row(page, 'សំណួរប្រាំបី').getByTestId('qpicker-held')).toHaveText('Already added');
    await expect(row(page, 'តើអ្វីជាមួយ?').getByTestId('qpicker-held')).toHaveCount(0);
    await pick(page, 'តើអ្វីជាមួយ?');
    await page.getByTestId('qpicker-add').click();
    await expect(notices(page).filter({ hasText: 'Added 1 question.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'POST', path: '/lesson/practice/question/p2/q1/2', body: {} }]);
    await expect(quiz(page).getByTestId('section-several')).toHaveCount(0);
  });

  test('reorder by keyboard: Space, arrows and Space send the whole list (the switched-off link in it); Escape sends nothing', async ({ page }) => {
    await open(page);
    const handle = practice(page).getByTestId('question-handle').first();
    await handle.focus();
    await page.keyboard.press('Space');
    await expect(practice(page).getByTestId('question-live')).toHaveText('តើអ្វីជាមួយ? grabbed. Position 1 of 3. Use the arrow keys to move, Space to drop, Escape to cancel.');
    await page.keyboard.press('ArrowDown');
    await expect(practice(page).getByTestId('question-live')).toHaveText('តើអ្វីជាមួយ? moved. Position 2 of 3.');
    await page.keyboard.press('Escape');
    await expect(practice(page).getByTestId('question-live')).toHaveText('តើអ្វីជាមួយ? put back. Position 1 of 3.');
    expect(writes(central)).toEqual([]);
    await handle.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(notices(page).filter({ hasText: 'Order saved.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/lesson/practice/question/reorder/p1', body: { lessonpracticequestionids: ['l2', 'l3', 'l1'] } }]);
    await expect(texts(practice(page))).toHaveText(['តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', 'តើអ្វីជាមួយ?']);
    await expect(practice(page).getByTestId('question-handle').nth(2)).toBeFocused();
    await practice(page).scrollIntoViewIfNeeded();
    await shot(page, '3d-reorder');
  });

  test('reorder by mouse sends the whole list; a refusal puts the old order back and is shown once', async ({ page }) => {
    await open(page);
    const handles = practice(page).getByTestId('question-handle');
    await drag(page, handles.first(), handles.nth(1));
    await expect(notices(page).filter({ hasText: 'Order saved.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/lesson/practice/question/reorder/p1', body: { lessonpracticequestionids: ['l2', 'l1', 'l3'] } }]);
    await expect(texts(practice(page))).toHaveText(['តើអ្វីជាពីរ?', 'តើអ្វីជាមួយ?', 'សំណួរប្រាំពីរ']);
    central.answers['PUT /lesson/practice/question/reorder/p1#2'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'lessonpracticequestionids', message: 'The list must hold every question once each.' }] } };
    await drag(page, handles.first(), handles.nth(1));
    await expect(notices(page).filter({ hasText: 'The list must hold every question once each.' })).toHaveCount(1);
    await expect(texts(practice(page))).toHaveText(['តើអ្វីជាពីរ?', 'តើអ្វីជាមួយ?', 'សំណួរប្រាំពីរ']);
    await settled(page);
    expect(await notices(page).filter({ hasText: 'Order saved.' }).count()).toBe(1);
  });

  test('a quiz reorders with its own body key', async ({ page }) => {
    central.quizzes.push({ id: 'z1', name: 'ប្រលងមួយ', status: true, order: 1, points: 50, links: [{ id: 'k1', questionid: 'q1', status: true, order: 1 }, { id: 'k2', questionid: 'q2', status: true, order: 2 }] });
    await open(page);
    const handle = quiz(page).getByTestId('question-handle').first();
    await handle.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(notices(page).filter({ hasText: 'Order saved.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/lesson/quiz/question/reorder/z1', body: { lessonquizquestionids: ['k2', 'k1'] } }]);
  });

  test('without the permissions the sections are read-only: no add, handle, switch, remove or edit', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.context().clearCookies();
    const readOnly = new Central();
    await signedIn(page, readOnly, READ);
    await open(page);
    await expect(texts(practice(page))).toHaveCount(3);
    for (const id of ['question-add', 'question-handle', 'question-switch', 'question-remove', 'question-edit', 'group-switch']) await expect(page.getByTestId(id)).toHaveCount(0);
    expect(writes(readOnly)).toEqual([]);
  });

  test('without the right to make a quiz, a lesson with none offers no way to add to it', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    const partial = new Central();
    await signedIn(page, partial, [...READ, 'edit_practice_question', 'edit_quiz_question', 'view_question']);
    await open(page);
    await expect(practice(page).getByTestId('question-add')).toHaveCount(1);
    await expect(quiz(page).getByTestId('question-add')).toHaveCount(0);
  });

  test('the other words and screens: a section with several questions is clipped to two lines, with the full words in the title', async ({ page }) => {
    const long = 'សំណួរវែង '.repeat(40).trim();
    central.bank.push(bank('9', long));
    central.practices[0].links.push({ id: 'l11', questionid: 'q9', status: true, order: 4 });
    await open(page);
    const cell = practice(page).getByTestId('question-text').nth(3);
    await expect(cell).toHaveAttribute('title', long);
    const lineHeight = await cell.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) / parseFloat(getComputedStyle(el).fontSize));
    expect(lineHeight).toBeGreaterThanOrEqual(1.7);
    const box = (await cell.boundingBox())!;
    const fontSize = await cell.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(box.height).toBeLessThanOrEqual(fontSize * lineHeight * 2 + 2);
  });
});

test.describe('the retired practice and quiz addresses', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, [...READ, ...EDIT]);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  for (const address of ['/lesson/practice/s1', '/lesson/quiz/s1']) {
    test(`${address} goes to the lesson's page in the workspace`, async ({ page }) => {
      await page.goto(address);
      await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
      await expect(page.getByTestId('lesson-name')).toHaveValue(L1);
    });
    test(`${address.replace('s1', 'nope')} (an unknown lesson) goes to the list with one notice`, async ({ page }) => {
      await page.goto(address.replace('s1', 'nope'));
      await expect(page).toHaveURL(/\/curriculum\/index$/);
      await expect(notices(page)).toHaveCount(1);
      await expect(notices(page).first()).toContainText('That lesson could not be found.');
    });
  }

  test('a practice\'s question address finds its lesson from the question links', async ({ page }) => {
    await page.goto('/lesson/practice/question/p1');
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
    expect(central.calls.filter((c) => c.method === 'GET' && c.path.startsWith('/lesson/practice/question/')).map((c) => c.path)).toEqual(['/lesson/practice/question/p1']);
  });

  test('a quiz\'s question address does the same', async ({ page }) => {
    central.quizzes.push({ id: 'z1', name: 'ប្រលងមួយ', status: true, order: 1, points: 50, links: [{ id: 'k1', questionid: 'q1', status: true, order: 1 }] });
    await page.goto('/lesson/quiz/question/z1');
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
  });

  test('an unknown practice or quiz goes to the list with one notice; one with no question says its lesson cannot be found', async ({ page }) => {
    await page.goto('/lesson/quiz/question/nope');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That quiz could not be found.');
    await page.goto('/lesson/practice/question/p-empty');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page).last()).toContainText('That practice has no questions yet, so its lesson could not be found. Open the lesson from its curriculum.');
  });

  test('the Map goes straight to the lesson from a practice or quiz row that names its lesson', async ({ page }) => {
    const nodes = [
      { title: `${CUR} (Curriculum)`, key: 'c-school', expanded: true, data: { curriculumid: 'c-school', type: 'CURRICULUM', status: true }, children: [
        { title: 'ថ្នាក់ទីមួយ (Grade)', key: 'g1', expanded: true, data: { gradeid: 'g1', type: 'GRADE', status: true }, children: [
          { title: 'ម៉ូឌុលមួយ (Level)', key: 'm1', expanded: true, data: { levelid: 'm1', type: 'LEVEL', status: true }, children: [
            { title: `${L1} (Lesson)`, key: 's1', expanded: true, data: { lessonid: 's1', type: 'LESSON', status: true }, children: [
              { title: 'Practice', key: 'pr-s1', expanded: true, data: { lessonid: 's1', type: 'PRACTICE', status: true }, children: [{ title: P1, key: 'p1', isLeaf: true, data: { lessonpracticeid: 'p1', lessonid: 's1', type: 'PRACTICEQUESTION', status: true } }] },
            ] },
          ] },
        ] },
      ] },
    ];
    await page.addInitScript((n) => sessionStorage.setItem('JqGJMqfgE9HEU6hC', JSON.stringify(n)), nodes);
    await page.goto('/map/index');
    await page.getByText(P1).click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
    // no look-up through the question links was needed
    expect(central.calls.filter((c) => c.path.startsWith('/lesson/practice/question/'))).toEqual([]);
  });
});
