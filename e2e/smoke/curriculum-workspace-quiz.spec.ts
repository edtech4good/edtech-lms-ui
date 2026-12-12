import { mkdirSync } from 'node:fs';
import { Locator, Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, slice 4b: a module's quiz is a page of the workspace (`?node=quiz:<module>`). Its title and state come from
 * the module, it shows the pass-mark rule and two notes, and its questions are edited in place: add from the bank or write a new one,
 * switch on or off, remove, reorder with one call, and tie each to a lesson of the module. Every answer is a mocked route and the
 * session is a token written into session storage: no API, no sign-in, no database. Names and questions are invented, in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const READ = ['view_curriculum', 'view_lesson', 'view_level', 'view_grade', 'view_level_quiz'];
const QUIZ_EDIT = ['create_level_quiz_question', 'deactivate_level_quiz_question', 'delete_level_quiz_question', 'reorder_level_quiz_question', 'view_question', 'update_question'];
const WRITE = [...READ, ...QUIZ_EDIT, 'create_question', 'create_document', 'update_curriculum', 'update_level', 'update_grade', 'update_lesson'];
const ALL = [...READ, ...QUIZ_EDIT, 'update_curriculum', 'update_level', 'update_grade', 'update_lesson'];
const TYPES = [
  { templateid: 1, templatename: 'MCQ (Single response) Text and Audio' },
  { templateid: 8, templatename: 'Fill in the blanks' },
];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.SHOTS_DIR ?? '';

const CUR = 'ការថែទាំអតិថិជន';
const M1 = 'ម៉ូឌុលមួយ';
const A1 = 'មេរៀនទីមួយ';
const A2 = 'មេរៀនទីពីរ';

interface Bank { organisationid: string; questionid: string; questionidentifier: string; questiontext: string; templatetypeid: number; questiontags: string[]; questionstatus: boolean; isdeleted: boolean }
const bank = (n: string, text: string, extra: Partial<Bank> = {}): Bank => ({ organisationid: 'o-1', questionid: `q${n}`, questionidentifier: `សំណួរ-${n}`, questiontext: text, templatetypeid: 1, questiontags: [], questionstatus: true, isdeleted: false, ...extra });
const BANK: Bank[] = [
  bank('1', 'តើអ្វីជាមួយ?'),
  bank('2', 'តើអ្វីជាពីរ?'),
  bank('3', 'បំពេញចន្លោះទទេ ៣', { templatetypeid: 8 }),
  bank('5', 'សំណួរបិទក្នុងធនាគារ', { questionstatus: false }),
  bank('6', 'សំណួរត្រូវបានលុប', { isdeleted: true }),
  bank('7', 'សំណួរប្រាំពីរ'),
  bank('8', 'សំណួរប្រាំបី'),
];

interface Link { id: string; questionid: string; status: boolean; order: number; lesson: string | null }
interface Call { method: string; path: string; body: any }
type Answer = { status: number; body: unknown } | null;

const tree = (count: number) => ({
  curriculumid: 'c-school', curriculumname: CUR, curriculumdescription: 'ជំនាញមូលដ្ឋាន', curriculumstatus: true, isdeleted: false, organisationid: 'o-1', state: 'changed', publicationstatus: 'published', publishedat: '2026-10-14T12:00:00.000Z',
  labels: { hideSingleItemTiers: false, labelsresolved: { lesson: { en: { one: 'Lesson', other: 'Lessons' } }, level: { en: { one: 'Module', other: 'Modules' } }, grade: { en: { one: 'Track', other: 'Tracks' } } } },
  countryid: ['k-1'], subjectid: 's-1',
  grades: [{ gradeid: 'g1', gradename: 'ថ្នាក់ទីមួយ', gradedescription: 'ពិពណ៌នា', gradeorder: 1, gradestatus: true, isdeleted: false, state: 'never', points: 100, passing_points: 50,
    levels: [{ levelid: 'm1', levelname: M1, leveldescription: 'ពិពណ៌នា', levelorder: 1, levelstatus: true, isdeleted: false, state: 'changed', points: 100, quiz_points: 100, passing_points: 50,
      lessons: [{ lessonid: 's1', lessonname: A1, lessonorder: 1, lessonstatus: true, isdeleted: false, state: 'never' }, { lessonid: 's2', lessonname: A2, lessonorder: 2, lessonstatus: true, isdeleted: false, state: 'never' }],
      levelquiz: { questioncount: count, activequestioncount: count } }] }],
});

/** The invented central: one module with two lessons and a quiz of three links (one off), a question bank, and the quiz's writes. */
class Central {
  calls: Call[] = [];
  links: Link[] = [
    { id: 'k1', questionid: 'q1', status: true, order: 1, lesson: 's1' },
    { id: 'k2', questionid: 'q2', status: true, order: 2, lesson: null },
    { id: 'k3', questionid: 'q7', status: false, order: 3, lesson: null },
  ];
  /** A lesson of another module, named in a tie (central still names it). */
  otherLesson = { lessonid: 'x9', lessonname: 'មេរៀនម៉ូឌុលផ្សេង' };
  /** A deleted lesson of this module: central still names a tie to it, though it is not among `lessons[]`. */
  deletedLesson = { lessonid: 'd9', lessonname: 'មេរៀនដែលបានលុប' };
  bank: Bank[] = [...BANK];
  answers: Record<string, Answer> = {};
  counts: Record<string, number> = {};
  next = 1;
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
    if (method === 'GET' && path === '/dropdown/templatetype') return reply(json(200, { error: false, data: TYPES }));
    if (method === 'POST' && path === '/question/create' && !this.answers[key]) {
      const b = body();
      this.calls.push({ method, path, body: b });
      const made = bank(`w${this.next++}`, b.questiontext, { questionidentifier: b.questionidentifier, templatetypeid: b.templatetypeid });
      this.bank.push(made);
      return reply(json(200, { error: false, data: { questionid: made.questionid } }));
    }
    if (method !== 'GET' && path !== '/question' && path !== '/questiontag') {
      this.counts[key] = (this.counts[key] ?? 0) + 1;
      const said = this.answers[`${key}#${this.counts[key]}`] ?? this.answers[key];
      if (said) {
        this.calls.push({ method, path, body: body() });
        return reply(json(said.status, said.body));
      }
    }
    if (method === 'GET' && /^\/curriculum\/tree\//.test(path)) return reply(json(200, { error: false, data: [tree(this.links.length)] }));
    if (method === 'GET' && /^\/curriculum\/publication\//.test(path)) return reply(json(200, { error: false, data: { curriculumid: 'c-school', publicationstatus: 'published', publishedat: null, changedsincepublish: true, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    if (method === 'GET' && path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
    if (method === 'GET' && path === '/level/m1') return reply(json(200, { error: false, data: { levelid: 'm1', gradeid: 'g1' } }));
    if (method === 'GET' && path === '/grade/g1') return reply(json(200, { error: false, data: { gradeid: 'g1', curriculumid: 'c-school' } }));
    if (method === 'GET' && /^\/(level|grade)\/nope$/.test(path)) return reply(json(404, { error: true, errormessage: 'Not found' }));
    const content = /^\/level\/quiz\/content\/([^/]+)$/.exec(path);
    if (method === 'GET' && content) {
      this.calls.push({ method, path, body: null });
      if (content[1] !== 'm1') return reply(json(404, { error: true, errormessage: 'Not found' }));
      const lessons = [{ lessonid: 's1', lessonname: A1, lessonorder: 1, lessonstatus: true }, { lessonid: 's2', lessonname: A2, lessonorder: 2, lessonstatus: true }];
      const named = (id: string | null) => (id === null ? null : id === this.otherLesson.lessonid ? this.otherLesson : id === this.deletedLesson.lessonid ? this.deletedLesson : lessons.find((l) => l.lessonid === id) ?? null);
      const questions = [...this.links].sort((a, b) => a.order - b.order).map((l) => {
        const q = this.bank.find((b) => b.questionid === l.questionid);
        const tied = named(l.lesson);
        return { id: l.id, status: l.status, order: l.order, questionid: l.questionid, questionidentifier: q?.questionidentifier ?? null, questiontext: q?.questiontext ?? null, templatetypeid: q?.templatetypeid ?? null, questionstatus: q?.questionstatus ?? null, isdeleted: q?.isdeleted ?? null, lesson: tied ? { lessonid: tied.lessonid, lessonname: tied.lessonname } : null };
      });
      return reply(json(200, { error: false, data: { levelid: 'm1', levelname: M1, levelstatus: true, quiz_points: 100, passing_points: 50, points: 100, gradeid: 'g1', gradename: 'ថ្នាក់ទីមួយ', curriculumid: 'c-school', curriculumname: CUR, questions, lessons } }));
    }
    if (method === 'POST' && path === '/questiontag') return reply(json(200, { error: false, data: { total: 0, data: [] } }));
    if (method === 'POST' && path === '/question') {
      const b = body();
      this.calls.push({ method, path, body: b });
      let rows = this.bank.filter((q) => !q.isdeleted);
      for (const f of b.filter ?? []) {
        if (f.key === 'organisationid') rows = rows.filter((q) => q.organisationid === f.value);
        if (f.key === 'questionstatus') rows = rows.filter((q) => q.questionstatus === (f.value === 'true'));
        if (f.key === 'questionidentifier') rows = rows.filter((q) => q.questionidentifier.includes(f.value));
        if (f.key === 'templatetypeid') rows = rows.filter((q) => String(q.templatetypeid).includes(f.value));
      }
      const size = b.pagesize ?? 20;
      const at = ((b.pageindex ?? 1) - 1) * size;
      return reply(json(200, { error: false, data: { total: rows.length, data: rows.slice(at, at + size) } }));
    }
    const link = /^\/level\/quiz\/question\/(?:(activate|deactivate|reorder|setlesson)\/)?([^/]+)(?:\/([^/]+)\/([^/]+))?$/.exec(path);
    if (link && method !== 'GET') {
      const b = body();
      this.calls.push({ method, path, body: b });
      if (method === 'POST') {
        this.links.push({ id: `k${this.next++ + 10}`, questionid: link[3], status: true, order: Number(link[4]), lesson: null });
        return reply(json(200, { error: false, data: true }));
      }
      if (method === 'PUT' && link[1] === 'reorder') {
        (b.levelquizquestionids as string[]).forEach((id, i) => (this.links.find((l) => l.id === id)!.order = i + 1));
        return reply(json(200, { error: false }));
      }
      if (method === 'PUT' && link[1] === 'setlesson') {
        this.links.find((l) => l.id === link[2])!.lesson = b.lessonid;
        return reply(json(200, { error: false }));
      }
      if (method === 'PUT') {
        this.links.find((l) => l.id === link[2])!.status = link[1] === 'activate';
        return reply(json(200, { error: false }));
      }
      if (method === 'DELETE') {
        this.links = this.links.filter((l) => l.id !== link[2]);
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
const writes = (c: Central) => c.calls.filter((x) => x.method !== 'GET' && !(x.method === 'POST' && (x.path === '/question' || x.path === '/questiontag' || x.path === '/document')));
const rereads = (c: Central) => c.calls.filter((x) => x.method === 'GET' && x.path === '/level/quiz/content/m1').length;
const section = (page: Page) => page.getByTestId('section-level');
const texts = (s: Locator) => s.getByTestId('question-text');
const shot = async (page: Page, name: string) => {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};
async function open(page: Page): Promise<void> {
  await page.goto('/curriculum/workspace/c-school?node=quiz:m1');
  await expect(page.getByTestId('quiz-title')).toBeVisible();
  await expect(section(page)).toBeVisible();
}
async function openWithRows(page: Page): Promise<void> {
  await open(page);
  await expect(section(page).getByTestId('question-row').first()).toBeVisible();
}
const row = (page: Page, text: string) => page.getByTestId('qpicker-row').filter({ hasText: text });
async function pick(page: Page, ...names: string[]): Promise<void> {
  for (const t of names) await row(page, t).getByTestId('qpicker-check').check();
}
const select = (page: Page, n: number) => section(page).getByTestId('lesson-select').nth(n);
async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
  await to.scrollIntoViewIfNeeded();
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  const x = a.x + a.width / 2;
  const y = a.y + a.height / 2;
  await expect.poll(() => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-testid="question-handle"]') !== null, [x, y])).toBe(true);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 40, { steps: 8 });
  await page.mouse.move(x + 10, b.y + b.height * 0.8, { steps: 12 });
  await page.waitForTimeout(250);
  await page.mouse.up();
}

test.describe('the workspace: the module quiz page', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, WRITE);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('the card: eyebrow, title and state from the module, the notes, the locked rule box, and the rows with the lesson chips', async ({ page }) => {
    await openWithRows(page);
    await expect(page.getByTestId('quiz-eyebrow')).toHaveText(`QUIZ FOR ${M1}`);
    await expect(page.getByTestId('quiz-title')).toHaveText(`${M1} quiz`);
    await expect(page.getByTestId('quiz-state')).toHaveText('Changed since publish');
    await expect(page.getByTestId('quiz-visibility-note')).toHaveText('Learners see this quiz when the module is switched on and at least one question is switched on.');
    await expect(page.getByTestId('quiz-rule-text')).toHaveText(`Pass mark 80%. Marked by the server. Counts toward the ${CUR} certificate.`);
    await expect(page.getByTestId('quiz-points')).toHaveText('· 100 points');
    await expect(page.getByTestId('quiz-score-note')).toHaveText('Learners see their score at the end, not after each question, because this quiz counts toward a certificate.');
    // no title field, no visibility switch, no preview button
    await expect(page.getByTestId('quiz-card').locator('input, textarea, [role="switch"]')).toHaveCount(0);
    await expect(page.getByText('Preview quiz')).toHaveCount(0);
    await expect(section(page).getByTestId('section-title')).toHaveText('Questions · 3');
    await expect(texts(section(page))).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ']);
    await expect(section(page).getByTestId('question-meta').first()).toHaveText('MCQ (Single response) Text and Audio · សំណួរ-1');
    await expect(section(page).getByTestId('lesson-chip-text')).toHaveText([`From lesson: ${A1}`, 'From lesson: not set', 'From lesson: not set']);
    await expect(select(page, 1)).toHaveAttribute('aria-label', 'From lesson for សំណួរ-2');
    await expect(select(page, 1).locator('option')).toHaveText(['Not set', A1, A2]);
    await expect(section(page).getByTestId('lesson-tie-note')).toHaveText("The lesson tie lets a learner's results point them back to the lesson to review. It doesn't change who sees the question.");
    // Khmer rows are at least 1.7 high and clipped to two lines with the full words in the title
    const lh = await section(page).getByTestId('question-text').first().evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) / parseFloat(getComputedStyle(el).fontSize));
    expect(lh).toBeGreaterThanOrEqual(1.7);
    await expect(section(page).getByTestId('question-text').first()).toHaveAttribute('title', 'តើអ្វីជាមួយ?');
    await expect(section(page).getByTestId('question-edit').first()).toHaveAttribute('href', '/question/update/q1;level=m1');
    await expect(rowOf(page)).toHaveAttribute('aria-selected', 'true');
    await shot(page, '4-quiz-card');
  });

  test('opened from the tree and from the module\'s child list; the quiz node is last, before the Add row', async ({ page }) => {
    await page.goto('/curriculum/workspace/c-school?node=level:m1');
    await expect(page.getByTestId('child-name')).toHaveText([A1, A2, `${M1} quiz`]);
    const keys = await page.locator('[role="treeitem"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['key']));
    expect(keys.indexOf('quiz:m1')).toBeGreaterThan(keys.indexOf('lesson:s2'));
    await page.getByTestId('child-open').last().click();
    await expect(page).toHaveURL(/\?node=quiz:m1$/);
    await expect(page.getByTestId('quiz-title')).toHaveText(`${M1} quiz`);
    await expect(page.getByTestId('quiz-title')).toBeFocused();
    await page.goto('/curriculum/workspace/c-school?node=level:m1');
    await rowOf(page).click();
    await expect(page).toHaveURL(/\?node=quiz:m1$/);
    await expect(page.getByTestId('quiz-title')).toBeVisible();
    await expect(page.locator('nav[aria-label="Breadcrumb"] li')).toHaveText(['Content', 'Curricula', CUR, 'ថ្នាក់ទីមួយ', M1, `${M1} quiz`]);
    await shot(page, '4-tree-quiz-selected');
  });

  test('add two questions from the bank: two POSTs in the order picked at max order + 1, one re-read, one notice, focus back', async ({ page }) => {
    await openWithRows(page);
    await section(page).getByTestId('question-add').click();
    await expect(page.getByTestId('qpicker-title')).toHaveText('Add questions to Module quiz');
    await expect(page.getByTestId('qpicker-sub')).toHaveText(`${M1} · graded`);
    await expect(row(page, 'តើអ្វីជាមួយ?').getByTestId('qpicker-held')).toHaveText('Already added');
    await expect(row(page, 'សំណួរបិទក្នុងធនាគារ')).toHaveCount(0);
    await expect(row(page, 'សំណួរត្រូវបានលុប')).toHaveCount(0);
    await shot(page, '4-picker');
    await pick(page, 'សំណួរប្រាំបី', 'បំពេញចន្លោះទទេ ៣');
    const before = rereads(central);
    await page.getByTestId('qpicker-add').click();
    await expect(notices(page).filter({ hasText: 'Added 2 questions.' })).toHaveCount(1);
    expect(writes(central)).toEqual([
      { method: 'POST', path: '/level/quiz/question/m1/q8/4', body: {} },
      { method: 'POST', path: '/level/quiz/question/m1/q3/5', body: {} },
    ]);
    await expect(texts(section(page))).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', 'សំណួរប្រាំបី', 'បំពេញចន្លោះទទេ ៣']);
    expect(rereads(central)).toBeGreaterThan(before);
    await expect(section(page).getByTestId('question-add')).toBeFocused();
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('a refusal part-way stops the rest, keeps what was added, and is shown once beside one success notice', async ({ page }) => {
    central.answers['POST /level/quiz/question/m1/q3/5'] = { status: 409, body: { error: true, errormessage: 'That question is already there.' } };
    await openWithRows(page);
    await section(page).getByTestId('question-add').click();
    await pick(page, 'សំណួរប្រាំបី', 'បំពេញចន្លោះទទេ ៣');
    await page.getByTestId('qpicker-add').click();
    await expect(notices(page)).toHaveCount(2);
    await expect(notices(page).filter({ hasText: 'សំណួរ-3: That question is already there.' })).toHaveCount(1);
    await expect(notices(page).filter({ hasText: 'Added 1 question.' })).toHaveCount(1);
    expect(writes(central).map((c) => c.path)).toEqual(['/level/quiz/question/m1/q8/4', '/level/quiz/question/m1/q3/5']);
    await expect(texts(section(page))).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', 'សំណួរប្រាំបី']);
  });

  test('reorder by keyboard sends one PUT with every link id, the switched-off one included; Escape sends nothing', async ({ page }) => {
    await openWithRows(page);
    const handle = section(page).getByTestId('question-handle').first();
    await handle.focus();
    await page.keyboard.press('Space');
    await expect(section(page).getByTestId('question-live')).toHaveText('តើអ្វីជាមួយ? grabbed. Position 1 of 3. Use the arrow keys to move, Space to drop, Escape to cancel.');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    expect(writes(central)).toEqual([]);
    await handle.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(notices(page).filter({ hasText: 'Order saved.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/level/quiz/question/reorder/m1', body: { levelquizquestionids: ['k2', 'k3', 'k1'] } }]);
    await expect(texts(section(page))).toHaveText(['តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', 'តើអ្វីជាមួយ?']);
    // the chip follows its question
    await expect(section(page).getByTestId('lesson-chip-text').last()).toHaveText(`From lesson: ${A1}`);
  });

  test('reorder by mouse sends one PUT with every id; a refusal puts the old order back and is shown once', async ({ page }) => {
    await openWithRows(page);
    const handles = section(page).getByTestId('question-handle');
    await drag(page, handles.first(), handles.nth(1));
    await expect(notices(page).filter({ hasText: 'Order saved.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/level/quiz/question/reorder/m1', body: { levelquizquestionids: ['k2', 'k1', 'k3'] } }]);
    const readsBefore = rereads(central);
    central.answers['PUT /level/quiz/question/reorder/m1#2'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'levelquizquestionids', message: 'The list must hold every question once each.' }] } };
    await drag(page, handles.first(), handles.nth(1));
    await expect(notices(page).filter({ hasText: 'The list must hold every question once each.' })).toHaveCount(1);
    // the refused list was read again, so the next try sends fresh ids
    await expect.poll(() => rereads(central)).toBeGreaterThan(readsBefore);
    await expect(texts(section(page))).toHaveText(['តើអ្វីជាពីរ?', 'តើអ្វីជាមួយ?', 'សំណួរប្រាំពីរ']);
  });

  test('switch a question off and on: one PUT each, the switch follows the re-read, one notice each', async ({ page }) => {
    await openWithRows(page);
    const sw = section(page).getByTestId('question-switch').first();
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(notices(page).filter({ hasText: 'តើអ្វីជាមួយ? is switched off.' })).toHaveCount(1);
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(writes(central).map((c) => `${c.method} ${c.path}`)).toEqual(['PUT /level/quiz/question/deactivate/k1', 'PUT /level/quiz/question/activate/k1']);
  });

  test('a question deleted in the bank says so, its switch cannot be turned on and sends nothing', async ({ page }) => {
    central.links.push({ id: 'k4', questionid: 'q6', status: false, order: 4, lesson: null });
    await openWithRows(page);
    const gone = section(page).getByTestId('question-row').nth(3);
    await expect(gone.getByTestId('question-note')).toHaveText('Removed from the bank');
    await expect(gone.getByTestId('question-switch')).toHaveAttribute('aria-disabled', 'true');
    await expect(gone.getByTestId('question-switch')).toHaveAttribute('title', "This question was removed from the bank, so it can't be switched on.");
    await gone.getByTestId('question-switch').click({ force: true });
    await settled(page);
    expect(writes(central)).toEqual([]);
    expect(await notices(page).count()).toBe(0);
  });

  test('another organisation\'s question shows "Question not available" and can only be removed', async ({ page }) => {
    central.links.push({ id: 'k5', questionid: 'q-other', status: true, order: 4, lesson: null });
    await openWithRows(page);
    const foreign = section(page).getByTestId('question-row').nth(3);
    await expect(foreign.getByTestId('question-text')).toHaveText('Question not available');
    await expect(foreign.getByTestId('question-switch')).toHaveAttribute('aria-disabled', 'true');
    await expect(foreign.getByTestId('question-edit')).toHaveCount(0);
    await foreign.getByTestId('question-switch').click({ force: true });
    await settled(page);
    expect(writes(central)).toEqual([]);
    await foreign.getByTestId('question-remove').click();
    await page.getByTestId('question-remove-ok').click();
    await expect.poll(() => writes(central)).toEqual([{ method: 'DELETE', path: '/level/quiz/question/k5', body: null }]);
    await expect(texts(section(page))).toHaveCount(3);
  });

  test('remove asks first; Cancel sends nothing; Remove sends one DELETE, re-reads and says so once', async ({ page }) => {
    await openWithRows(page);
    const x = section(page).getByTestId('question-remove').nth(1);
    await x.click();
    await expect(page.getByTestId('question-remove-title')).toHaveText('Remove this question from the quiz?');
    await expect(page.getByTestId('question-remove-body')).toHaveText('It stays in the question bank.');
    await page.getByTestId('question-remove-cancel').click();
    expect(writes(central)).toEqual([]);
    await expect(x).toBeFocused();
    await x.click();
    const before = rereads(central);
    await page.getByTestId('question-remove-ok').click();
    await expect(notices(page).filter({ hasText: 'The question was removed from the quiz.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'DELETE', path: '/level/quiz/question/k2', body: null }]);
    await expect(texts(section(page))).toHaveText(['តើអ្វីជាមួយ?', 'សំណួរប្រាំពីរ']);
    expect(rereads(central)).toBeGreaterThan(before);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('set a lesson, then clear it to Not set: setlesson bodies are the id then null, and the chip follows the re-read', async ({ page }) => {
    await openWithRows(page);
    await select(page, 1).selectOption(A2);
    await expect(section(page).getByTestId('lesson-chip-text').nth(1)).toHaveText(`From lesson: ${A2}`);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/level/quiz/question/setlesson/k2', body: { lessonid: 's2' } }]);
    await select(page, 0).selectOption('');
    await expect(section(page).getByTestId('lesson-chip-text').first()).toHaveText('From lesson: not set');
    expect(writes(central).at(-1)).toEqual({ method: 'PUT', path: '/level/quiz/question/setlesson/k1', body: { lessonid: null } });
    await expect(select(page, 0)).toHaveValue('');
  });

  test('a tie central refuses (a lesson of another module) is shown once and the chip goes back', async ({ page }) => {
    central.answers['PUT /level/quiz/question/setlesson/k1'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'lessonid', message: 'That lesson is not in this module.' }] } };
    await openWithRows(page);
    await select(page, 0).selectOption(A2);
    await expect(notices(page).filter({ hasText: 'That lesson is not in this module.' })).toHaveCount(1);
    await expect(select(page, 0)).toHaveValue('s1');
    await expect(section(page).getByTestId('lesson-chip-text').first()).toHaveText(`From lesson: ${A1}`);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('a tie to a lesson that is not among the module\'s (another module\'s, or a deleted one) says so in the visible chip, and the select is described by it', async ({ page }) => {
    central.links[0].lesson = 'x9';
    central.links[1].lesson = 'd9';
    await openWithRows(page);
    const words = " · not in this module's lessons";
    for (const [n, name] of [[0, 'មេរៀនម៉ូឌុលផ្សេង'], [1, 'មេរៀនដែលបានលុប']] as const) {
      const chip = section(page).getByTestId('lesson-chip').nth(n);
      await expect(chip.getByTestId('lesson-chip-text')).toHaveText(`From lesson: ${name}${words}`);
      await expect(chip).toHaveClass(/warn-chip/);
      await expect(chip.locator('svg').first()).toBeVisible();
      const id = await select(page, n).getAttribute('aria-describedby');
      expect(id).toBeTruthy();
      await expect(page.locator(`#${id}`)).toHaveText(`From lesson: ${name}${words}`);
      await expect(select(page, n).locator('option:checked')).toHaveText(`${name}${words}`);
    }
    await select(page, 1).selectOption(A1);
    await expect(section(page).getByTestId('lesson-chip-text').nth(1)).toHaveText(`From lesson: ${A1}`);
    await expect(select(page, 1)).not.toHaveAttribute('aria-describedby', /.+/);
  });

  test('a long lesson name in a chip is cut with an ellipsis: the chip stays within 280px, the question keeps its width, the full words are in the title and the description', async ({ page }) => {
    central.otherLesson.lessonname = 'មេរៀនវែងខ្លាំងណាស់នៃម៉ូឌុលផ្សេងដែលមានឈ្មោះវែងជាងធម្មតា '.repeat(3).trim();
    central.links[0].lesson = 'x9';
    await openWithRows(page);
    const chip = section(page).getByTestId('lesson-chip').first();
    const text = section(page).getByTestId('question-text').first();
    expect((await chip.boundingBox())!.width).toBeLessThanOrEqual(280);
    expect((await text.boundingBox())!.width).toBeGreaterThanOrEqual(200);
    const full = `From lesson: ${central.otherLesson.lessonname} · not in this module's lessons`;
    await expect(chip.getByTestId('lesson-chip-text')).toHaveAttribute('title', full);
    const id = await select(page, 0).getAttribute('aria-describedby');
    await expect(page.locator(`#${id}`)).toHaveText(full);
    await expect(chip.locator('svg').first()).toBeVisible();
    await expect(chip.locator('svg').last()).toBeVisible();
    const row = section(page).getByTestId('question-row').first();
    expect((await row.boundingBox())!.height).toBeLessThan(140);
    // Edit and the remove button sit on the chip's line, not wrapped below it
    const band = async (l: Locator) => {
      const b = (await l.boundingBox())!;
      return { top: b.y, bottom: b.y + b.height };
    };
    const c = await band(chip);
    for (const other of [row.getByTestId('question-edit'), row.getByTestId('question-remove')]) {
      const o = await band(other);
      expect(o.top).toBeLessThan(c.bottom);
      expect(o.bottom).toBeGreaterThan(c.top);
    }
    expect((await row.getByTestId('question-remove').boundingBox())!.width).toBeGreaterThanOrEqual(36);
    await shot(page, '4-chip-long');
  });

  test('every chip has a chevron (hidden from screen readers) inside it', async ({ page }) => {
    await openWithRows(page);
    for (let n = 0; n < 3; n += 1) {
      const icons = section(page).getByTestId('lesson-chip').nth(n).locator('app-ws-icon svg');
      await expect(icons.last()).toHaveAttribute('aria-hidden', 'true');
    }
  });

  test('every write reads the quiz once: the card does not read it again when the tree has been read', async ({ page }) => {
    await openWithRows(page);
    expect(rereads(central)).toBe(1);
    await section(page).getByTestId('question-switch').first().click();
    await expect(notices(page).filter({ hasText: 'is switched off.' })).toHaveCount(1);
    await settled(page);
    expect(rereads(central)).toBe(2);
    await select(page, 1).selectOption(A2);
    await expect(section(page).getByTestId('lesson-chip-text').nth(1)).toHaveText(`From lesson: ${A2}`);
    await settled(page);
    expect(rereads(central)).toBe(3);
    await section(page).getByTestId('question-remove').nth(1).click();
    await page.getByTestId('question-remove-ok').click();
    await expect(texts(section(page))).toHaveCount(2);
    await settled(page);
    expect(rereads(central)).toBe(4);
  });

  test('the Questions tile carries an icon', async ({ page }) => {
    await openWithRows(page);
    await expect(section(page).locator('.sec-tile svg')).toHaveCount(1);
    await shot(page, '4-quiz-card-tile');
  });

  test('"+ New question" writes a question and links it to this quiz at the end: one create, one link, one notice', async ({ page }) => {
    await openWithRows(page);
    await section(page).getByTestId('question-new').click();
    const form = page.getByTestId('qpicker-write');
    await form.locator('nz-select[formcontrolname="templatetypeid"]').click();
    await page.locator('.ant-select-item-option-content', { hasText: 'MCQ (Single response) Text and Audio' }).click();
    await form.getByTestId('question-form-identifier').fill('សំណួរថ្មី-១');
    await form.getByPlaceholder('Enter heading text').fill('ក្បាលសំណួរថ្មី');
    await form.getByTestId('question-form-text').fill('តើទន្លេមេគង្គហូរកាត់ប្រទេសណាខ្លះ?');
    await form.getByPlaceholder('Enter option text').first().fill('កម្ពុជា');
    await form.getByText('Is Correct?').first().click();
    await form.locator('button:has(i[nztype="plus"])').first().click();
    await form.getByPlaceholder('Enter option text').nth(1).fill('ថៃ');
    await form.getByTestId('question-form-submit').click();
    await expect(page.getByTestId('question-picker')).toHaveCount(0);
    expect(writes(central).map((x) => `${x.method} ${x.path}`)).toEqual(['POST /question/create', 'POST /level/quiz/question/m1/qw1/4']);
    await expect(notices(page).filter({ hasText: 'Question created and added.' })).toHaveCount(1);
    await expect(texts(section(page))).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', 'តើទន្លេមេគង្គហូរកាត់ប្រទេសណាខ្លះ?']);
    await expect(section(page).getByTestId('question-new')).toBeFocused();
  });

  test('the empty quiz says "No questions yet." with both actions and the none-switched-on note; with every link off the note stays', async ({ page }) => {
    central.links = [];
    await open(page);
    await expect(section(page).getByTestId('section-title')).toHaveText('Questions · 0');
    await expect(section(page).getByTestId('group-empty')).toHaveText('No questions yet.');
    await expect(section(page).getByTestId('question-add')).toHaveText('Add from bank');
    await expect(section(page).getByTestId('question-new')).toHaveText('+ New question');
    await expect(section(page).getByTestId('group-empty-warning')).toHaveText("No question is switched on, so learners don't see this quiz yet.");
    await expect(page.getByTestId('tree-row').filter({ hasText: `${M1} quiz` })).toBeVisible();
    await shot(page, '4-empty');
    // the first add creates the first link (no quiz row of its own to make)
    await section(page).getByTestId('question-add').click();
    await pick(page, 'សំណួរប្រាំបី');
    await page.getByTestId('qpicker-add').click();
    await expect(notices(page).filter({ hasText: 'Added 1 question.' })).toHaveCount(1);
    expect(writes(central).map((x) => x.path)).toEqual(['/level/quiz/question/m1/q8/1']);
    await expect(section(page).getByTestId('group-empty-warning')).toHaveCount(0);
  });

  test('every question switched off shows the note; switching one on removes it', async ({ page }) => {
    for (const l of central.links) l.status = false;
    await openWithRows(page);
    await expect(section(page).getByTestId('group-empty-warning')).toHaveText("No question is switched on, so learners don't see this quiz yet.");
    await section(page).getByTestId('question-switch').first().click();
    await expect(section(page).getByTestId('group-empty-warning')).toHaveCount(0);
  });

  test('a reload keeps the quiz node', async ({ page }) => {
    await openWithRows(page);
    await page.reload();
    await expect(page.getByTestId('quiz-title')).toHaveText(`${M1} quiz`);
    await expect(page).toHaveURL(/\?node=quiz:m1$/);
  });
});

const rowOf = (page: Page) => page.locator('[data-testid="tree-row"][data-key="quiz:m1"]');

test.describe('the module quiz page without the rights', () => {
  test('read-only: the rows and chips are shown, and no add, handle, switch, remove or lesson choice', async ({ page }) => {
    const central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, READ);
    await open(page);
    await expect(texts(section(page))).toHaveCount(3);
    await expect(section(page).getByTestId('lesson-chip-text').first()).toHaveText(`From lesson: ${A1}`);
    for (const id of ['question-add', 'question-new', 'question-handle', 'question-switch', 'question-remove', 'question-edit']) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(select(page, 0)).toBeDisabled();
    expect(writes(central)).toEqual([]);
  });

  test('each action follows its own permission: with only the reorder right the lesson choice and handles are live, nothing else', async ({ page }) => {
    const central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, [...READ, 'reorder_level_quiz_question']);
    await open(page);
    await expect(select(page, 0)).toBeEnabled();
    await expect(section(page).getByTestId('question-handle')).toHaveCount(3);
    for (const id of ['question-add', 'question-switch', 'question-remove']) await expect(page.getByTestId(id)).toHaveCount(0);
  });
});

test.describe('the old module quiz address', () => {
  test('/level/quiz/<id> goes to the quiz page; an unknown id goes to the list with one notice', async ({ page }) => {
    const central = new Central();
    await signedIn(page, central, ALL);
    await page.goto('/level/quiz/m1');
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=quiz:m1$/);
    await expect(page.getByTestId('quiz-title')).toHaveText(`${M1} quiz`);
    await page.goto('/level/quiz/nope');
    await expect(page).toHaveURL(/\/curriculum\/index$/);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('That module could not be found.');
  });
});
