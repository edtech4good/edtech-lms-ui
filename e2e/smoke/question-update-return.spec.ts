import { Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * Saving a question goes back to where the form was opened from. Opened from a lesson's page (`;lesson=<id>`), the form says that a
 * change applies everywhere the question is used, offers the way back, and a save returns to the lesson's page in the Curricula
 * workspace. Every other caller returns where it did: no parameter to the question list, a module to its quiz, a practice to its
 * lesson. Every answer is a mocked route and the session is a token written into session storage. Names are invented, in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const PERMS = ['view_curriculum', 'view_lesson', 'view_level', 'view_grade', 'view_question', 'update_question', 'view_level_quiz', 'edit_practice_question'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const L1 = 'មេរៀនទីមួយ';

/** The fields central's question update takes (it reads these from the body). */
const ALLOWED = ['questionidentifier', 'questiontext', 'templatetypeid', 'questioncorrectvalue', 'questionheading', 'questionoptions', 'questiondistractors', 'questionfile', 'questionfeedback'];

const QUESTION = {
  questionid: 'q1',
  organisationid: 'o-1',
  templatetypeid: 1,
  questionidentifier: 'សំណួរ-1',
  questiontext: 'តើអ្វីជាមួយ?',
  questioncorrectvalue: 0,
  questionstatus: true,
  isdeleted: false,
  questiontags: ['ក្រុមក'],
  lastupdated: '2026-10-14T12:00:00.000Z',
  created_at: '2026-10-01T12:00:00.000Z',
  questionheading: { headingtext: 'ក្បាលសំណួរ' },
  questionoptions: [
    { questionoptiontext: 'ចម្លើយក', questionoptioniscorrect: true, questionoptionistext: true },
    { questionoptiontext: 'ចម្លើយខ', questionoptioniscorrect: false, questionoptionistext: true },
  ],
};

const tree = {
  curriculumid: 'c-school', curriculumname: 'ការថែទាំអតិថិជន', curriculumdescription: 'ជំនាញមូលដ្ឋាន', curriculumstatus: true, isdeleted: false, organisationid: 'o-1', state: 'never', publicationstatus: 'never', publishedat: null,
  labels: { hideSingleItemTiers: false }, countryid: ['k-1'], subjectid: 's-1',
  grades: [{ gradeid: 'g1', gradename: 'ថ្នាក់ទីមួយ', gradeorder: 1, gradestatus: true, isdeleted: false, state: 'never', points: 100, passing_points: 50,
    levels: [{ levelid: 'm1', levelname: 'ម៉ូឌុលមួយ', levelorder: 1, levelstatus: true, isdeleted: false, state: 'never', points: 100, quiz_points: 0, passing_points: 50, lessons: [{ lessonid: 's1', lessonname: L1, lessonorder: 1, lessonstatus: true, isdeleted: false, state: 'never' }], levelquiz: { questioncount: 0, activequestioncount: 0 } }] }],
};

class Central {
  puts: Array<{ path: string; body: any }> = [];
  /** The question's text as central holds it now (a save changes it); its Khmer translation was made from the text it had at first. */
  questionText = QUESTION.questiontext;
  translationReads = 0;
  async handle(route: Route): Promise<void> {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const reply = (a: { status: number; contentType?: string; body: string }) => route.fulfill({ ...a, headers: CORS });
    if (method === 'PUT' && path === '/question/q1') {
      const body = req.postDataJSON() as Record<string, unknown>;
      this.puts.push({ path, body });
      // central's question update refuses an owner in the body, and the read-only fields of the row are not ones it takes
      const refused = Object.keys(body).filter((k) => !ALLOWED.includes(k));
      if (refused.length > 0) return reply(json(400, { error: true, code: 'INVALID_INPUT', errormessage: `${refused[0][0].toUpperCase()}${refused[0].slice(1)} is not allowed`, fields: [{ field: refused[0], message: `${refused[0]} is not allowed` }] }));
      if (typeof body['questiontext'] === 'string') this.questionText = body['questiontext'];
      return reply(json(200, { error: false, data: { questionid: 'q1' } }));
    }
    if (method === 'GET' && path === '/translations/questions/q1') {
      this.translationReads++;
      const km = { translationid: 't-1', tablename: 'questions', rowid: 'q1', field: 'questiontext', subkey: '', language: 'km', text: 'សំណួរជាខ្មែរ', sourcehash: 'h', lastupdated: '2026-10-14T12:00:00.000Z', stale: this.questionText !== QUESTION.questiontext };
      return reply(json(200, { error: false, data: { tablename: 'questions', rowid: 'q1', contentlanguage: 'en', translations: [km] } }));
    }
    if (method !== 'GET') return reply(json(200, { error: false, data: { data: [], total: 0 } }));
    if (path === '/question/q1') return reply(json(200, { error: false, data: QUESTION }));
    if (path === '/curriculum/tree/c-school') return reply(json(200, { error: false, data: [tree] }));
    if (/^\/curriculum\/publication\//.test(path)) return reply(json(200, { error: false, data: { curriculumid: 'c-school', publicationstatus: 'never', publishedat: null, changedsincepublish: false, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    if (path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
    if (path === '/lesson/s1') return reply(json(200, { error: false, data: { lessonid: 's1', levelid: 'm1' } }));
    if (path === '/level/m1') return reply(json(200, { error: false, data: { levelid: 'm1', gradeid: 'g1' } }));
    if (path === '/grade/g1') return reply(json(200, { error: false, data: { gradeid: 'g1', curriculumid: 'c-school' } }));
    if (path === '/lesson/practice/question/p1') return reply(json(200, { error: false, data: [{ lessonid: 's1', questionid: 'q1' }] }));
    if (path === '/lesson/content/s1') return reply(json(200, { error: false, data: { lessonid: 's1', levelid: 'm1', levelname: 'ម៉ូឌុលមួយ', lessonname: L1, lessondescription: 'ពិពណ៌នា', lessonorder: 1, lessonstatus: true, total_points: 100, passing_points: 50, learnings: [], practices: [], quizzes: [], plans: [] } }));
    return reply(json(200, { error: false, data: [] }));
  }
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function signedIn(page: Page, central: Central): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const payload = { lmsuserid: 'u-1', lmsusername: 'author@example.com', firstname: 'Ana', lastname: 'Author', lmsuserrole: ADMIN_ROLE, permissions: PERMS, organisationid: 'o-1', isplatform: false, iat: now, exp: now + 3600 };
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

async function openForm(page: Page, address: string): Promise<void> {
  await page.goto(address);
  // the form fills in a moment after it opens (its options and heading are set on a timer)
  await expect(page.getByPlaceholder('Enter question identifier')).toHaveValue('សំណួរ-1');
  await page.waitForTimeout(1800);
}

test.describe('where a saved question returns to', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('opened from a lesson\'s page: the note and the way back are shown, and a save returns to that lesson in the workspace', async ({ page }) => {
    await openForm(page, '/question/update/q1;lesson=s1');
    await expect(page.getByTestId('question-lesson-note')).toHaveText('Changes apply everywhere this question is used.');
    await expect(page.getByTestId('question-back-to-lesson')).toHaveText('Back to the lesson');
    await expect(page.getByTestId('question-back-to-lesson')).toHaveAttribute('href', '/lesson/update/s1');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
    expect(central.puts.map((p) => p.path)).toEqual(['/question/q1']);
    await expect(page.getByTestId('lesson-name')).toHaveValue(L1);
  });

  test('a changed question text that has a Khmer translation says to update the Khmer; a save that changes no text says nothing, and reads no translation', async ({ page }) => {
    await openForm(page, '/question/update/q1;lesson=s1');
    await page.getByPlaceholder('Enter question', { exact: true }).fill('តើអ្វីជាមួយ ថ្មី?');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
    await expect(page.locator('.ant-notification-notice').filter({ hasText: 'Question updated sucessfully. Update the Khmer too. Until you do, learners see the new text in English.' })).toHaveCount(1);
    expect(central.translationReads).toBe(1);
  });

  test('a question saved with its text unchanged says only that it was updated', async ({ page }) => {
    await openForm(page, '/question/update/q1;lesson=s1');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
    await expect(page.locator('.ant-notification-notice').filter({ hasText: /Question updated sucessfully$/ })).toHaveCount(1);
    await expect(page.locator('.ant-notification-notice').filter({ hasText: 'Update the' })).toHaveCount(0);
    expect(central.translationReads).toBe(0);
  });

  test('the save sends only the fields central takes: no owner, status, tags, stamps or id; central\'s refusal would show', async ({ page }) => {
    await openForm(page, '/question/update/q1;lesson=s1');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
    expect(central.puts).toHaveLength(1);
    const body = central.puts[0].body;
    expect(Object.keys(body).every((k) => ALLOWED.includes(k))).toBe(true);
    for (const key of ['organisationid', 'questionid', 'questionstatus', 'isdeleted', 'questiontags', 'lastupdated', 'created_at']) expect(body).not.toHaveProperty(key);
    expect(body).toMatchObject({ questionidentifier: 'សំណួរ-1', templatetypeid: 1, questiontext: 'តើអ្វីជាមួយ?' });
    expect(body['questionoptions']).toHaveLength(2);
  });

  test('"Back to the lesson" returns to the lesson without saving', async ({ page }) => {
    await openForm(page, '/question/update/q1;lesson=s1');
    await page.getByTestId('question-back-to-lesson').click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
    expect(central.puts).toEqual([]);
  });

  test('opened with no parameter: no note, no way back, and a save returns to the question list', async ({ page }) => {
    await openForm(page, '/question/update/q1');
    await expect(page.getByTestId('question-lesson-note')).toHaveCount(0);
    await expect(page.getByTestId('question-back-to-lesson')).toHaveCount(0);
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page).toHaveURL(/\/question\/index(\?|$)/);
    expect(central.puts).toHaveLength(1);
  });

  test('opened from a module\'s quiz: a save returns to that quiz, with no lesson note', async ({ page }) => {
    await openForm(page, '/question/update/q1;level=m1');
    await expect(page.getByTestId('question-lesson-note')).toHaveCount(0);
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page).toHaveURL(/\/level\/quiz\/m1$/);
  });

  test('opened from an old practice address: a save returns through it to the lesson\'s page', async ({ page }) => {
    await openForm(page, '/question/update/q1;practice=p1');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
  });
});
