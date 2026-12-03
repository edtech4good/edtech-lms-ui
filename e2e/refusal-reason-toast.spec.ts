import { BrowserContext, Page, Route, expect, test } from '@playwright/test';
import { API_URL, BASE_URL } from './fixtures/env';

/**
 * A refused change says why. Central answers it with a 400 whose top-level message is the generic "Some of the information
 * isn't valid." and puts the real sentence on `fields[].message`; the error interceptor now shows those sentences. Every
 * answer here is a mocked route and the sign-in is a token written to the session (no server is asked, nothing leaves the
 * machine: any other host is refused). The questions list's Delete is the call that does not opt out; the classes list's
 * Delete opts out and says the refusal itself, so it shows it once.
 *
 * The session keys and API host are those of the build served on E2E_BASE_URL (E2E_API_URL, and E2E_ACCESS_KEYS as
 * "algKey,payloadKey,hashKey"; a local build's are the defaults).
 */
const ACCESS_KEYS = (process.env.E2E_ACCESS_KEYS ?? 'lms_access_alg,lms_access_payload,lms_access_hash').split(',');
const PERMISSIONS = ['delete_question', 'update_question', 'delete_standard', 'view_standard', 'view_school'];
const ADMIN_ROLE = 'zr5ER4QD';
const GENERIC = "Some of the information isn't valid.";

const QUESTION = { questionid: 'q-1', questionidentifier: 'Sample question', questionstatus: true, questiontags: [], templatetypeid: 1 };
const CLASS = { standardid: 'class-1', standardname: 'Class 1A', school: { schoolname: 'North Valley School' } };

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function sessionToken(): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const claims = { lmsuserid: 'staff-1', lmsuserrole: ADMIN_ROLE, firstname: 'Test', lastname: 'Admin', permissions: PERMISSIONS, isplatform: false, organisationid: 'org-1', exp, iat: exp - 10 };
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}.c2ln`;
}

const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const invalid = (fields: unknown, over: Record<string, unknown> = {}) =>
  json(400, { error: true, code: 'INVALID_INPUT', errormessage: GENERIC, hint: 'Check the highlighted fields.', fields, ...over });

const toasts = (page: Page) => page.locator('.ant-notification-notice');
const texts = (page: Page) => page.locator('.ant-notification-notice-description');
/** Two animation frames: whatever a failed request was going to put on screen has been put there. */
const settled = (page: Page) =>
  page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

interface Mock {
  /** What the next DELETE answers. */
  deleteAnswer: ReturnType<typeof json>;
  deletes: string[];
  unmocked: string[];
}

async function route(r: Route, mock: Mock): Promise<void> {
  const request = r.request();
  const path = new URL(request.url()).pathname.replace(/^\//, '');
  const method = request.method();
  if (method === 'OPTIONS') return r.fulfill({ status: 204 });
  if (method === 'POST' && path === 'question') return r.fulfill(json(200, { data: { data: [QUESTION], total: 1 } }));
  if (method === 'POST' && path === 'questiontag') return r.fulfill(json(200, { data: { data: [], total: 0 } }));
  if (method === 'POST' && path === 'standard') return r.fulfill(json(200, { data: { data: [CLASS], total: 1 } }));
  if (method === 'DELETE' && /^(question|standard)\//.test(path)) {
    mock.deletes.push(path);
    return r.fulfill(mock.deleteAnswer);
  }
  mock.unmocked.push(`${method} ${path}`);
  return r.fulfill(json(200, { data: [] }));
}

async function open(context: BrowserContext, mock: Mock, path: string, row: string): Promise<Page> {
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
    (r) => r.abort(),
  );
  await context.route(`${API_URL}/**`, (r) => route(r, mock));
  const page = await context.newPage();
  await page.goto(path);
  await expect(page.getByRole('row').filter({ hasText: row })).toBeVisible();
  return page;
}

/** Delete the only row of the questions list, which answers `answer`. */
async function deleteQuestion(context: BrowserContext, answer: ReturnType<typeof json>): Promise<{ page: Page; mock: Mock }> {
  const mock: Mock = { deleteAnswer: answer, deletes: [], unmocked: [] };
  const page = await open(context, mock, '/question/index', QUESTION.questionidentifier);
  await page.getByRole('row').filter({ hasText: QUESTION.questionidentifier }).getByText('Delete').click();
  const gone = page.waitForResponse((r) => r.url().includes('/question/q-1') && r.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'OK' }).click();
  await gone;
  return { page, mock };
}

/** The notice says exactly `said` (as text), once. */
async function expectOneNotice(page: Page, said: string): Promise<void> {
  await expect(texts(page)).toHaveText(said);
  await settled(page);
  expect(await toasts(page).count(), 'one message, not two').toBe(1);
  await expect(texts(page)).toHaveText(said);
}

test.describe('a refused change says why', () => {
  test('the sentence on the field replaces the generic line, once', async ({ context }) => {
    const sentence = 'This question is used in the quiz of Reading Basics. Remove it there first.';
    const { page, mock } = await deleteQuestion(context, invalid([{ field: 'questionid', message: sentence }]));
    await expectOneNotice(page, sentence);
    expect(await page.locator('.ant-notification-notice-description', { hasText: GENERIC }).count()).toBe(0);
    expect(mock.deletes).toEqual(['question/q-1']);
  });

  test('a Khmer name is shown as typed', async ({ context }) => {
    const sentence = 'សំណួរ «សុខា ចាន់» ត្រូវបានប្រើក្នុងកម្រងសំណួរ។ សូមដកវាចេញជាមុនសិន។';
    const { page } = await deleteQuestion(context, invalid([{ field: 'questionid', message: sentence }]));
    await expectOneNotice(page, sentence);
  });

  test('a name with markup and an ampersand is text, and makes no element', async ({ context }) => {
    const sentence = 'Remove "<b>bold</b> & A < C" from the quiz of <img src=x onerror=alert(1)> first.';
    const { page } = await deleteQuestion(context, invalid([{ field: 'questionid', message: sentence }]));
    await expectOneNotice(page, sentence);
    expect(await page.locator('.ant-notification-notice-description b, .ant-notification-notice-description img').count(), 'no element from the text').toBe(0);
  });

  test('two messages are both said, in one notice', async ({ context }) => {
    const { page } = await deleteQuestion(context, invalid([{ field: 'a', message: 'First reason.' }, { field: 'b', message: 'Second reason.' }]));
    await expectOneNotice(page, 'First reason. Second reason.');
  });

  test('five messages: three, then "(and 2 more)"', async ({ context }) => {
    const fields = ['One.', 'Two.', 'Three.', 'Four.', 'Five.'].map((message, i) => ({ field: `f${i}`, message }));
    const { page } = await deleteQuestion(context, invalid(fields));
    await expectOneNotice(page, 'One. Two. Three. (and 2 more)');
  });

  test('a message that quotes the value that was sent is never shown', async ({ context }) => {
    const { page } = await deleteQuestion(
      context,
      invalid([{ field: 'p', message: 'Password with value "hunter22x" fails to match the required pattern: /^[a-z]+$/' }, { field: 'q', message: 'Use another name.' }]),
    );
    await expectOneNotice(page, 'Use another name.');
    expect(await page.content()).not.toContain('hunter22x');
  });

  test('a generic 400 without fields keeps the generic line', async ({ context }) => {
    const { page } = await deleteQuestion(context, invalid(undefined));
    await expectOneNotice(page, GENERIC);
  });

  test('a 400 with its own message shows that message, not the fields', async ({ context }) => {
    const { page } = await deleteQuestion(context, invalid([{ field: 'x', message: 'Hidden reason.' }], { errormessage: 'That question is locked.' }));
    await expectOneNotice(page, 'That question is locked.');
  });

  test('the API\'s own message is text too: markup and an ampersand make no element', async ({ context }) => {
    const said = 'Publish <b>Reading & Maths</b> first.';
    const { page } = await deleteQuestion(context, invalid([{ field: 'x', message: 'Hidden.' }], { errormessage: said }));
    await expectOneNotice(page, said);
    expect(await page.locator('.ant-notification-notice-description b').count(), 'no element from the text').toBe(0);
  });

  test('a malformed body does not throw and still says something', async ({ context }) => {
    for (const body of ['null', '"<html>Bad request</html>"', '[]']) {
      const { page } = await deleteQuestion(context, { status: 400, contentType: 'application/json', body });
      await expectOneNotice(page, GENERIC);
      await page.close();
    }
  });

  test('a caller that opts out (the class delete) shows its own sentence once, not the interceptor\'s as well', async ({ context }) => {
    const sentence = "That class has 3 learners and can't be deleted. Move or remove them first.";
    const mock: Mock = { deleteAnswer: invalid([{ field: 'standardid', message: sentence }]), deletes: [], unmocked: [] };
    const page = await open(context, mock, '/standard/index', CLASS.standardname);
    await page.getByRole('row').filter({ hasText: CLASS.standardname }).getByText('Delete').click();
    const gone = page.waitForResponse((r) => r.url().includes('/standard/class-1') && r.request().method() === 'DELETE');
    await page.getByRole('button', { name: 'OK' }).click();
    await gone;
    await expectOneNotice(page, sentence);
  });
});
