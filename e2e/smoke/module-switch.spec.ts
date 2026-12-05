import { Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The lesson list showing a module that is off or deleted. Every answer is a mocked route and the signed-in session is a token
 * written into session storage: there is no API, no sign-in and no database here, so it makes nothing anywhere and runs against
 * any stack. (The Level list and its switch are retired; a module's switch is in the workspace's module card, specs in
 * curriculum-workspace-nodes.spec.ts, and its rule in module-switch-logic.spec.ts.)
 *
 * Names are invented: two programmes, "Harbour" (Module A on 1,200 points, Module B on 3,800, Module C off 600: worth 5,000)
 * and "Lantern" (Module X on 2,500, the only one on; Module Y off 1,500).
 */
const ADMIN_ROLE = 'zr5ER4QD';
const CAN_SWITCH = ['view_level', 'update_level', 'delete_level', 'create_level', 'view_level_quiz', 'view_lesson', 'view_curriculum'];

interface Mod {
  levelid: string;
  levelname: string;
  levelorder: number;
  levelstatus: boolean;
  points: number;
  gradeid: string;
  isdeleted?: boolean;
}
interface Prog {
  gradeid: string;
  gradename: string;
}
const HARBOUR: Prog = { gradeid: 'g-harbour', gradename: 'Harbour Programme' };
const LANTERN: Prog = { gradeid: 'g-lantern', gradename: 'Lantern Programme' };
const freshModules = (): Mod[] => [
  { levelid: 'm-a', levelname: 'Module A', levelorder: 1, levelstatus: true, points: 1200, gradeid: HARBOUR.gradeid },
  { levelid: 'm-b', levelname: 'Module B', levelorder: 2, levelstatus: true, points: 3800, gradeid: HARBOUR.gradeid },
  { levelid: 'm-c', levelname: 'Module C', levelorder: 3, levelstatus: false, points: 600, gradeid: HARBOUR.gradeid },
  { levelid: 'm-x', levelname: 'Module X', levelorder: 1, levelstatus: true, points: 2500, gradeid: LANTERN.gradeid },
  { levelid: 'm-y', levelname: 'Module Y', levelorder: 2, levelstatus: false, points: 1500, gradeid: LANTERN.gradeid },
];

const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

/** The invented central: the modules and lessons the map holds. */
class Central {
  modules = freshModules();
  unknown: string[] = [];

  async handle(route: Route): Promise<void> {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const reply = (a: { status: number; contentType?: string; body: string }) => route.fulfill({ ...a, headers: CORS });
    if (req.method() === 'GET' && path === '/curriculum/map') {
      return reply(json(200, { error: false, data: this.map() }));
    }
    this.unknown.push(`${req.method()} ${path}`);
    return reply(json(200, { error: false, data: [] }));
  }

  /** What the lesson list reads: every module (deleted and off ones included), every lesson. */
  lessons: Array<{ lessonid: string; lessonname: string; levelid: string; isdeleted: boolean }> = [];
  map() {
    return {
      curriculums: [{ curriculumid: 'c-1', curriculumname: 'Seaside Curriculum', curriculumstatus: true, isdeleted: false }],
      grades: [HARBOUR, LANTERN].map((g) => ({ ...g, curriculumid: 'c-1', gradestatus: true, isdeleted: false })),
      levels: this.modules.map((m) => ({ ...m, isdeleted: m.isdeleted ?? false })),
      lessons: this.lessons.map((l, i) => ({ ...l, lessonstatus: true, lessonorder: i + 1, lessondescription: '', brick_points: 0, total_points: 10 })),
      lessonquizzes: [],
      lessonpractices: [],
    };
  }
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function sessionToken(permissions: string[]): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    lmsuserid: 'u-1',
    lmsusername: 'author@example.com',
    firstname: 'Ana',
    lastname: 'Author',
    lmsuserrole: ADMIN_ROLE,
    permissions,
    organisationid: 'o-1',
    isplatform: false,
    iat: now,
    exp: now + 3600,
  };
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature`;
}

/** A page signed in with `permissions` (a token in session storage) and every API call answered by `central`. */
async function signedIn(page: Page, central: Central, permissions: string[]): Promise<void> {
  const [alg, payload, hash] = sessionToken(permissions).split('.');
  await page.addInitScript(
    ([a, p, h]) => {
      sessionStorage.setItem('lms_access_alg', a);
      sessionStorage.setItem('lms_access_payload', p);
      sessionStorage.setItem('lms_access_hash', h);
      sessionStorage.setItem('lms_refresh_alg', a);
      sessionStorage.setItem('lms_refresh_payload', p);
      sessionStorage.setItem('lms_refresh_hash', h);
    },
    [alg, payload, hash],
  );
  await page.route(`${API_URL}/**`, (route) => central.handle(route));
}

test.describe('the lesson list', () => {
  test('lists the lessons of a module that is off (Off) and of one that was deleted (Module deleted), hides deleted lessons, and keeps a deleted module out of the Level filter', async ({ page }) => {
    const central = new Central();
    central.modules.push({ levelid: 'm-z', levelname: 'Module Z', levelorder: 4, levelstatus: true, points: 90, gradeid: HARBOUR.gradeid, isdeleted: true });
    central.lessons = [
      { lessonid: 'ls-1', lessonname: 'Lesson on tides', levelid: 'm-a', isdeleted: false },
      { lessonid: 'ls-2', lessonname: 'Lesson on knots', levelid: 'm-c', isdeleted: false },
      { lessonid: 'ls-3', lessonname: 'Deleted lesson on sails', levelid: 'm-c', isdeleted: true },
      { lessonid: 'ls-4', lessonname: 'Lesson of a deleted module', levelid: 'm-z', isdeleted: false },
      { lessonid: 'ls-5', lessonname: 'Lesson of a module the map lacks', levelid: 'm-gone', isdeleted: false },
    ];
    await signedIn(page, central, CAN_SWITCH);
    await page.goto('/lesson/index');
    const lesson = (name: string) => page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
    await expect(lesson('Lesson on tides')).toBeVisible();
    await expect(lesson('Lesson on knots')).toBeVisible();
    await expect(lesson('Lesson on knots').getByText('Off', { exact: true })).toBeVisible();
    await expect(lesson('Lesson on tides').getByText('Off', { exact: true })).toHaveCount(0);
    await expect(lesson('Lesson on tides').getByText('Module deleted', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Deleted lesson on sails')).toHaveCount(0);
    // a lesson of a deleted module is still listed, tagged beside the module's name
    await expect(lesson('Lesson of a deleted module')).toBeVisible();
    await expect(lesson('Lesson of a deleted module').getByText('Module deleted', { exact: true })).toBeVisible();
    await expect(lesson('Lesson of a deleted module').getByText('Off', { exact: true })).toHaveCount(0);
    // a lesson whose module the map does not hold does not break the list
    await expect(lesson('Lesson of a module the map lacks')).toBeVisible();
    await expect(lesson('Lesson of a module the map lacks').getByText('Module deleted', { exact: true })).toBeVisible();
    // the Level filter offers the module that is off, and not the deleted one
    await page.getByRole('columnheader', { name: 'Level' }).locator('nz-filter-trigger').click();
    const options = page.locator('.ant-table-filter-dropdown');
    await expect(options.getByText('Module C', { exact: false })).toBeVisible();
    await expect(options.getByText('Module A', { exact: false })).toBeVisible();
    await expect(options.getByText('Module Z', { exact: false })).toHaveCount(0);
  });
});
