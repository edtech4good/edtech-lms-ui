import { Page, expect, test } from '@playwright/test';
import { loginViaUi } from '../fixtures/auth';
import { API_URL } from '../fixtures/env';

/**
 * A new module (a "level" in the admin's words) is made with a quiz worth 100 points and 0 points to unlock the next
 * one. The points inputs on the form are switched off, so the form's own defaults are what the API receives; with
 * 0 quiz points the module's quiz would earn a learner nothing.
 *
 * Every answer here is a mocked route, sign-in included (a made-up token the app only decodes), so this needs no API.
 * The POST body is what is asserted.
 */
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** An unsigned token the app decodes and does not verify: a Super Admin, valid for a day. */
const TOKEN = [
  b64({ alg: 'none', typ: 'JWT' }),
  b64({
    lmsuserid: '00000000-0000-4000-8000-000000000001',
    lmsusername: 'mock@example.com',
    firstname: 'Mock',
    lmsuserrole: 'Mapyr2Pw',
    permissions: [],
    exp: Math.floor(Date.now() / 1000) + 86_400,
  }),
  'mock',
].join('.');

const GRADE = { gradeid: '00000000-0000-4000-8000-0000000000a1', gradename: 'Mock grade', curriculumname: 'Mock curriculum' };

test('a new module is sent with 100 quiz points and 0 unlocking points', async ({ page }: { page: Page }) => {
  // Anything not answered below gets an empty, successful answer, so no screen waits on a server that is not there.
  await page.route(`${API_URL}/**`, (route) => route.fulfill(json(200, { error: false, data: { data: [], total: 0 } })));
  await page.route(`${API_URL}/auth/login`, (route) =>
    route.fulfill(json(200, { error: false, data: { accessToken: TOKEN, refreshToken: TOKEN } })),
  );
  await page.route(`${API_URL}/grade`, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill(json(200, { error: false, data: { data: [GRADE], total: 1, pageindex: 1, pagesize: 200 } }))
      : route.fallback(),
  );
  let sent: Record<string, unknown> | null = null;
  await page.route(`${API_URL}/level/create`, (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill(json(200, { error: false, data: { levelid: '00000000-0000-4000-8000-0000000000b1' } }));
  });

  await loginViaUi(page);
  await page.goto('/level/create');
  await page.locator('nz-select').click();
  await page.getByText('Mock grade (Mock curriculum)').click();
  await page.getByPlaceholder('Enter level name').fill('Mock module');
  await page.getByPlaceholder('Enter level order').fill('1');
  const posted = page.waitForRequest((r) => r.url().endsWith('/level/create') && r.method() === 'POST');
  await page.getByRole('button', { name: 'Submit' }).click();
  await posted;

  expect(sent, 'the create request was sent').not.toBeNull();
  expect(sent).toMatchObject({ levelname: 'Mock module', levelorder: 1, quiz_points: 100, passing_points: 0 });
});
