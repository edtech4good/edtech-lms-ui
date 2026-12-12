import { Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The question create and update pages, now thin pages around one shared question form. Each is driven through the form as an author
 * would: fill it in (Khmer text), press Submit, and read the one request it makes and the page it ends on. The same spec passes
 * against the screens as they were before the form was extracted, so the bodies below are the old bodies, field for field. Every
 * answer is a mocked route and the session is a token in session storage: no API, no database. Names are invented.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const PERMS = ['view_curriculum', 'view_question', 'create_question', 'update_question', 'create_document'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

const TYPES = [
  { templateid: 1, templatename: 'MCQ (Single response) Text and Audio' },
  { templateid: 8, templatename: 'Fill in the blanks' },
];
const QUESTION = {
  questionid: 'q1', organisationid: 'o-1', templatetypeid: 1, questionidentifier: 'សំណួរ-1', questiontext: 'តើអ្វីជាមួយ?', questioncorrectvalue: 0,
  questionstatus: true, isdeleted: false, questiontags: ['ក្រុមក'], lastupdated: '2026-10-14T12:00:00.000Z', created_at: '2026-10-01T12:00:00.000Z',
  questionfeedback: { correctmessage: 'ត្រឹមត្រូវ', incorrectmessage: null },
  questionheading: { headingtext: 'ក្បាលសំណួរ' },
  questionoptions: [
    { questionoptiontext: 'ចម្លើយក', questionoptioniscorrect: true, questionoptionistext: true },
    { questionoptiontext: 'ចម្លើយខ', questionoptioniscorrect: false, questionoptionistext: true },
  ],
};

class Central {
  creates: any[] = [];
  puts: any[] = [];
  async handle(route: Route): Promise<void> {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const reply = (a: { status: number; contentType?: string; body: string }) => route.fulfill({ ...a, headers: CORS });
    if (method === 'POST' && path === '/question/create') {
      this.creates.push(req.postDataJSON());
      return reply(json(200, { error: false, data: { questionid: 'new-1' } }));
    }
    if (method === 'PUT' && path === '/question/q1') {
      this.puts.push(req.postDataJSON());
      return reply(json(200, { error: false, data: { questionid: 'q1' } }));
    }
    if (method === 'GET' && path === '/dropdown/templatetype') return reply(json(200, { error: false, data: TYPES }));
    if (method === 'GET' && path === '/question/q1') return reply(json(200, { error: false, data: QUESTION }));
    if (method === 'POST' && path === '/questiontag') return reply(json(200, { error: false, data: { data: [{ questiontagname: 'ក្រុមក' }], total: 1 } }));
    if (method === 'POST') return reply(json(200, { error: false, data: { data: [], total: 0 } }));
    if (path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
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

const blankOption = (extra: Record<string, unknown>) => ({
  optionassociatefile: null, optionassociatetext: null, questionassociate: null,
  questionoptiondenominatorisstatic: false, questionoptiondenominatorvalue: null, questionoptionfile: null,
  questionoptionisfraction: false, questionoptionisstaticfile: false,
  questionoptionnumeratorisstatic: false, questionoptionnumeratorvalue: null, questionoptionvalue: null,
  ...extra,
});

/** What the create page sent before the form was extracted (the same spec passes against that build). */
const EXPECTED_CREATE = {
  isdeleted: false,
  questioncorrectvalue: 0,
  questionfeedback: { correctmessage: 'ល្អណាស់', incorrectmessage: null },
  questionfile: null,
  questionheading: { headingfile: null, headingtext: 'ក្បាលថ្មី' },
  questionid: 'ID',
  questionidentifier: 'សំណួរថ្មី-១',
  questionoptions: [
    blankOption({ questionoptionid: null, questionoptioniscorrect: true, questionoptionistext: false, questionoptionsequence: 1, questionoptiontext: 'ចម្លើយទីមួយ' }),
    blankOption({ questionoptionid: null, questionoptioniscorrect: false, questionoptionistext: false, questionoptionsequence: 2, questionoptiontext: 'ចម្លើយទីពីរ' }),
  ],
  questionstatus: true,
  questiontags: ['ក្រុមក'],
  questiontext: 'តើអ្វីជាចម្លើយត្រឹមត្រូវ?',
  templatetypeid: 1,
};

/** What the update page sent before the form was extracted. */
const EXPECTED_UPDATE = {
  questioncorrectvalue: 0,
  questionfeedback: { correctmessage: 'ត្រឹមត្រូវ', incorrectmessage: null },
  questionfile: null,
  questionheading: { headingfile: null, headingtext: 'ក្បាលសំណួរ' },
  questionidentifier: 'សំណួរ-១-ថ្មី',
  questionoptions: [
    blankOption({ questionoptioniscorrect: true, questionoptionistext: true, questionoptionsequence: 1, questionoptiontext: 'ចម្លើយក' }),
    blankOption({ questionoptioniscorrect: false, questionoptionistext: true, questionoptionsequence: 2, questionoptiontext: 'ចម្លើយខ' }),
  ],
  questiontext: 'តើអ្វីជាមួយ ថ្មី?',
  templatetypeid: 1,
};

test.describe('the question pages through the shared form', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('new question: filled in Khmer, Submit makes one create with the old body, then the question list', async ({ page }) => {
    await page.goto('/question/create');
    await expect(page.getByText('New Question')).toBeVisible();
    await page.locator('nz-select[formcontrolname="templatetypeid"]').click();
    await page.getByText('MCQ (Single response) Text and Audio').click();
    await page.getByPlaceholder('Enter question identifier').fill('សំណួរថ្មី-១');
    await page.getByPlaceholder('Enter heading text').fill('ក្បាលថ្មី');
    await page.getByPlaceholder('Enter question', { exact: true }).fill('តើអ្វីជាចម្លើយត្រឹមត្រូវ?');
    await page.getByPlaceholder('Enter correct-answer feedback').fill('ល្អណាស់');
    await page.locator('nz-select[formcontrolname="questiontags"]').click();
    await page.locator('nz-select[formcontrolname="questiontags"] input').fill('ក្រុមក');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.getByPlaceholder('Enter option text').first().fill('ចម្លើយទីមួយ');
    await page.getByText('Is Correct?').first().click();
    await page.locator('button:has(i[nztype="plus"])').first().click();
    await page.getByPlaceholder('Enter option text').nth(1).fill('ចម្លើយទីពីរ');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page).toHaveURL(/\/question\/index(\?|$)/);
    expect(central.creates).toHaveLength(1);
    const body = central.creates[0];
    expect(body.questionid).toMatch(/^[0-9a-f-]{36}$/);
    expect({ ...body, questionid: 'ID' }).toEqual(EXPECTED_CREATE);
  });

  test('new question: an empty form makes no request and shows what is missing', async ({ page }) => {
    await page.goto('/question/create');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByText('Please select template type!')).toBeVisible();
    await expect(page.getByText('Please enter identifier!')).toBeVisible();
    expect(central.creates).toEqual([]);
    await expect(page).toHaveURL(/\/question\/create$/);
  });

  test('edit question: read, changed in Khmer, Submit makes one update with the old body, then the question list', async ({ page }) => {
    await page.goto('/question/update/q1');
    await expect(page.getByPlaceholder('Enter question identifier')).toHaveValue('សំណួរ-1');
    await expect(page.getByPlaceholder('Enter question', { exact: true })).toHaveValue('តើអ្វីជាមួយ?');
    await expect(page.getByPlaceholder('Enter correct-answer feedback')).toHaveValue('ត្រឹមត្រូវ');
    await page.waitForTimeout(1800);
    await page.getByPlaceholder('Enter question identifier').fill('សំណួរ-១-ថ្មី');
    await page.getByPlaceholder('Enter question', { exact: true }).fill('តើអ្វីជាមួយ ថ្មី?');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page).toHaveURL(/\/question\/index(\?|$)/);
    expect(central.puts).toHaveLength(1);
    expect(central.puts[0]).toEqual(EXPECTED_UPDATE);
  });
});

