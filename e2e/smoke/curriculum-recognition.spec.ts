import { BrowserContext, Page, Route, expect, test } from '@playwright/test';
import { API_URL, BASE_URL } from '../fixtures/env';

/**
 * The Recognition section of the curriculum settings card (in the workspace) and the organisation defaults a new curriculum
 * takes, in a browser, with every answer from the API mocked (none is real, so it runs against any build served on E2E_BASE_URL;
 * E2E_ACCESS_KEYS is "algKey,payloadKey,hashKey" as in notice-placement.spec.ts). Any other host is refused. The rules themselves
 * are unit-tested in curriculum-recognition-logic.spec.ts.
 *
 *  a. the card shows the stored values; changing Level to Certificate sends levelrecognition 'certificate' only (PATCH) and shows the extra line;
 *  b. the Grade and Curriculum selects never offer Award;
 *  c. the new-curriculum form asks nothing about recognition and sends the organisation preset's defaults (company: award / none /
 *     certificate; a school network: award / certificate / none); with no organisation to read, it sends none;
 *  d. a 400 on graderecognition is the API's reason in one notice, and the card stays.
 *
 * The answers are what central answers: the organisation read `GET organisation/mine` is { data: { organisationpreset, ... } },
 * a 400 is { error, code: 'INVALID_INPUT', errormessage, hint, fields: [{ field, message }] }, a taken name is a 409.
 */
const ACCESS_KEYS = (process.env.E2E_ACCESS_KEYS ?? 'lms_access_alg,lms_access_payload,lms_access_hash').split(',');
const PERMISSIONS = ['view_curriculum', 'create_curriculum', 'update_curriculum'];
const CUR = 'cur-1';
const GRADE_REFUSED = 'Graderecognition must be one of the allowed values.';

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function sessionToken(): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ lmsuserid: 'staff-1', lmsuserrole: 'zr5ER4QD', firstname: 'Test', lastname: 'Admin', permissions: PERMISSIONS, isplatform: false, organisationid: 'org-1', exp, iat: exp - 10 })}.c2ln`;
}
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

interface Call {
  method: string;
  path: string;
  body: any;
}
interface Mock {
  calls: Call[];
  /** What GET organisation/mine answers: a preset, or null (a platform account acting in none). */
  preset: string | null;
  /** What the curriculum read carries besides its name. */
  stored: Record<string, unknown>;
  /** What the save (POST create / PATCH :id) answers. */
  save: (call: Call) => ReturnType<typeof json>;
}
const newMock = (over: Partial<Mock> = {}): Mock => ({
  calls: [],
  preset: 'schoolnetwork',
  stored: { levelrecognition: 'award', graderecognition: 'certificate', curriculumrecognition: 'none' },
  save: () => json(200, { error: false, data: true }),
  ...over,
});

async function open(context: BrowserContext, mock: Mock): Promise<void> {
  await context.addInitScript(
    ({ keys, token }) => {
      const [alg, payload, hash] = token.split('.');
      if (!sessionStorage.getItem(keys[0])) {
        sessionStorage.setItem(keys[0], alg);
        sessionStorage.setItem(keys[1], payload);
        sessionStorage.setItem(keys[2], hash);
      }
    },
    { keys: ACCESS_KEYS, token: sessionToken() },
  );
  await context.route(
    (url) => url.origin !== new URL(BASE_URL).origin && url.origin !== new URL(API_URL).origin,
    (route) => route.abort(),
  );
  await context.route(`${API_URL}/**`, async (route: Route) => {
    const request = route.request();
    const path = decodeURIComponent(new URL(request.url()).pathname).replace(/^\//, '');
    const method = request.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204 });
    if (path === 'curriculum/create' || (method === 'PATCH' && path === `curriculum/${CUR}`)) {
      const call = { method, path, body: request.postDataJSON() };
      mock.calls.push(call);
      return route.fulfill(mock.save(call));
    }
    if (method === 'GET' && path === 'organisation/mine') {
      return route.fulfill(json(200, { error: false, data: mock.preset ? { organisationid: 'org-1', organisationname: 'Test Org', organisationpreset: mock.preset } : null }));
    }
    if (method === 'GET' && path === `curriculum/tree/${CUR}`) {
      return route.fulfill(json(200, { error: false, data: [{ curriculumid: CUR, curriculumname: 'Sustainable Design', curriculumdescription: 'About design', curriculumstatus: true, isdeleted: false, state: 'never', publicationstatus: 'never', publishedat: null, labels: {}, grades: [] }] }));
    }
    if (method === 'GET' && path === `curriculum/${CUR}`) {
      return route.fulfill(
        json(200, {
          error: false,
          data: { curriculumid: CUR, curriculumname: 'Sustainable Design', curriculumdescription: 'About design', countryid: ['c-1'], subjectid: 's-1', organisationid: 'org-1', ...mock.stored },
        }),
      );
    }
    if (method === 'POST' && path === 'country') return route.fulfill(json(200, { data: { data: [{ countryid: 'c-1', countryname: 'Testland' }] } }));
    if (method === 'POST' && path === 'subject') return route.fulfill(json(200, { data: { data: [{ subjectid: 's-1', subjectname: 'Design' }] } }));
    if (method === 'GET' && path === `curriculum/publication/${CUR}`) {
      return route.fulfill(json(200, { data: { curriculumid: CUR, publicationid: null, publicationstatus: 'never', publishedat: null, changedsincepublish: false, problem: null, pending: null, latest: null, translationcoverage: null } }));
    }
    return route.fulfill(json(200, { data: [] }));
  });
}

async function openPage(context: BrowserContext, mock: Mock, url: string): Promise<Page> {
  await open(context, mock);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(url);
  if (url.includes('/curriculum/workspace/')) await expect(page.getByTestId('recognition-section')).toBeVisible();
  else await expect(page.getByRole('button', { name: 'Create', exact: true })).toBeVisible();
  return page;
}

/** The text a select shows as its value (or its placeholder when none is chosen). */
const shown = (page: Page, field: string) => page.getByTestId(`recognition-${field}`).locator('nz-select-item, nz-select-placeholder');

/** Opens a select and lists the options it offers. */
async function offered(page: Page, field: string): Promise<string[]> {
  await page.getByTestId(`recognition-${field}`).click();
  const options = page.locator('.ant-select-dropdown:visible .ant-select-item-option');
  await expect(options.first()).toBeVisible();
  const texts = await options.allTextContents();
  await page.keyboard.press('Escape');
  return texts.map((t) => t.trim());
}

async function choose(page: Page, field: string, label: string): Promise<void> {
  await page.getByTestId(`recognition-${field}`).click();
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option', { hasText: label }).click();
}

/** Fills the new-curriculum form: name, the first subject, the first country. */
async function fillNew(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByTestId('new-curriculum')).toBeVisible();
  await expect(page.getByTestId('new-name')).toBeFocused(); // the focus trap has settled
  await page.getByTestId('new-name').fill(name);
  await page.getByTestId('subject-input').click();
  await page.getByTestId('subject-option').first().click();
  await page.getByTestId('country-option').first().locator('input').check();
}

/** A pause: whatever a request that was never going to be made would have caused has happened. */
const fence = (page: Page) => page.evaluate(() => new Promise<void>((done) => setTimeout(done, 600)));

const WORKSPACE = `/curriculum/workspace/${CUR}`;
const saveButton = (page: Page) => page.getByTestId('settings-save');

test.describe('the settings card', () => {
  test('a. shows the stored values; Level to Certificate sends only that tier and shows the extra line', async ({ context }) => {
    const mock = newMock({ stored: { levelrecognition: 'award', graderecognition: 'none', curriculumrecognition: 'certificate' } });
    const page = await openPage(context, mock, WORKSPACE);
    await expect(shown(page, 'levelrecognition')).toHaveText('Award');
    await expect(shown(page, 'graderecognition')).toHaveText('Nothing');
    await expect(shown(page, 'curriculumrecognition')).toHaveText('Certificate');
    await expect(page.getByTestId('recognition-level-certificate')).toHaveCount(0);
    await expect(page.getByTestId('recognition-help')).toHaveText('Learners see a change after this curriculum is published again.');
    await expect(page.getByTestId('recognition-help-awards')).toHaveText('Switching awards off keeps the awards learners already earned.');

    await choose(page, 'levelrecognition', 'Certificate');
    await expect(shown(page, 'levelrecognition')).toHaveText('Certificate');
    await expect(page.getByTestId('recognition-level-certificate')).toHaveText('No awards are given for this level. Staff issue certificates on the Certificates page.');

    await saveButton(page).click();
    await expect.poll(() => mock.calls.length).toBe(1);
    expect(mock.calls[0].method).toBe('PATCH');
    expect(mock.calls[0].body).toEqual({ levelrecognition: 'certificate' });
  });

  test('an untouched card has nothing to send: Save is disabled and no request goes', async ({ context }) => {
    const mock = newMock();
    const page = await openPage(context, mock, WORKSPACE);
    await expect(shown(page, 'graderecognition')).toHaveText('Certificate');
    await expect(saveButton(page)).toBeDisabled();
    await fence(page);
    expect(mock.calls).toHaveLength(0);
  });

  test('b. Level offers Nothing, Award, Certificate; Grade and Curriculum never offer Award', async ({ context }) => {
    const page = await openPage(context, newMock(), WORKSPACE);
    await expect(shown(page, 'levelrecognition')).toHaveText('Award');
    expect(await offered(page, 'levelrecognition')).toEqual(['Nothing', 'Award', 'Certificate']);
    expect(await offered(page, 'graderecognition')).toEqual(['Nothing', 'Certificate']);
    expect(await offered(page, 'curriculumrecognition')).toEqual(['Nothing', 'Certificate']);
  });

  test('d. a 400 on graderecognition is the API\'s reason in one notice, and the card stays as it was', async ({ context }) => {
    const body = {
      error: true, data: false, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", hint: 'Check the highlighted fields.',
      fields: [{ field: 'graderecognition', message: GRADE_REFUSED }],
    };
    const mock = newMock({ save: () => json(400, body) });
    const page = await openPage(context, mock, WORKSPACE);
    await choose(page, 'graderecognition', 'Nothing');
    await saveButton(page).click();
    const toast = page.locator('.ant-notification-notice');
    await expect(toast).toHaveCount(1);
    await expect(toast.locator('.ant-notification-notice-description')).toHaveText(GRADE_REFUSED);
    await fence(page);
    expect(await toast.count(), 'one notice, not two').toBe(1);
    expect(new URL(page.url()).pathname, 'still in the workspace').toBe(WORKSPACE);
    await expect(shown(page, 'graderecognition')).toHaveText('Nothing');
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0].body).toEqual({ graderecognition: 'none' });
  });
});

test.describe('a duplicate name', () => {
  test('a 409 on save is one notice with the API sentence, titled Error, and the card stays', async ({ context }) => {
    const body = { error: true, data: false, code: 'ALREADY_EXISTS', errormessage: 'That curriculum already exists.' };
    const mock = newMock({ save: () => json(409, body) });
    const page = await openPage(context, mock, WORKSPACE);
    await page.getByTestId('settings-name').fill('Another Name');
    await saveButton(page).click();
    const toast = page.locator('.ant-notification-notice');
    await expect(toast).toHaveCount(1);
    await expect(toast.locator('.ant-notification-notice-message')).toHaveText('Error');
    await expect(toast.locator('.ant-notification-notice-description')).toHaveText('That curriculum already exists.');
    expect(new URL(page.url()).pathname).toBe(WORKSPACE);
  });
});

test.describe('add', () => {
  test('c. under a company organisation a new curriculum sends award / none / certificate, and the form does not ask', async ({ context }) => {
    const mock = newMock({ preset: 'company' });
    const page = await openPage(context, mock, '/curriculum/index');
    await fillNew(page, 'Workplace Skills');
    await expect(page.getByTestId('recognition-section')).toHaveCount(0);
    await page.getByTestId('new-curriculum-create').click();
    await expect.poll(() => mock.calls.length).toBe(1);
    expect(mock.calls[0].path).toBe('curriculum/create');
    expect(mock.calls[0].body).toMatchObject({ levelrecognition: 'award', graderecognition: 'none', curriculumrecognition: 'certificate' });
  });

  test('c. under a school network a new curriculum sends award / certificate / none', async ({ context }) => {
    const mock = newMock({ preset: 'schoolnetwork' });
    const page = await openPage(context, mock, '/curriculum/index');
    await fillNew(page, 'Workplace Skills');
    await page.getByTestId('new-curriculum-create').click();
    await expect.poll(() => mock.calls.length).toBe(1);
    expect(mock.calls[0].body).toMatchObject({ levelrecognition: 'award', graderecognition: 'certificate', curriculumrecognition: 'none' });
  });

  test('with no organisation to read, no recognition is sent', async ({ context }) => {
    const mock = newMock({ preset: null });
    const page = await openPage(context, mock, '/curriculum/index');
    await fillNew(page, 'Workplace Skills');
    await page.getByTestId('new-curriculum-create').click();
    await expect.poll(() => mock.calls.length).toBe(1);
    expect(Object.keys(mock.calls[0].body).sort()).toEqual(['countryid', 'curriculumdescription', 'curriculumname', 'subjectid']);
  });
});
