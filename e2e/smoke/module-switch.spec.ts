import { Locator, Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * Switching a module (a level) on or off from the Level list, and the lesson list showing a module that is off. Every answer
 * is a mocked route and the signed-in session is a token written into session storage: there is no API, no sign-in and no
 * database here, so it makes nothing anywhere and runs against any stack. The invented central keeps the modules' state, so a
 * switch is seen in the list it reloads.
 *
 * Names are invented: two programmes, "Harbour" (Module A on 1,200 points, Module B on 3,800, Module C off 600: worth 5,000)
 * and "Lantern" (Module X on 2,500, the only one on; Module Y off 1,500).
 */
const ADMIN_ROLE = 'zr5ER4QD';
const CAN_SWITCH = ['view_level', 'update_level', 'delete_level', 'create_level', 'view_level_quiz', 'view_lesson', 'view_curriculum'];
const CANNOT_SWITCH = ['view_level', 'view_level_quiz', 'view_lesson', 'view_curriculum'];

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

type Answer = { status: number; body: unknown | string; contentType?: string };

/** The invented central: the modules, the calls it has had, and what it answers a switch with. */
class Central {
  modules = freshModules();
  lists = 0;
  switches: string[] = [];
  /** When set, answers a switch instead of the default 200 (which also changes the module). */
  answer: ((kind: 'on' | 'off', levelid: string) => Promise<Answer | null> | Answer | null) | null = null;
  unknown: string[] = [];
  /** Modules the list does not hold (another page, or a search) though their points are in the grade's total. */
  hidden = new Set<string>();

  private gradePoints = (gradeid: string) => this.modules.filter((m) => m.gradeid === gradeid && m.levelstatus && !m.isdeleted).reduce((n, m) => n + m.points, 0);

  rows() {
    return this.modules
      .filter((m) => !m.isdeleted && !this.hidden.has(m.levelid))
      .map((m) => {
        const grade = [HARBOUR, LANTERN].find((g) => g.gradeid === m.gradeid)!;
        return { ...m, gradename: grade.gradename, leveldescription: `${m.levelname} description`, gradepoints: this.gradePoints(m.gradeid), quiz_points: 0, passing_points: 0 };
      });
  }

  async handle(route: Route): Promise<void> {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const reply = (a: { status: number; contentType?: string; body: string }) => route.fulfill({ ...a, headers: CORS });
    if (req.method() === 'POST' && path === '/level') {
      this.lists += 1;
      const rows = this.rows();
      return reply(json(200, { error: false, data: { data: rows, total: rows.length, pageindex: 1, pagesize: 100 } }));
    }
    const sw = /^\/level\/(activate|deactivate)\/(.+)$/.exec(path);
    if (req.method() === 'PUT' && sw) {
      const kind = sw[1] === 'activate' ? 'on' : 'off';
      this.switches.push(`${kind}:${sw[2]}`);
      const said = this.answer ? await this.answer(kind, sw[2]) : null;
      if (said) {
        return reply({ status: said.status, contentType: said.contentType ?? 'application/json', body: typeof said.body === 'string' ? said.body : JSON.stringify(said.body) });
      }
      const m = this.modules.find((x) => x.levelid === sw[2]);
      if (m) m.levelstatus = kind === 'on';
      return reply(json(200, { error: false, data: true }));
    }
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

const notices = (page: Page) => page.locator('.ant-notification-notice');
const noticeText = (page: Page) => page.locator('.ant-notification-notice-description');
const rowOf = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
// the button's accessible name says which module it switches
const switchOf = (page: Page, name: string): Locator => rowOf(page, name).getByRole('button', { name: new RegExp(`^Switch (on|off) ${name}$`) });
const popover = (page: Page) => page.locator('.ant-popover:not(.ant-popover-hidden)');
const confirmButton = (page: Page) => popover(page).getByRole('button').nth(1);
const settled = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function openLevelList(page: Page): Promise<void> {
  const listed = page.waitForResponse((r) => r.url() === `${API_URL}/level` && r.request().method() === 'POST');
  await page.goto('/level/index');
  await listed;
  await expect(rowOf(page, 'Module A')).toBeVisible();
}

test.describe('the Level list', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await signedIn(page, central, CAN_SWITCH);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    if (process.env.MS_DEBUG) console.log('unanswered by the invented central:', JSON.stringify(central.unknown));
  });

  test('has a Status column after Order: On for a module that is switched on, Off for one that is not', async ({ page }) => {
    await openLevelList(page);
    const headers = await page.getByRole('columnheader').allInnerTexts();
    expect(headers.map((h) => h.trim()).filter(Boolean)).toEqual(['Level Name', 'Grade', 'Order', 'Status', 'Description', 'Tools']);
    const tag = (name: string) => rowOf(page, name).locator('nz-tag');
    await expect(tag('Module A')).toHaveText('On');
    await expect(tag('Module B')).toHaveText('On');
    await expect(tag('Module C')).toHaveText('Off');
    await expect(tag('Module Y')).toHaveText('Off');
  });

  test('says Switch off on a module that is on and Switch on on one that is off', async ({ page }) => {
    await openLevelList(page);
    await expect(switchOf(page, 'Module B')).toHaveText('Switch off');
    await expect(switchOf(page, 'Module C')).toHaveText('Switch on');
    await expect(switchOf(page, 'Module Y')).toHaveText('Switch on');
  });

  test('a switch off that would leave its grade worth 0 points is disabled, and the row says why in words a screen reader reaches', async ({ page }) => {
    await openLevelList(page);
    const lone = switchOf(page, 'Module X');
    await expect(lone).toBeDisabled();
    const reason = 'Lantern Programme would be worth 0 points with this module off. Switch on another module that has lessons first.';
    await expect(rowOf(page, 'Module X')).toContainText(reason);
    const describedBy = await lone.getAttribute('aria-describedby');
    expect(describedBy, 'the button points at the reason').toBeTruthy();
    await expect(page.locator(`[id="${describedBy}"]`)).toHaveText(reason);
    // the others are not disabled, and only the lone one has a reason
    await expect(switchOf(page, 'Module A')).toBeEnabled();
    await expect(switchOf(page, 'Module B')).toBeEnabled();
    await expect(switchOf(page, 'Module Y')).toBeEnabled();
    await expect(page.locator('.switch-reason')).toHaveCount(1);
  });

  test('the disable follows the numbers, not the rows the list holds: another module on that is not listed still allows a switch off', async ({ page }) => {
    central.hidden.add('m-b'); // Module B is on (3,800 of the 5,000) but not on this page
    await openLevelList(page);
    await expect(rowOf(page, 'Module B')).toHaveCount(0);
    await expect(switchOf(page, 'Module A')).toBeEnabled();
    await expect(switchOf(page, 'Module X')).toBeDisabled();
  });

  test('a module worth 0 points: its switch is allowed and the confirmation says the grade stays worth the same, both ways', async ({ page }) => {
    central.modules.push({ levelid: 'm-w', levelname: 'Module W', levelorder: 4, levelstatus: true, points: 0, gradeid: LANTERN.gradeid });
    central.modules.push({ levelid: 'm-v', levelname: 'Module V', levelorder: 5, levelstatus: false, points: 0, gradeid: LANTERN.gradeid });
    await openLevelList(page);
    await expect(switchOf(page, 'Module W')).toBeEnabled();
    await switchOf(page, 'Module W').click();
    await expect(popover(page)).toContainText("Switch off Module W? After you publish, learners won't see it. Lantern Programme stays worth 2,500 points.");
    await expect(popover(page)).not.toContainText('overall percentage');
    await page.keyboard.press('Escape');
    await expect(popover(page)).toHaveCount(0);
    await switchOf(page, 'Module V').click();
    await expect(popover(page)).toContainText('Switch on Module V? After you publish, learners will see it. Lantern Programme stays worth 2,500 points.');
    await expect(popover(page)).not.toContainText('overall percentage');
  });

  test('the reason goes when another module of the grade is switched on', async ({ page }) => {
    await openLevelList(page);
    await switchOf(page, 'Module Y').click();
    await confirmButton(page).click();
    await expect(rowOf(page, 'Module Y').locator('nz-tag')).toHaveText('On');
    await expect(switchOf(page, 'Module X')).toBeEnabled();
    await expect(page.locator('.switch-reason')).toHaveCount(0);
  });

  test('the confirmation of a switch off gives the numbers: the grade total before and after, and what the percentage is out of', async ({ page }) => {
    await openLevelList(page);
    await switchOf(page, 'Module B').click();
    await expect(popover(page)).toContainText(
      "Switch off Module B? After you publish, learners won't see it. Harbour Programme will be worth 1,200 points instead of 5,000, and learners' overall percentage will be worked out of 1,200.",
    );
    await expect(popover(page).getByRole('button', { name: 'Switch off' })).toBeVisible();
    await expect(popover(page).getByRole('button', { name: 'Cancel' })).toBeVisible();
  });

  test('the confirmation of a switch on gives the numbers too', async ({ page }) => {
    await openLevelList(page);
    await switchOf(page, 'Module C').click();
    await expect(popover(page)).toContainText(
      "Switch on Module C? After you publish, learners will see it. Harbour Programme will be worth 5,600 points instead of 5,000, and learners' overall percentage will be worked out of 5,600.",
    );
    await expect(popover(page).getByRole('button', { name: 'Switch on' })).toBeVisible();
    await expect(popover(page).getByRole('button', { name: 'Cancel' })).toBeVisible();
  });

  test('Cancel changes nothing and sends nothing', async ({ page }) => {
    await openLevelList(page);
    const listsBefore = central.lists;
    await switchOf(page, 'Module B').click();
    await popover(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(popover(page)).toHaveCount(0);
    await settled(page);
    expect(central.switches, 'no switch was sent').toEqual([]);
    expect(central.lists, 'the list was not read again').toBe(listsBefore);
    await expect(rowOf(page, 'Module B').locator('nz-tag')).toHaveText('On');
    await expect(notices(page)).toHaveCount(0);
  });

  test('Escape closes the confirmation and changes nothing and sends nothing', async ({ page }) => {
    await openLevelList(page);
    const listsBefore = central.lists;
    await switchOf(page, 'Module C').click();
    await expect(popover(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popover(page)).toHaveCount(0);
    await settled(page);
    expect(central.switches).toEqual([]);
    expect(central.lists).toBe(listsBefore);
    await expect(rowOf(page, 'Module C').locator('nz-tag')).toHaveText('Off');
    await expect(notices(page)).toHaveCount(0);
  });

  for (const [name, direction, before, after, tag] of [
    ['Module B', 'off', 'Switch off', 'Switch on', 'Off'],
    ['Module C', 'on', 'Switch on', 'Switch off', 'On'],
  ] as const) {
    test(`a 200 for a switch ${direction}: the notice says so and to publish, the list is read again with the new state and focus is on the row's button`, async ({ page }) => {
      await openLevelList(page);
      const listsBefore = central.lists;
      await switchOf(page, name).click();
      await confirmButton(page).click();
      await expect(noticeText(page)).toHaveText(`${name} is switched ${direction}. Publish the curriculum for learners to see the change.`);
      await expect(rowOf(page, name).locator('nz-tag')).toHaveText(tag);
      await expect(switchOf(page, name)).toHaveText(after);
      expect(central.switches).toEqual([`${direction}:${name === 'Module B' ? 'm-b' : 'm-c'}`]);
      expect(central.lists, 'the list was read once more').toBe(listsBefore + 1);
      await expect(switchOf(page, name), `the button that said "${before}" has focus`).toBeFocused();
      // the numbers come from central: the next confirmation is out of the new total
      await switchOf(page, name).click();
      await expect(popover(page)).toContainText(direction === 'off' ? 'Harbour Programme will be worth 5,000 points instead of 1,200' : 'Harbour Programme will be worth 5,000 points instead of 5,600');
    });
  }

  for (const [what, answer] of [
    ['a 200', null],
    ['a 400', { status: 400, body: { error: true, errormessage: "Some of the information isn't valid.", fields: [{ field: 'levelid', message: 'Not now.' }] } }],
  ] as Array<[string, Answer | null]>) {
    test(`focus goes back to the row's button after ${what}, even when it was moved while the request ran`, async ({ page }) => {
      await openLevelList(page);
      let release: (a: Answer | null) => void = () => undefined;
      central.answer = () => new Promise<Answer | null>((resolve) => (release = resolve));
      await switchOf(page, 'Module B').click();
      await confirmButton(page).click();
      await expect.poll(() => central.switches.length).toBe(1);
      // the confirmation is closed and focus is somewhere else when the answer comes
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await expect(switchOf(page, 'Module B')).not.toBeFocused();
      release(answer);
      await expect(notices(page)).toHaveCount(1);
      await expect(switchOf(page, 'Module B')).toBeFocused();
    });
  }

  const refusals: Array<[string, Answer, string]> = [
    [
      'a 400 with the API sentence on the field',
      {
        status: 400,
        body: {
          error: true,
          code: 'INVALID_INPUT',
          data: false,
          errormessage: "Some of the information isn't valid.",
          fields: [{ field: 'levelid', message: 'This is the only module switched on in Harbour Programme. Switch another module on first.' }],
          hint: 'Check the highlighted fields.',
        },
      },
      'This is the only module switched on in Harbour Programme. Switch another module on first.',
    ],
    ['a 503 with the API sentence', { status: 503, body: { error: true, code: 'SERVICE_UNAVAILABLE', data: false, errormessage: 'The service is temporarily unavailable.', hint: 'Try again in a few minutes.' } }, 'The service is temporarily unavailable.'],
    ['a 500 with the API sentence', { status: 500, body: { error: true, data: false, errormessage: 'Something went wrong on our side.', logid: 'E-1A2B3C' } }, 'Something went wrong on our side.'],
    ['a 502 from a proxy with no words of its own', { status: 502, contentType: 'text/html', body: '<html><body>Bad gateway</body></html>' }, 'The module was not switched.'],
  ];
  for (const [what, answer, said] of refusals) {
    test(`${what}: one error notice with the words, the row unchanged, focus back on its button`, async ({ page }) => {
      await openLevelList(page);
      central.answer = async () => answer;
      const listsBefore = central.lists;
      await switchOf(page, 'Module B').click();
      await confirmButton(page).click();
      await expect(noticeText(page)).toHaveText(said);
      await settled(page);
      expect(await notices(page).count(), 'one message, not two').toBe(1);
      await expect(notices(page).locator('.ant-notification-notice-icon-error, [class*="notification-notice-icon-error"]')).toHaveCount(1);
      await expect(rowOf(page, 'Module B').locator('nz-tag')).toHaveText('On');
      await expect(switchOf(page, 'Module B')).toHaveText('Switch off');
      expect(central.modules.find((m) => m.levelid === 'm-b')!.levelstatus).toBe(true);
      expect(central.lists, 'the list was not read again').toBe(listsBefore);
      await expect(switchOf(page, 'Module B')).toBeFocused();
    });
  }

  test('an error notice stays until it is closed', async ({ page }) => {
    await openLevelList(page);
    central.answer = async () => ({ status: 400, body: { error: true, errormessage: "Some of the information isn't valid.", fields: [{ field: 'levelid', message: 'Not now.' }] } });
    await switchOf(page, 'Module B').click();
    await confirmButton(page).click();
    await expect(noticeText(page)).toHaveText('Not now.');
    await page.waitForTimeout(6500); // longer than the 4.5 seconds a notice lasts by default
    await expect(noticeText(page)).toHaveText('Not now.');
    await page.locator('.ant-notification-notice-close').click();
    await expect(notices(page)).toHaveCount(0);
  });

  test('a second click while the request is running does nothing: no second confirmation, no second request', async ({ page }) => {
    await openLevelList(page);
    let release: (a: Answer | null) => void = () => undefined;
    const held = new Promise<Answer | null>((resolve) => (release = resolve));
    central.answer = () => held;
    await switchOf(page, 'Module B').click();
    await confirmButton(page).click();
    await expect.poll(() => central.switches.length).toBe(1);
    await switchOf(page, 'Module B').click();
    await settled(page);
    await expect(popover(page)).toHaveCount(0);
    expect(central.switches, 'one request').toEqual(['off:m-b']);
    release(null);
    await expect(noticeText(page)).toHaveText('Module B is switched off. Publish the curriculum for learners to see the change.');
    expect(central.switches).toEqual(['off:m-b']);
  });
});

test.describe('an account without update_level', () => {
  test('sees the Status column and no switch', async ({ page }) => {
    const central = new Central();
    await signedIn(page, central, CANNOT_SWITCH);
    await openLevelList(page);
    await expect(rowOf(page, 'Module C').locator('nz-tag')).toHaveText('Off');
    await expect(page.getByRole('button', { name: /^Switch (on|off)/ })).toHaveCount(0);
    await expect(page.locator('.switch-reason')).toHaveCount(0);
    expect(central.switches).toEqual([]);
  });
});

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
