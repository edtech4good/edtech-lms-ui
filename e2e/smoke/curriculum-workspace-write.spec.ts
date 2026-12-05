import { mkdirSync } from 'node:fs';
import { Locator, Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, slice 3e: "Write a new one", the question picker's second tab, and "+ New question" on the Practice and
 * Quiz headers. A question is written with the shared question form inside the dialog, made in the bank, and added to the practice
 * or quiz in one go (the practice or quiz first when the lesson has none). Every answer is a mocked route and the session is a token
 * written into session storage: no API, no sign-in, no database. Names and questions are invented, in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const READ = ['view_curriculum', 'view_lesson', 'view_level', 'view_grade', 'view_level_quiz', 'view_lessonpractice', 'view_lessonquiz'];
const EDIT = [
  'update_curriculum', 'update_lesson', 'delete_lesson', 'publish_curriculum', 'update_level', 'update_grade',
  'create_lessonpractice', 'update_lessonpractice', 'delete_lessonpractice', 'create_lessonquiz', 'update_lessonquiz', 'delete_lessonquiz',
  'edit_practice_question', 'edit_quiz_question', 'view_question', 'update_question',
];
const WRITE = [...READ, ...EDIT, 'create_question', 'create_document'];
const TYPES = [
  { templateid: 1, templatename: 'MCQ (Single response) Text and Audio' },
  { templateid: 8, templatename: 'Fill in the blanks' },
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
  uploadDelay = 0;
  createDelay = 0;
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
    if (method === 'POST' && path === '/document/upload') {
      this.calls.push({ method, path, body: null });
      if (this.uploadDelay) await new Promise((done) => setTimeout(done, this.uploadDelay));
      return reply(json(200, { error: false, data: { documentid: 'd-up', documentname: 'up.mp4', documenttitle: 'ឯកសារ', documenttypeid: 2 } }));
    }
    if (method === 'POST' && path === '/document') return reply(json(200, { error: false, data: { total: 0, data: [] } }));
    if (method === 'POST' && path === '/question/create' && !this.answers[key] && !this.answers[`${key}#${(this.counts[key] ?? 0) + 1}`]) {
      const b = body();
      this.counts[key] = (this.counts[key] ?? 0) + 1;
      this.calls.push({ method, path, body: b });
      if (this.createDelay) await new Promise((done) => setTimeout(done, this.createDelay));
      const made = bank(`w${this.next++}`, b.questiontext, { questionidentifier: b.questionidentifier, templatetypeid: b.templatetypeid, questiontags: b.questiontags ?? [] });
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
const writes = (c: Central) => c.calls.filter((x) => x.method !== 'GET' && !(x.method === 'POST' && (x.path === '/question' || x.path === '/questiontag' || x.path === '/document')));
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

const dialog = (page: Page) => page.getByTestId('question-picker');
const writePanel = (page: Page) => page.getByTestId('qpicker-write');
const ID1 = 'សំណួរថ្មី-១';
const TEXT1 = 'តើទន្លេមេគង្គហូរកាត់ប្រទេសណាខ្លះ?';

/** Fills the form in the dialog as an author would: an MCQ with two options, the first correct. */
async function fillMcq(page: Page, identifier = ID1, text = TEXT1): Promise<void> {
  const form = writePanel(page);
  await form.locator('nz-select[formcontrolname="templatetypeid"]').click();
  await page.locator('.ant-select-item-option-content', { hasText: 'MCQ (Single response) Text and Audio' }).click();
  await form.getByTestId('question-form-identifier').fill(identifier);
  await form.getByPlaceholder('Enter heading text').fill('ក្បាលសំណួរថ្មី');
  await form.getByTestId('question-form-text').fill(text);
  await form.getByPlaceholder('Enter option text').first().fill('កម្ពុជា');
  await form.getByText('Is Correct?').first().click();
  await form.locator('button:has(i[nztype="plus"])').first().click();
  await form.getByPlaceholder('Enter option text').nth(1).fill('ថៃ');
}
const createCalls = (c: Central) => c.calls.filter((x) => x.method === 'POST' && x.path === '/question/create');

test.describe('the workspace: "Write a new one"', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, WRITE);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('"+ New question" opens the picker on "Write a new one", "Add from bank" on the bank; the tabs switch by click and arrow keys; Escape returns focus to the opener', async ({ page }) => {
    await open(page);
    await expect(practice(page).getByTestId('question-new')).toHaveText('+ New question');
    await expect(quiz(page).getByTestId('question-new')).toHaveText('+ New question');
    await practice(page).getByTestId('question-new').click();
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId('qpicker-tab-write')).toHaveText('Write a new one');
    await expect(page.getByTestId('qpicker-tab-bank')).toHaveText('Pick from the bank');
    await expect(page.getByTestId('qpicker-tab-write')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('qpicker-tab-bank')).toHaveAttribute('aria-selected', 'false');
    await expect(writePanel(page)).toBeVisible();
    await expect(page.getByTestId('qpicker-list')).toHaveCount(0);
    await expect(page.getByTestId('qpicker-title')).toHaveText('Add questions to Practice');
    // arrow keys move between the tabs, and click does too
    await page.getByTestId('qpicker-tab-write').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('qpicker-tab-bank')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('qpicker-tab-bank')).toBeFocused();
    await expect(page.getByTestId('qpicker-list')).toBeVisible();
    await page.getByTestId('qpicker-tab-write').click();
    await expect(writePanel(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(practice(page).getByTestId('question-new')).toBeFocused();
    await practice(page).getByTestId('question-add').click();
    await expect(page.getByTestId('qpicker-tab-bank')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('qpicker-list')).toBeVisible();
    expect(writes(central)).toEqual([]);
  });

  test('write an MCQ in Khmer: one question create, then one link at the end, the lesson read again, one notice, the dialog closed, focus back on the opener', async ({ page }) => {
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await fillMcq(page);
    await dialog(page).evaluate((el) => el.scrollTo(0, 0));
    await shot(page, '3e-write-filled');
    const before = rereads(central);
    await writePanel(page).getByTestId('question-form-submit').click();
    await expect(dialog(page)).toHaveCount(0);
    const w = writes(central);
    expect(w.map((x) => `${x.method} ${x.path}`)).toEqual(['POST /question/create', 'POST /lesson/practice/question/p1/qw1/4']);
    expect(w[0].body).toMatchObject({ questionidentifier: ID1, questiontext: TEXT1, templatetypeid: 1, questioncorrectvalue: 0, questionheading: { headingtext: 'ក្បាលសំណួរថ្មី' } });
    expect(w[0].body.questionoptions.map((o: any) => [o.questionoptiontext, o.questionoptioniscorrect])).toEqual([['កម្ពុជា', true], ['ថៃ', false]]);
    expect(rereads(central)).toBeGreaterThan(before);
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('Question created and added.');
    await expect(texts(practice(page))).toHaveText(['តើអ្វីជាមួយ?', 'តើអ្វីជាពីរ?', 'សំណួរប្រាំពីរ', TEXT1]);
    await expect(practice(page).getByTestId('question-new')).toBeFocused();
    // the form inside the dialog never navigates: the page is still the lesson's
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
  });

  test('a lesson with no quiz: the question, then the quiz (named after the lesson), then the link: three requests in that order', async ({ page }) => {
    await open(page);
    await quiz(page).getByTestId('question-new').click();
    await expect(page.getByTestId('qpicker-title')).toHaveText('Add questions to Quiz');
    await fillMcq(page);
    await writePanel(page).getByTestId('question-form-submit').click();
    await expect(dialog(page)).toHaveCount(0);
    const w = writes(central);
    expect(w.map((x) => `${x.method} ${x.path.replace(/q-new\d+/, 'q-new')}`)).toEqual(['POST /question/create', 'POST /lesson/quiz/s1', 'POST /lesson/quiz/question/q-new/qw1/1']);
    expect(w[1].body).toEqual({ lessonquizname: L1, lessonquizdescription: L1, lessonquizorder: 1, points: 0 });
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText('Question created and added.');
    await expect(quiz(page).getByTestId('group-name')).toHaveText([L1]);
    await expect(texts(quiz(page))).toHaveText([TEXT1]);
    expect(central.quizzes).toHaveLength(1);
  });

  test('an identifier that is taken: the dialog stays on the form, the words are against the identifier, everything typed stays, nothing is added; a corrected identifier goes through', async ({ page }) => {
    central.answers['POST /question/create#1'] = { status: 409, body: { error: true, errormessage: 'សំណួរនេះមានរួចហើយ' } };
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await fillMcq(page);
    await writePanel(page).getByTestId('question-form-submit').click();
    await expect(writePanel(page).getByText('សំណួរនេះមានរួចហើយ')).toBeVisible();
    await expect(dialog(page)).toBeVisible();
    await expect(notices(page)).toHaveCount(0);
    await expect(writePanel(page).getByTestId('question-form-identifier')).toHaveValue(ID1);
    await expect(writePanel(page).getByTestId('question-form-text')).toHaveValue(TEXT1);
    await expect(writePanel(page).getByPlaceholder('Enter option text').nth(1)).toHaveValue('ថៃ');
    await expect(writePanel(page).getByTestId('question-form-identifier')).toBeFocused();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
    expect(writes(central).map((x) => `${x.method} ${x.path}`)).toEqual(['POST /question/create']);
    await expect(writePanel(page).getByTestId('question-form-submit')).not.toHaveAttribute('aria-disabled', 'true');
    await dialog(page).evaluate((el) => el.scrollTo(0, 0));
    await page.waitForTimeout(700);
    await shot(page, '3e-write-409');
    await writePanel(page).getByTestId('question-form-identifier').fill('សំណួរថ្មី-២');
    await writePanel(page).getByTestId('question-form-submit').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(writes(central).map((x) => `${x.method} ${x.path}`)).toEqual(['POST /question/create', 'POST /question/create', 'POST /lesson/practice/question/p1/qw1/4']);
    await expect(texts(practice(page)).last()).toHaveText(TEXT1);
  });

  test('Khmer in the form\'s fields and under the identifier is set at a line height of at least 1.7', async ({ page }) => {
    central.answers['POST /question/create#1'] = { status: 409, body: { error: true, errormessage: 'សំណួរនេះមានរួចហើយ' } };
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await fillMcq(page);
    await writePanel(page).getByTestId('question-form-submit').click();
    const tip = writePanel(page).locator('.ant-form-item-explain-error').first();
    await expect(tip).toHaveText('សំណួរនេះមានរួចហើយ');
    const ratios = await writePanel(page).evaluate((root) => {
      const ratio = (el: Element) => {
        const cs = getComputedStyle(el);
        return parseFloat(cs.lineHeight) / parseFloat(cs.fontSize);
      };
      const pick = (sel: string) => Array.from(root.querySelectorAll(sel)).map((el) => ratio(el));
      return { identifier: pick('[data-testid="question-form-identifier"]'), text: pick('[data-testid="question-form-text"]'), options: pick('input[placeholder="Enter option text"]'), heading: pick('input[placeholder="Enter heading text"]'), tip: pick('.ant-form-item-explain-error') };
    });
    for (const [name, list] of Object.entries(ratios)) {
      expect(list.length, name).toBeGreaterThan(0);
      for (const r of list) expect(r, name).toBeGreaterThanOrEqual(1.7);
    }
  });

  test('another refusal of the question create: one notice with the identifier, the dialog stays on the form with what was typed', async ({ page }) => {
    central.answers['POST /question/create'] = { status: 400, body: { error: true, errormessage: 'ព័ត៌មានមិនត្រឹមត្រូវ' } };
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await fillMcq(page);
    await writePanel(page).getByTestId('question-form-submit').click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText(`${ID1}: ព័ត៌មានមិនត្រឹមត្រូវ`);
    await expect(dialog(page)).toBeVisible();
    await expect(writePanel(page).getByTestId('question-form-text')).toHaveValue(TEXT1);
    expect(writes(central).map((x) => `${x.method} ${x.path}`)).toEqual(['POST /question/create']);
  });

  test('made but not added: one notice says so, the picker goes to the bank searching for the new identifier, and it can be added from there', async ({ page }) => {
    central.answers['POST /lesson/practice/question/p1/qw1/4#1'] = { status: 403, body: { error: true, errormessage: 'No' } };
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await fillMcq(page);
    await writePanel(page).getByTestId('question-form-submit').click();
    await expect(notices(page)).toHaveCount(1);
    await expect(notices(page).first()).toContainText("The question was created in the bank but could not be added: You don't have permission to do that.");
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId('qpicker-tab-bank')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('qpicker-search')).toHaveValue(ID1);
    await expect(page.getByTestId('qpicker-text')).toHaveText([TEXT1]);
    await expect(page.getByTestId('qpicker-held')).toHaveCount(0);
    await row(page, TEXT1).getByTestId('qpicker-check').check();
    await page.getByTestId('qpicker-add').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(writes(central).map((x) => `${x.method} ${x.path}`)).toEqual(['POST /question/create', 'POST /lesson/practice/question/p1/qw1/4', 'POST /lesson/practice/question/p1/qw1/4']);
    await expect(texts(practice(page)).last()).toHaveText(TEXT1);
  });

  test('made, the quiz made on the way, the link refused: the quiz is there once, and adding from the bank goes into it, not into a second quiz', async ({ page }) => {
    central.answers['POST /lesson/quiz/question/q-new2/qw1/1#1'] = { status: 400, body: { error: true, errormessage: 'No' } };
    await open(page);
    await quiz(page).getByTestId('question-new').click();
    await fillMcq(page);
    await writePanel(page).getByTestId('question-form-submit').click();
    await expect(page.getByTestId('qpicker-tab-bank')).toHaveAttribute('aria-selected', 'true');
    await expect(quiz(page).getByTestId('group-name')).toHaveText([L1]);
    await row(page, TEXT1).getByTestId('qpicker-check').check();
    await page.getByTestId('qpicker-add').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(writes(central).filter((x) => x.path === '/lesson/quiz/s1')).toHaveLength(1);
    expect(central.quizzes).toHaveLength(1);
    await expect(texts(quiz(page))).toHaveText([TEXT1]);
  });

  test('while the question is being made the button says so and a second press makes nothing more; Escape closes nothing', async ({ page }) => {
    central.createDelay = 1200;
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await fillMcq(page);
    const submit = writePanel(page).getByTestId('question-form-submit');
    await submit.focus();
    await submit.click();
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await expect(submit).toBeFocused();
    await submit.click({ force: true });
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId('qpicker-tab-bank')).toHaveAttribute('aria-disabled', 'true');
    await expect(dialog(page)).toHaveCount(0);
    expect(createCalls(central)).toHaveLength(1);
  });

  test('Escape in an open select closes only its list; Escape on the idle form closes the dialog', async ({ page }) => {
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await writePanel(page).getByTestId('question-form-identifier').fill(ID1);
    await writePanel(page).locator('nz-select[formcontrolname="templatetypeid"]').click();
    await expect(page.locator('.ant-select-dropdown').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeVisible();
    await expect(writePanel(page).getByTestId('question-form-identifier')).toHaveValue(ID1);
    await page.getByTestId('qpicker-tab-write').focus();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
  });

  test('an upload started in the form: the dialog says so and cannot be closed (Escape, Cancel) until it ends', async ({ page }) => {
    central.uploadDelay = 1800;
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await writePanel(page).getByTestId('question-form-upload-toggle').click();
    await writePanel(page).locator('input[type="file"]').setInputFiles({ name: 'up.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') });
    await writePanel(page).getByTestId('upload-inline-submit').click();
    await expect(page.getByTestId('qpicker-upload-note')).toHaveText('An upload is in progress. You can close this when it finishes.');
    await page.keyboard.press('Escape');
    await writePanel(page).getByTestId('question-form-cancel').click({ force: true });
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId('qpicker-upload-note')).toHaveCount(0);
    await page.getByTestId('qpicker-tab-write').focus();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    expect(writes(central).filter((x) => x.path === '/document/upload')).toHaveLength(1);
    expect(createCalls(central)).toHaveLength(0);
  });

  test('a stalled upload in the form: "Create and add" and the form\'s Cancel say aria-disabled, a press creates nothing, the dialog stays', async ({ page }) => {
    central.uploadDelay = 2500;
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await fillMcq(page);
    await writePanel(page).getByTestId('question-form-upload-toggle').click();
    await writePanel(page).locator('input[type="file"]').setInputFiles({ name: 'up.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') });
    await writePanel(page).getByTestId('upload-inline-submit').click();
    await expect(page.getByTestId('qpicker-upload-note')).toBeVisible();
    const submit = writePanel(page).getByTestId('question-form-submit');
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await expect(writePanel(page).getByTestId('question-form-cancel')).toHaveAttribute('aria-disabled', 'true');
    // a click sent straight to the buttons (a spinner may cover them for a mouse): nothing may happen
    await submit.evaluate((el) => (el as HTMLElement).click());
    await writePanel(page).getByTestId('question-form-cancel').evaluate((el) => (el as HTMLElement).click());
    await page.waitForTimeout(300);
    await expect(dialog(page)).toBeVisible();
    expect(createCalls(central)).toHaveLength(0);
    await expect(page.getByTestId('qpicker-upload-note')).toHaveCount(0);
    await expect(submit).not.toHaveAttribute('aria-disabled', 'true');
    await submit.click();
    await expect(dialog(page)).toHaveCount(0);
    expect(createCalls(central)).toHaveLength(1);
  });

  test('each tab controls a tabpanel that exists', async ({ page }) => {
    await open(page);
    await practice(page).getByTestId('question-add').click();
    for (const t of ['bank', 'write']) {
      await page.getByTestId(`qpicker-tab-${t}`).click();
      const id = await page.getByTestId(`qpicker-tab-${t}`).getAttribute('aria-controls');
      expect(id).toBe(`qpicker-panel-${t}`);
      await expect(page.locator(`#${id}`)).toHaveAttribute('role', 'tabpanel');
      await expect(page.locator(`#${id}`)).toHaveAttribute('aria-labelledby', `qpicker-tab-${t}`);
    }
  });

  test('a quiz made without its id being returned: the lesson is read again, and the bank tab adds into that quiz, not a second one', async ({ page }) => {
    central.answers['POST /lesson/quiz/s1'] = { status: 200, body: { error: false, data: {} } };
    await open(page);
    await expect(quiz(page).getByTestId('group-name')).toHaveCount(0);
    // central makes the quiz when asked (its answer carries no id): the page learns of it only by reading the lesson again
    central.quizzes.push({ id: 'z-made', name: L1, status: true, order: 1, points: 50, links: [] });
    await quiz(page).getByTestId('question-new').click();
    await fillMcq(page);
    const before = rereads(central);
    await writePanel(page).getByTestId('question-form-submit').click();
    await expect(page.getByTestId('qpicker-tab-bank')).toHaveAttribute('aria-selected', 'true');
    await expect(notices(page).first()).toContainText('The question was created in the bank but could not be added');
    await expect(quiz(page).getByTestId('group-name')).toHaveText([L1]);
    expect(rereads(central)).toBeGreaterThan(before);
    await row(page, TEXT1).getByTestId('qpicker-check').check();
    await page.getByTestId('qpicker-add').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(writes(central).filter((x) => x.path === '/lesson/quiz/s1')).toHaveLength(1);
    expect(writes(central).map((x) => x.path)).toContain('/lesson/quiz/question/z-made/qw1/1');
  });

  test('Cancel on the form closes the dialog and sends nothing', async ({ page }) => {
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await writePanel(page).getByTestId('question-form-cancel').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(writes(central)).toEqual([]);
    await expect(practice(page).getByTestId('question-new')).toBeFocused();
  });

  test('an empty form sends nothing and the dialog stays', async ({ page }) => {
    await open(page);
    await practice(page).getByTestId('question-new').click();
    await writePanel(page).getByTestId('question-form-submit').click();
    await expect(writePanel(page).getByText('Please select template type!')).toBeVisible();
    await expect(dialog(page)).toBeVisible();
    expect(writes(central)).toEqual([]);
  });
});

test.describe('the workspace: who can write a new question', () => {
  const run = async (page: Page, permissions: string[]): Promise<Central> => {
    const central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, permissions);
    await open(page);
    return central;
  };
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('without the right to write a question: no "+ New question", and the picker has no tabs', async ({ page }) => {
    await run(page, [...READ, ...EDIT, 'create_document']);
    await expect(page.getByTestId('question-new')).toHaveCount(0);
    await practice(page).getByTestId('question-add').click();
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId('qpicker-tab-write')).toHaveCount(0);
    await expect(page.getByRole('tablist')).toHaveCount(0);
  });

  test('without the link right of a kind: none in that section; with it, in the other', async ({ page }) => {
    await run(page, [...WRITE.filter((p) => p !== 'edit_practice_question')]);
    await expect(practice(page).getByTestId('question-new')).toHaveCount(0);
    await expect(quiz(page).getByTestId('question-new')).toHaveCount(1);
  });

  test('a lesson with no quiz and no right to make one: no "+ New question" in the quiz; the practice it has still has it', async ({ page }) => {
    await run(page, [...WRITE.filter((p) => p !== 'create_lessonquiz')]);
    await expect(quiz(page).getByTestId('question-new')).toHaveCount(0);
    await expect(quiz(page).getByTestId('question-add')).toHaveCount(0);
    await expect(practice(page).getByTestId('question-new')).toHaveCount(1);
  });

  test('the right to write but not to read the bank: "+ New question" is there, "Add from bank" is not, and the dialog has the form only', async ({ page }) => {
    await run(page, [...WRITE.filter((p) => p !== 'view_question')]);
    await expect(practice(page).getByTestId('question-add')).toHaveCount(0);
    await practice(page).getByTestId('question-new').click();
    await expect(writePanel(page)).toBeVisible();
    await expect(page.getByRole('tablist')).toHaveCount(0);
  });
});
