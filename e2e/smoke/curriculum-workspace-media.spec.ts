import { mkdirSync } from 'node:fs';
import { Locator, Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The Curricula workspace, slice 3c: the lesson page's Learning and Teacher plan sections are edited in place (rows with a drag
 * handle, a switch and a remove; "+ Add media" and its picker; reorder by mouse and keyboard), and the old Learning and Teacher
 * plan screens are retired. Every answer is a mocked route and the session is a token written into session storage: no API, no
 * sign-in, no database. Names are invented, in Khmer.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const READ = ['view_curriculum', 'view_lesson', 'view_level', 'view_grade', 'view_level_quiz', 'view_lessonlearning'];
const EDIT = ['update_curriculum', 'update_lesson', 'delete_lesson', 'publish_curriculum', 'update_level', 'update_grade', 'create_lessonlearning', 'update_lessonlearning', 'delete_lessonlearning', 'create_document'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.SHOTS_DIR ?? '';

const CUR = 'ការថែទាំអតិថិជន';
const L1 = 'មេរៀនទីមួយ';
const V1 = 'វីដេអូទីមួយ';
const V2 = 'វីដេអូទីពីរ';
const V3 = 'វីដេអូទីបី';
const V4 = 'វីដេអូទីបួន';
const PDF1 = 'សន្លឹកការងារ';
const IMG1 = 'រូបភាពគំរូ';
const N1 = 'មេរៀនរូបភាព';

interface Doc {
  organisationid?: string;
  documentid: string;
  documentname: string;
  documenttitle: string | null;
  documenttypeid: number;
}
const doc = (id: string, title: string | null, name: string, type: number): Doc => ({ organisationid: 'o-1', documentid: id, documentname: name, documenttitle: title, documenttypeid: type });
const LIBRARY: Doc[] = [doc('d1', V1, 'v1.mp4', 2), doc('d2', V2, 'v2.mp4', 2), doc('d3', V3, 'v3.mp4', 2), doc('d4', V4, 'v4.mp4', 2), doc('d5', PDF1, 'sheet.pdf', 5), doc('d6', IMG1, 'pic.png', 6)];

interface LRow { id: string; name: string; status: boolean; order: number; doc: Doc; points: number }
interface Call { method: string; path: string; body: any }
type Answer = { status: number; body: unknown } | null;

const tree = () => ({
  curriculumid: 'c-school', curriculumname: CUR, curriculumdescription: 'ជំនាញមូលដ្ឋាន', curriculumstatus: true, isdeleted: false, organisationid: 'o-1', state: 'changed', publicationstatus: 'published', publishedat: '2026-10-14T12:00:00.000Z',
  labels: { hideSingleItemTiers: false, labelsresolved: { lesson: { en: { one: 'Lesson', other: 'Lessons' } }, level: { en: { one: 'Module', other: 'Modules' } }, grade: { en: { one: 'Track', other: 'Tracks' } } } },
  countryid: ['k-1'], subjectid: 's-1',
  grades: [{ gradeid: 'g1', gradename: 'ថ្នាក់ទីមួយ', gradedescription: 'ពិពណ៌នា', gradeorder: 1, gradestatus: true, isdeleted: false, state: 'never', points: 100, passing_points: 50,
    levels: [{ levelid: 'm1', levelname: 'ម៉ូឌុលមួយ', leveldescription: 'ពិពណ៌នា', levelorder: 1, levelstatus: true, isdeleted: false, state: 'never', points: 100, quiz_points: 0, passing_points: 50, lessons: [{ lessonid: 's1', lessonname: L1, lessonorder: 1, lessonstatus: true, isdeleted: false, state: 'never' }], levelquiz: { questioncount: 0, activequestioncount: 0 } }] }],
});

/** The invented central: one lesson with learning and plan rows, a media library, and the writes of both sections. */
class Central {
  row: any = tree();
  calls: Call[] = [];
  learnings: LRow[] = [{ id: 'l1', name: V1, status: true, order: 1, doc: LIBRARY[0], points: 50 }, { id: 'l2', name: V2, status: false, order: 2, doc: LIBRARY[1], points: 0 }];
  plans: LRow[] = [{ id: 'p1', name: PDF1, status: true, order: 1, doc: LIBRARY[4], points: 0 }, { id: 'p2', name: 'ផែនការទីពីរ', status: true, order: 2, doc: LIBRARY[5], points: 0 }];
  library: Doc[] = [...LIBRARY];
  /** An answer for the n-th (from 1) call of "METHOD /path", before the real one. */
  answers: Record<string, Answer> = {};
  counts: Record<string, number> = {};
  next = 1;
  contentDelay = 0;
  uploadAs: Doc | null = null;
  /** The rows the next uploads answer with, one each, before `uploadAs`. */
  uploadQueue: Doc[] = [];
  uploadDelay = 0;
  /** The stored description of a row (the lesson's content read does not carry it); a row with none here has its name. */
  descriptions: Record<string, string> = {};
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
    if (method !== 'GET' && !(method === 'POST' && path === '/document')) {
      this.counts[key] = (this.counts[key] ?? 0) + 1;
      const said = this.answers[`${key}#${this.counts[key]}`] ?? this.answers[key];
      if (said) {
        this.calls.push({ method, path, body: body() });
        return reply(json(said.status, said.body));
      }
    }
    if (method === 'GET' && /^\/curriculum\/tree\//.test(path)) return reply(json(200, { error: false, data: [this.row] }));
    if (method === 'GET' && /^\/curriculum\/publication\//.test(path)) return reply(json(200, { error: false, data: { curriculumid: 'c-school', publicationstatus: 'published', publishedat: null, changedsincepublish: true, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    const one = /^\/(lesson|level|grade)\/([^/]+)$/.exec(path);
    if (method === 'GET' && one) {
      if (one[1] === 'lesson') return reply(json(200, { error: false, data: { lessonid: one[2], levelid: 'm1' } }));
      if (one[1] === 'level') return reply(json(200, { error: false, data: { levelid: one[2], gradeid: 'g1' } }));
      return reply(json(200, { error: false, data: { gradeid: one[2], curriculumid: 'c-school' } }));
    }
    if (method === 'GET' && path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
    const content = /^\/lesson\/content\/([^/]+)$/.exec(path);
    if (method === 'GET' && content) {
      this.calls.push({ method, path, body: null });
      if (this.contentDelay) await new Promise((done) => setTimeout(done, this.contentDelay));
      if (content[1] !== 's1') return reply(json(404, { error: true, errormessage: 'Not found' }));
      const sorted = (rows: LRow[]) => [...rows].sort((a, b) => a.order - b.order);
      const docOf = (r: LRow) => ({ documentid: r.doc.documentid, documentname: r.doc.documentname, documenttitle: r.doc.documenttitle, documenttypeid: r.doc.documenttypeid });
      return reply(json(200, { error: false, data: {
        lessonid: 's1', levelid: 'm1', levelname: 'ម៉ូឌុលមួយ', lessonname: L1, lessondescription: 'ពិពណ៌នា', lessonorder: 1, lessonstatus: true, total_points: 100, passing_points: 50, learning_points: 50, practices_points: 0, quizzes_points: 50,
        learnings: sorted(this.learnings).map((r) => ({ lessonlearningid: r.id, lessonlearningname: r.name, lessonlearningdescription: r.name, lessonlearningstatus: r.status, lessonlearningorder: r.order, lessonlearningtype: 'video', points: r.points, ...docOf(r) })),
        practices: [], quizzes: [],
        plans: sorted(this.plans).map((r) => ({ lessonplanid: r.id, lessonplanname: r.name, lessonplandescription: r.name, lessonplanstatus: r.status, lessonplanorder: r.order, ...docOf(r) })),
      } }));
    }
    if (method === 'POST' && path === '/document') {
      const b = body();
      this.calls.push({ method, path, body: b });
      let rows = this.library;
      for (const f of b.filter ?? []) {
        if (f.key === 'organisationid') rows = rows.filter((d) => d.organisationid === f.value);
        if (f.key === 'documentname') rows = rows.filter((d) => d.documentname.includes(f.value) || (d.documenttitle ?? '').includes(f.value));
        if (f.key === 'documenttypeid') rows = rows.filter((d) => String(d.documenttypeid) === f.value);
      }
      const size = b.pagesize ?? 20;
      const at = ((b.pageindex ?? 1) - 1) * size;
      return reply(json(200, { error: false, data: { total: rows.length, data: rows.slice(at, at + size) } }));
    }
    if (method === 'POST' && path === '/document/upload') {
      this.calls.push({ method, path, body: null });
      if (this.uploadDelay) await new Promise((done) => setTimeout(done, this.uploadDelay));
      const made = this.uploadQueue.shift() ?? this.uploadAs ?? doc('d-new', 'ឯកសារថ្មី', 'new.mp4', 2);
      this.library.unshift(made);
      return reply(json(200, { error: false, data: made }));
    }
    const stored = /^\/lesson\/(learning|plan)\/s1\/([^/]+)$/.exec(path);
    if (method === 'GET' && stored) {
      this.calls.push({ method, path, body: null });
      const r = (stored[1] === 'learning' ? this.learnings : this.plans).find((x) => x.id === stored[2]);
      const prefix = stored[1] === 'learning' ? 'lessonlearning' : 'lessonplan';
      return r ? reply(json(200, { error: false, data: { lessonid: 's1', [`${prefix}name`]: r.name, [`${prefix}description`]: this.descriptions[r.id] ?? r.name, documentid: r.doc.documentid } })) : reply(json(404, { error: true, errormessage: 'Not found' }));
    }
    const media = /^\/lesson\/(learning|plan)\/(?:(activate|deactivate|reorder)\/)?([^/]+)$/.exec(path);
    if (media && method !== 'GET') {
      const kind = media[1];
      const rows = kind === 'learning' ? this.learnings : this.plans;
      const b = body();
      this.calls.push({ method, path, body: b });
      if (method === 'POST') {
        const prefix = kind === 'learning' ? 'lessonlearning' : 'lessonplan';
        const d = this.library.find((x) => x.documentid === b.documentid)!;
        rows.push({ id: `n${this.next++}`, name: b[`${prefix}name`], status: true, order: b[`${prefix}order`], doc: d, points: 0 });
        return reply(json(201, { error: false, data: { id: 'x' } }));
      }
      if (method === 'PUT' && media[2] === 'reorder') {
        const ids: string[] = b[kind === 'learning' ? 'lessonlearningids' : 'lessonplanids'];
        ids.forEach((id, i) => (rows.find((r) => r.id === id)!.order = i + 1));
        return reply(json(200, { error: false }));
      }
      if (method === 'PUT' && media[2] === undefined) {
        // the update route: the new file, with the name and the description it was sent
        const prefix = kind === 'learning' ? 'lessonlearning' : 'lessonplan';
        const r = rows.find((x) => x.id === media[3])!;
        r.doc = this.library.find((x) => x.documentid === b.documentid)!;
        r.name = b[`${prefix}name`];
        this.descriptions[r.id] = b[`${prefix}description`];
        return reply(json(200, { error: false, data: true }));
      }
      if (method === 'PUT') {
        rows.find((r) => r.id === media[3])!.status = media[2] === 'activate';
        return reply(json(200, { error: false }));
      }
      if (method === 'DELETE') {
        const at = rows.findIndex((r) => r.id === media[3]);
        rows.splice(at, 1);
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
const writes = (c: Central) => c.calls.filter((x) => x.method !== 'GET' && !(x.method === 'POST' && (x.path === '/document' || x.path === '/document/upload')));
const rereads = (c: Central) => c.calls.filter((x) => x.method === 'GET' && x.path === '/lesson/content/s1').length;
const learning = (page: Page) => page.getByTestId('section-learning');
const plan = (page: Page) => page.getByTestId('section-plan');
const names = (section: Locator) => section.getByTestId('section-row-name');
const live = (section: Locator) => section.getByTestId('media-live');
const shot = async (page: Page, name: string) => {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};
async function open(page: Page): Promise<void> {
  await page.goto('/curriculum/workspace/c-school?node=lesson:s1');
  await expect(page.getByTestId('lesson-name')).toBeVisible();
  await expect(learning(page)).toBeVisible();
  await expect(plan(page)).toBeVisible();
}
const card = (page: Page, title: string) => page.getByTestId('picker-card').filter({ hasText: title });
async function pick(page: Page, ...titles: string[]): Promise<void> {
  for (const t of titles) await card(page, t).getByTestId('picker-check').check();
}
/** Drags one row's handle onto another, in small steps as a hand does. */
async function drag(page: Page, from: Locator, to: Locator, below = true): Promise<void> {
  await to.scrollIntoViewIfNeeded();
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  const x = a.x + a.width / 2;
  const y = a.y + a.height / 2;
  await expect.poll(() => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-testid="media-handle"]') !== null, [x, y])).toBe(true);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + (below ? 40 : -40), { steps: 8 });
  await page.mouse.move(x + 10, b.y + (below ? b.height * 0.8 : b.height * 0.2), { steps: 12 });
  await page.waitForTimeout(250);
  await page.mouse.up();
}

test.describe('the workspace: Learning and Teacher plan', () => {
  let central: Central;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, central, [...READ, ...EDIT]);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('the sections list their rows with the handle, tile, title, what they hold, a switch and a remove', async ({ page }) => {
    await open(page);
    await expect(names(learning(page))).toHaveText([V1, V2]);
    await expect(learning(page).getByTestId('section-row-meta')).toHaveText(['Video · v1.mp4 · 50 points', 'Video · v2.mp4']);
    await expect(learning(page).getByTestId('media-tile')).toHaveText(['VID', 'VID']);
    await expect(learning(page).getByTestId('media-switch')).toHaveCount(2);
    await expect(learning(page).getByTestId('media-switch').first()).toHaveAttribute('aria-checked', 'true');
    await expect(learning(page).getByTestId('media-switch').nth(1)).toHaveAttribute('aria-checked', 'false');
    await expect(learning(page).getByTestId('media-handle').first()).toHaveAttribute('aria-label', `Drag to reorder ${V1}`);
    await expect(learning(page).getByTestId('media-remove').first()).toHaveAttribute('aria-label', `Remove ${V1} from lesson`);
    await expect(names(plan(page))).toHaveText([PDF1, 'ផែនការទីពីរ']);
    await expect(plan(page).getByTestId('media-tile')).toHaveText(['PDF', 'IMG']);
    await expect(page.getByTestId('section-subline').first()).toHaveText('Media learners watch or read');
    if (SHOTS) {
      await learning(page).scrollIntoViewIfNeeded();
      await plan(page).scrollIntoViewIfNeeded();
    }
    await shot(page, '3c-sections');
  });

  test('add two videos from the library: two POSTs in the order picked with exact bodies, one re-read, one notice, focus back on Add media', async ({ page }) => {
    await open(page);
    await learning(page).getByTestId('media-add').click();
    const picker = page.getByTestId('media-picker');
    await expect(picker).toHaveAttribute('role', 'dialog');
    await expect(page.getByTestId('picker-title')).toHaveText('Add media to Learning');
    await expect(picker).toHaveAttribute('aria-labelledby', 'picker-title');
    // videos only: the pdf and the picture are not offered
    await expect(page.getByTestId('picker-card-title')).toHaveText([V1, V2, V3, V4]);
    await shot(page, '3c-picker');
    await pick(page, V4, V3);
    await expect(page.getByTestId('picker-add')).toHaveText('Add 2 files');
    const before = rereads(central);
    await page.getByTestId('picker-add').click();
    await expect(notices(page).filter({ hasText: 'Added 2 files.' })).toHaveCount(1);
    expect(writes(central)).toEqual([
      { method: 'POST', path: '/lesson/learning/s1', body: { documentid: 'd4', lessonlearningorder: 3, lessonlearningname: V4, lessonlearningdescription: V4, lessonlearningtype: 'video' } },
      { method: 'POST', path: '/lesson/learning/s1', body: { documentid: 'd3', lessonlearningorder: 4, lessonlearningname: V3, lessonlearningdescription: V3, lessonlearningtype: 'video' } },
    ]);
    await expect(picker).toHaveCount(0);
    await expect(names(learning(page))).toHaveText([V1, V2, V4, V3]);
    expect(rereads(central)).toBeGreaterThan(before);
    await expect(learning(page).getByTestId('media-add')).toBeFocused();
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('the picker lists only the documents of the curriculum\'s organisation (a platform user would otherwise see every one)', async ({ page }) => {
    central.library.push({ ...doc('d-other', 'វីដេអូអង្គការផ្សេង', 'other.mp4', 2), organisationid: 'o-2' });
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await expect(page.getByTestId('picker-card-title')).toHaveText([V1, V2, V3, V4]);
    expect(central.calls.filter((c) => c.path === '/document' && c.method === 'POST').every((c) => c.body.filter.some((f: any) => f.key === 'organisationid' && f.value === 'o-1'))).toBe(true);
    await page.keyboard.press('Escape');
    await plan(page).getByTestId('media-add').click();
    await expect(page.getByTestId('picker-card-title')).toHaveText([V1, V2, V3, V4, PDF1, IMG1]);
  });

  test('"Already in this lesson" has no opacity: its words keep a contrast of at least 4.5 to 1', async ({ page }) => {
    await open(page);
    await learning(page).getByTestId('media-add').click();
    const held = page.getByTestId('picker-card-held').first();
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

  test('a document already in the section is shown disabled as "Already in this lesson"', async ({ page }) => {
    await open(page);
    await learning(page).getByTestId('media-add').click();
    const held = card(page, V1);
    await expect(held.getByTestId('picker-card-held')).toHaveText('Already in this lesson');
    await expect(held.getByTestId('picker-check')).toBeDisabled();
    await expect(card(page, V3).getByTestId('picker-card-held')).toHaveCount(0);
    await expect(page.getByTestId('picker-add')).toBeDisabled();
  });

  test('a refusal part-way stops the rest, keeps what was added, and is shown once beside one success notice', async ({ page }) => {
    central.answers['POST /lesson/learning/s1#2'] = { status: 409, body: { error: true, errormessage: 'That file is already in this lesson.' } };
    central.library.push(doc('d7', 'វីដេអូទីប្រាំ', 'v5.mp4', 2));
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await pick(page, V3, V4, 'វីដេអូទីប្រាំ');
    await page.getByTestId('picker-add').click();
    await expect(notices(page)).toHaveCount(2);
    await expect(notices(page).filter({ hasText: `${V4}: That file is already in this lesson.` })).toHaveCount(1);
    await expect(notices(page).filter({ hasText: 'Added 1 file.' })).toHaveCount(1);
    expect(writes(central).map((c) => c.body.documentid)).toEqual(['d3', 'd4']);
    expect(writes(central)).toHaveLength(2);
    await expect(names(learning(page))).toHaveText([V1, V2, V3]);
    await settled(page);
    expect(await notices(page).count()).toBe(2);
  });

  test('a refusal with nothing added keeps the picker open and says why once', async ({ page }) => {
    central.answers['POST /lesson/learning/s1'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'documentid', message: 'A video item needs a video file.' }] } };
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await pick(page, V3);
    await page.getByTestId('picker-add').click();
    await expect(notices(page).first()).toContainText('A video item needs a video file.');
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(page.getByTestId('media-picker')).toBeVisible();
    await expect(page.getByTestId('picker-add')).not.toHaveAttribute('aria-disabled', 'true');
    // focus stayed inside the dialog (the button is never disabled), and Escape still closes it
    await expect(page.getByTestId('picker-add')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('media-picker')).toHaveCount(0);
  });

  test('"Add files" with nothing selected is aria-disabled and does nothing', async ({ page }) => {
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await expect(page.getByTestId('picker-add')).toHaveText('Add files');
    await expect(page.getByTestId('picker-add')).toHaveAttribute('aria-disabled', 'true');
    await page.getByTestId('picker-add').click({ force: true });
    expect(writes(central)).toEqual([]);
    await expect(page.getByTestId('media-picker')).toBeVisible();
  });

  test('picker cards say what they hold: the type and the file name, and no bare uuid key beside a title', async ({ page }) => {
    central.library.unshift(doc('d-key', 'ចំណងជើងមួយ', '0b1c2d3e-0000-4000-8000-000000000000.mp4', 2), doc('d-nokey', null, '0b1c2d3e-0000-4000-8000-000000000001.mp4', 2));
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await expect(card(page, 'ចំណងជើងមួយ').getByTestId('picker-card-meta')).toHaveText('Video');
    await expect(card(page, V3).getByTestId('picker-card-meta')).toHaveText('Video · v3.mp4');
    await expect(card(page, '0b1c2d3e-0000-4000-8000-000000000001.mp4').getByTestId('picker-card-title')).toHaveText('0b1c2d3e-0000-4000-8000-000000000001.mp4');
  });

  test('Escape in the type select closes only its list; with the list shut it closes the dialog', async ({ page }) => {
    await open(page);
    await plan(page).getByTestId('media-add').click();
    const type = page.getByTestId('picker-type');
    await type.focus();
    await type.dispatchEvent('mousedown');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('media-picker')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('media-picker')).toHaveCount(0);
  });

  test('the search is sent as a name search (videos only for Learning), paging asks for the next page, and a selection survives both', async ({ page }) => {
    for (let i = 0; i < 14; i++) central.library.push(doc(`x${i}`, `វីដេអូបន្ថែម ${i}`, `x${i}.mp4`, 2));
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await expect(page.getByTestId('picker-page')).toHaveText('Page 1 of 2');
    await pick(page, V3);
    const askedFor = () => central.calls.filter((c) => c.path === '/document').map((c) => c.body);
    await page.getByTestId('picker-next').click();
    await expect(page.getByTestId('picker-page')).toHaveText('Page 2 of 2');
    expect(askedFor().at(-1)).toEqual({ pageindex: 2, pagesize: 12, filter: [{ key: 'organisationid', value: 'o-1' }, { key: 'documenttypeid', value: '2' }] });
    await page.getByTestId('picker-search').fill('បន្ថែម 3');
    await expect(page.getByTestId('picker-card-title')).toHaveText(['វីដេអូបន្ថែម 3']);
    expect(askedFor().at(-1)).toEqual({ pageindex: 1, pagesize: 12, filter: [{ key: 'organisationid', value: 'o-1' }, { key: 'documentname', value: 'បន្ថែម 3' }, { key: 'documenttypeid', value: '2' }] });
    // the search is debounced: typing letter by letter sent one request for the whole text
    const count = askedFor().length;
    await page.getByTestId('picker-search').fill('');
    await page.getByTestId('picker-search').pressSequentially(V1.slice(0, 4), { delay: 20 });
    await expect(page.getByTestId('picker-card-title').first()).toHaveText(V1);
    expect(askedFor().length - count).toBeLessThanOrEqual(2);
    await expect(page.getByTestId('picker-count')).toHaveText('1 selected');
  });

  test('the plan picker offers every type, with a type filter', async ({ page }) => {
    await open(page);
    await plan(page).getByTestId('media-add').click();
    await expect(page.getByTestId('picker-title')).toHaveText('Add media to Teacher plan');
    await expect(page.getByTestId('picker-card-title')).toHaveText([V1, V2, V3, V4, PDF1, IMG1]);
    await expect(page.getByTestId('picker-type')).toBeVisible();
    await page.getByTestId('picker-type').selectOption('5');
    await expect(page.getByTestId('picker-card-title')).toHaveText([PDF1]);
    expect(central.calls.filter((c) => c.path === '/document').at(-1)!.body.filter).toEqual([{ key: 'organisationid', value: 'o-1' }, { key: 'documenttypeid', value: '5' }]);
    // the learning picker has no type filter
    await page.getByTestId('picker-cancel').click();
    await learning(page).getByTestId('media-add').click();
    await expect(page.getByTestId('picker-type')).toHaveCount(0);
  });

  test('adding to the teacher plan sends the plan\'s body, with an image too', async ({ page }) => {
    await open(page);
    await plan(page).getByTestId('media-add').click();
    await pick(page, V3);
    await page.getByTestId('picker-add').click();
    await expect(notices(page).filter({ hasText: 'Added 1 file.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'POST', path: '/lesson/plan/s1', body: { documentid: 'd3', lessonplanorder: 3, lessonplanname: V3, lessonplandescription: V3 } }]);
    await expect(names(plan(page))).toHaveText([PDF1, 'ផែនការទីពីរ', V3]);
  });

  test('a document with no title is named by its file name', async ({ page }) => {
    central.library.unshift(doc('d-nt', null, 'untitled-clip.mp4', 2));
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await pick(page, 'untitled-clip.mp4');
    await page.getByTestId('picker-add').click();
    await expect(notices(page).filter({ hasText: 'Added 1 file.' })).toHaveCount(1);
    expect(writes(central)[0].body).toMatchObject({ lessonlearningname: 'untitled-clip.mp4', lessonlearningdescription: 'untitled-clip.mp4' });
  });

  test('the Upload tab stores a new file, which is then selected in the library tab and added with its returned id', async ({ page }) => {
    central.uploadAs = doc('d-up', N1, 'up.mp4', 2);
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await page.getByTestId('picker-tab-upload').click();
    await expect(page.getByTestId('picker-upload')).toBeVisible();
    await page.getByTestId('picker-upload').locator('input[type="file"]').setInputFiles({ name: 'up.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') });
    await page.getByTestId('upload-inline-submit').click();
    await expect(page.getByTestId('picker-library')).toBeVisible();
    // focus is inside the dialog (the library tab), and Escape still closes it
    await expect(page.getByTestId('picker-tab-library')).toBeFocused();
    await expect(card(page, N1).getByTestId('picker-check')).toBeChecked();
    await expect(page.getByTestId('picker-add')).toHaveText('Add 1 file');
    await page.getByTestId('picker-add').click();
    await expect(notices(page).filter({ hasText: 'Added 1 file.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'POST', path: '/lesson/learning/s1', body: { documentid: 'd-up', lessonlearningorder: 3, lessonlearningname: N1, lessonlearningdescription: N1, lessonlearningtype: 'video' } }]);
    await expect(names(learning(page))).toHaveText([V1, V2, N1]);
  });

  test('while an upload is running the buttons keep focus, the dialog says so and cannot be closed; when it ends focus is in the dialog and Escape closes it', async ({ page }) => {
    central.uploadAs = doc('d-up', N1, 'up.mp4', 2);
    central.uploadDelay = 1500;
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await page.getByTestId('picker-tab-upload').click();
    await page.getByTestId('picker-upload').locator('input[type="file"]').setInputFiles({ name: 'up.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') });
    const submit = page.getByTestId('upload-inline-submit');
    await submit.focus();
    await submit.click();
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await expect(submit).toBeFocused();
    await expect(page.getByTestId('picker-count')).toHaveText('An upload is in progress. You can close this when it finishes.');
    await page.keyboard.press('Escape');
    await page.getByTestId('picker-cancel').click({ force: true });
    await expect(page.getByTestId('media-picker')).toBeVisible();
    await expect(page.getByTestId('picker-cancel')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByTestId('picker-tab-library')).toBeFocused();
    await expect(page.getByTestId('picker-count')).toHaveText('1 selected');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('media-picker')).toHaveCount(0);
    await expect(learning(page).getByTestId('media-add')).toBeFocused();
  });

  test('a press on the dimmed area during a stalled upload keeps the dialog open and focus inside it; Escape stays blocked until the upload ends, then closes', async ({ page }) => {
    central.uploadAs = doc('d-up', N1, 'up.mp4', 2);
    central.uploadDelay = 3000;
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await page.getByTestId('picker-tab-upload').click();
    await page.getByTestId('picker-upload').locator('input[type="file"]').setInputFiles({ name: 'up.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') });
    await page.getByTestId('upload-inline-submit').click();
    await expect(page.getByTestId('picker-count')).toHaveText('An upload is in progress. You can close this when it finishes.');
    await page.getByTestId('picker-scrim').click({ position: { x: 5, y: 5 } });
    await expect(page.getByTestId('media-picker')).toBeVisible();
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="media-picker"]'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('media-picker')).toBeVisible();
    await expect(page.getByTestId('picker-count')).toHaveText('An upload is in progress. You can close this when it finishes.');
    await expect(page.getByTestId('picker-tab-library')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('media-picker')).toHaveCount(0);
  });

  test('after a type is picked, the first Escape closes the dialog', async ({ page }) => {
    await open(page);
    await plan(page).getByTestId('media-add').click();
    const type = page.getByTestId('picker-type');
    await type.focus();
    await type.dispatchEvent('mousedown');
    await type.selectOption('5');
    await expect(page.getByTestId('picker-card-title')).toHaveText([PDF1]);
    await type.focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('media-picker')).toHaveCount(0);
  });

  test('a file that is not a video, uploaded while adding to Learning, is not selected, and says so', async ({ page }) => {
    central.uploadAs = doc('d-img', 'រូបថតថ្មី', 'photo.png', 6);
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await page.getByTestId('picker-tab-upload').click();
    await page.getByTestId('picker-upload').locator('input[type="file"]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') });
    await page.getByTestId('upload-inline-submit').click();
    await expect(page.getByTestId('picker-library')).toBeVisible();
    await expect(notices(page).filter({ hasText: 'Only video files can be added to Learning.' })).toHaveCount(1);
    await expect(page.getByTestId('picker-add')).toBeDisabled();
  });

  test('the dialog is labelled and traps focus; Escape closes it and focus returns to the opener', async ({ page }) => {
    await open(page);
    await learning(page).getByTestId('media-add').click();
    await expect(page.getByTestId('media-picker')).toBeVisible();
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="media-picker"]'))).toBe(true);
    for (let i = 0; i < 30; i++) await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="media-picker"]'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('media-picker')).toHaveCount(0);
    await expect(learning(page).getByTestId('media-add')).toBeFocused();
    expect(writes(central)).toEqual([]);
  });

  test('a learning row switched off: one PUT, the lesson read again, the row shown off; a refusal is shown once and the switch stays as it was', async ({ page }) => {
    await open(page);
    const first = learning(page).getByTestId('media-switch').first();
    await first.click();
    await expect(notices(page).filter({ hasText: `${V1} is switched off.` })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/lesson/learning/deactivate/l1', body: {} }]);
    await expect(learning(page).getByTestId('section-row-state').first()).toHaveText('Off');
    await expect(first).toHaveAttribute('aria-checked', 'false');
    await expect(first).toBeFocused();
    // a refusal
    const readsBefore = rereads(central);
    central.answers['PUT /lesson/learning/activate/l1'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'lessonlearningid', message: 'The pass mark would be out of reach.' }] } };
    await first.click();
    await expect(notices(page).filter({ hasText: 'The pass mark would be out of reach.' })).toHaveCount(1);
    // the refusal reads the lesson again
    await expect.poll(() => rereads(central)).toBeGreaterThan(readsBefore);
    await settled(page);
    expect(await notices(page).filter({ hasText: 'The pass mark would be out of reach.' }).count()).toBe(1);
    await expect(first).toHaveAttribute('aria-checked', 'false');
    await expect(learning(page).getByTestId('section-row-state').first()).toHaveText('Off');
  });

  test('a plan row is switched through the plan\'s own routes', async ({ page }) => {
    await open(page);
    await plan(page).getByTestId('media-switch').first().click();
    await expect(notices(page).filter({ hasText: `${PDF1} is switched off.` })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/lesson/plan/deactivate/p1', body: {} }]);
    await plan(page).getByTestId('media-switch').first().click();
    await expect(notices(page).filter({ hasText: `${PDF1} is switched on.` })).toHaveCount(1);
    expect(writes(central).at(-1)).toEqual({ method: 'PUT', path: '/lesson/plan/activate/p1', body: {} });
  });

  test('remove asks first, in plain words; Cancel sends nothing; Remove sends one DELETE and reads the lesson again', async ({ page }) => {
    await open(page);
    await learning(page).getByTestId('media-remove').first().click();
    const dialog = page.getByTestId('media-remove-confirm');
    await expect(dialog).toHaveAttribute('role', 'alertdialog');
    await expect(page.getByTestId('media-remove-title')).toHaveText(`Remove "${V1}" from this lesson?`);
    await expect(page.getByTestId('media-remove-body')).toHaveText("The lesson's points are shared out again over its other steps. The file stays in the media library.");
    await shot(page, '3c-remove-confirm');
    await page.getByTestId('media-remove-cancel').click();
    await expect(dialog).toHaveCount(0);
    await expect(learning(page).getByTestId('media-remove').first()).toBeFocused();
    expect(writes(central)).toEqual([]);
    await learning(page).getByTestId('media-remove').first().click();
    const before = rereads(central);
    await page.getByTestId('media-remove-ok').click();
    await expect(notices(page).filter({ hasText: `${V1} was removed from the lesson.` })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'DELETE', path: '/lesson/learning/l1', body: null }]);
    await expect(names(learning(page))).toHaveText([V2]);
    expect(rereads(central)).toBeGreaterThan(before);
    await expect(learning(page).getByTestId('media-add')).toBeFocused();
    // the plan's words
    await plan(page).getByTestId('media-remove').first().click();
    await expect(page.getByTestId('media-remove-title')).toHaveText(`Remove "${PDF1}" from this lesson?`);
    await expect(page.getByTestId('media-remove-body')).toHaveText('Learners never see the teacher plan; facilitators stop seeing it after the next publish. The file stays in the media library.');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('Replace file: one PUT with the new file and the stored lesson, name and description; the row keeps its place, switch and points', async ({ page }) => {
    central.descriptions['l1'] = 'ពិពណ៌នាវីដេអូ';
    await open(page);
    await expect(learning(page).getByTestId('media-replace')).toHaveCount(2);
    await shot(page, '7-replace-file-row');
    await learning(page).getByTestId('media-replace').first().click();
    await expect(page.getByTestId('picker-title')).toHaveText('Replace the file in this Learning item');
    // one file only: choosing a second lets the first go
    await pick(page, V3);
    await card(page, V4).getByTestId('picker-check').check();
    await expect(page.getByTestId('picker-count')).toHaveText('1 selected');
    await expect(card(page, V3).getByTestId('picker-check')).not.toBeChecked();
    await expect(page.getByTestId('picker-add')).toHaveText('Replace file');
    await shot(page, '7-replace-file-picker');
    const before = rereads(central);
    await page.getByTestId('picker-add').click();
    await expect(notices(page).filter({ hasText: `The file of ${V1} was replaced.` })).toHaveCount(1);
    expect(writes(central)).toEqual([
      { method: 'PUT', path: '/lesson/learning/l1', body: { lessonid: 's1', documentid: 'd4', lessonlearningname: V1, lessonlearningdescription: 'ពិពណ៌នាវីដេអូ' } },
    ]);
    expect(rereads(central)).toBeGreaterThan(before);
    // the same row, in the same place, still on, with its points and its stored words
    await expect(names(learning(page))).toHaveText([V1, V2]);
    await expect(learning(page).getByTestId('section-row').first().getByTestId('section-row-meta')).toContainText('v4.mp4');
    await expect(learning(page).getByTestId('section-row').first().getByTestId('section-row-state')).toHaveText('On');
    await expect(learning(page).getByTestId('section-row').first().getByTestId('section-row-meta')).toContainText('50 points');
    expect(central.learnings.map((r) => [r.id, r.order, r.status, r.points])).toEqual([['l1', 1, true, 50], ['l2', 2, false, 0]]);
    expect(central.descriptions['l1']).toBe('ពិពណ៌នាវីដេអូ');
    await expect(learning(page).getByTestId('media-replace').first()).toBeFocused();
  });

  test('Replace file: two files stored on the Upload tab leave one selected, the last, and Replace file sends that one', async ({ page }) => {
    central.uploadQueue = [doc('d-up1', 'ឯកសារទីមួយ', 'up1.mp4', 2), doc('d-up2', 'ឯកសារទីពីរ', 'up2.mp4', 2)];
    await open(page);
    await learning(page).getByTestId('media-replace').first().click();
    await page.getByTestId('picker-tab-upload').click();
    await page.getByTestId('picker-upload').locator('input[type="file"]').setInputFiles([
      { name: 'up1.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') },
      { name: 'up2.mp4', mimeType: 'video/mp4', buffer: Buffer.from('y') },
    ]);
    await page.getByTestId('upload-inline-submit').click();
    await expect(page.getByTestId('picker-library')).toBeVisible();
    await expect(page.getByTestId('picker-count')).toHaveText('1 selected');
    await expect(card(page, 'ឯកសារទីពីរ').getByTestId('picker-check')).toBeChecked();
    await expect(card(page, 'ឯកសារទីមួយ').getByTestId('picker-check')).not.toBeChecked();
    await expect(page.getByTestId('picker-add')).toHaveText('Replace file');
    await page.getByTestId('picker-add').click();
    await expect(notices(page).filter({ hasText: `The file of ${V1} was replaced.` })).toHaveCount(1);
    expect(writes(central).map((c) => ({ method: c.method, path: c.path, documentid: c.body.documentid }))).toEqual([{ method: 'PUT', path: '/lesson/learning/l1', documentid: 'd-up2' }]);
  });

  test('Replace file on a plan row goes to the plan\'s route, and the picker offers every type', async ({ page }) => {
    await open(page);
    await plan(page).getByTestId('media-replace').first().click();
    await expect(page.getByTestId('picker-title')).toHaveText('Replace the file in this Teacher plan item');
    await expect(page.getByTestId('picker-type')).toBeVisible();
    await pick(page, V3);
    await page.getByTestId('picker-add').click();
    await expect(notices(page).filter({ hasText: `The file of ${PDF1} was replaced.` })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/lesson/plan/p1', body: { lessonid: 's1', documentid: 'd3', lessonplanname: PDF1, lessonplandescription: PDF1 } }]);
  });

  test('Replace file: Cancel sends nothing; a refusal is said once and the picker stays; an item with an empty description is replaced with it empty', async ({ page }) => {
    await open(page);
    await learning(page).getByTestId('media-replace').first().click();
    await page.getByTestId('picker-cancel').click();
    await expect(page.getByTestId('media-picker')).toHaveCount(0);
    await expect(learning(page).getByTestId('media-replace').first()).toBeFocused();
    expect(writes(central)).toEqual([]);
    central.answers['PUT /lesson/learning/l1'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'documentid', message: 'A video item needs a video file.' }] } };
    await learning(page).getByTestId('media-replace').first().click();
    await pick(page, V3);
    await page.getByTestId('picker-add').click();
    await expect(notices(page).filter({ hasText: 'A video item needs a video file.' })).toHaveCount(1);
    await expect(page.getByTestId('media-picker')).toBeVisible();
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    // an imported item with an empty description: it is sent as it is, empty, and the file is replaced
    delete central.answers['PUT /lesson/learning/l1'];
    central.descriptions['l1'] = '';
    await pick(page, V4);
    await page.getByTestId('picker-add').click();
    await expect(notices(page).filter({ hasText: `The file of ${V1} was replaced.` })).toHaveCount(1);
    const puts = writes(central).filter((c) => c.method === 'PUT' && c.path === '/lesson/learning/l1');
    expect(puts).toHaveLength(2);
    expect(puts[1]).toEqual({ method: 'PUT', path: '/lesson/learning/l1', body: { lessonid: 's1', documentid: 'd4', lessonlearningname: V1, lessonlearningdescription: '' } });
    expect(central.descriptions['l1']).toBe('');
  });

  test('without the update right there is no Replace file', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, [...READ, 'create_lessonlearning', 'delete_lessonlearning']);
    await open(page);
    await expect(page.getByTestId('media-replace')).toHaveCount(0);
  });

  test('a remove central refuses is shown once and the row stays', async ({ page }) => {
    central.answers['DELETE /lesson/learning/l1'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'lessonlearningid', message: 'The last switched-on step cannot be removed.' }] } };
    await open(page);
    const readsBefore = rereads(central);
    await learning(page).getByTestId('media-remove').first().click();
    await page.getByTestId('media-remove-ok').click();
    await expect(notices(page).filter({ hasText: 'The last switched-on step cannot be removed.' })).toHaveCount(1);
    await expect.poll(() => rereads(central)).toBeGreaterThan(readsBefore);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(page.getByTestId('media-remove-confirm')).toHaveCount(0);
    await expect(names(learning(page))).toHaveText([V1, V2]);
  });

  test('reorder by mouse in Learning: the whole list is sent (the switched-off row in it), then the new order shown, one notice', async ({ page }) => {
    central.learnings.push({ id: 'l3', name: V3, status: true, order: 3, doc: LIBRARY[2], points: 25 });
    await open(page);
    const handles = learning(page).getByTestId('media-handle');
    await expect(handles).toHaveCount(3);
    await drag(page, handles.first(), handles.nth(2));
    await expect(notices(page).filter({ hasText: 'Order saved.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/lesson/learning/reorder/s1', body: { lessonlearningids: ['l2', 'l3', 'l1'] } }]);
    await expect(names(learning(page))).toHaveText([V2, V3, V1]);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('reorder by keyboard in the teacher plan: the words, the focus, the PUT; Escape puts the row back with no request', async ({ page }) => {
    await open(page);
    const handle = (i: number) => plan(page).getByTestId('media-handle').nth(i);
    await handle(0).focus();
    await page.keyboard.press('Space');
    await expect(live(plan(page))).toHaveText(`${PDF1} grabbed. Position 1 of 2. Use the arrow keys to move, Space to drop, Escape to cancel.`);
    await page.keyboard.press('ArrowDown');
    await expect(live(plan(page))).toHaveText(`${PDF1} moved. Position 2 of 2.`);
    await expect(names(plan(page))).toHaveText(['ផែនការទីពីរ', PDF1]);
    await expect(handle(1)).toBeFocused();
    await shot(page, '3c-keyboard-move');
    await page.keyboard.press('Escape');
    await expect(live(plan(page))).toHaveText(`${PDF1} put back. Position 1 of 2.`);
    await expect(names(plan(page))).toHaveText([PDF1, 'ផែនការទីពីរ']);
    expect(writes(central)).toEqual([]);
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(notices(page).filter({ hasText: 'Order saved.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/lesson/plan/reorder/s1', body: { lessonplanids: ['p2', 'p1'] } }]);
    await expect(names(plan(page))).toHaveText(['ផែនការទីពីរ', PDF1]);
    await expect(handle(1)).toBeFocused();
  });

  test('reorder by keyboard in Learning sends the full list with the switched-off row', async ({ page }) => {
    await open(page);
    await learning(page).getByTestId('media-handle').nth(1).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(notices(page).filter({ hasText: 'Order saved.' })).toHaveCount(1);
    expect(writes(central)).toEqual([{ method: 'PUT', path: '/lesson/learning/reorder/s1', body: { lessonlearningids: ['l2', 'l1'] } }]);
    await expect(names(learning(page))).toHaveText([V2, V1]);
  });

  test('a reorder central refuses puts the old order back, says why once, and the lesson is read again', async ({ page }) => {
    central.answers['PUT /lesson/plan/reorder/s1'] = { status: 400, body: { error: true, code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ field: 'lessonplanids', message: 'The list must hold every plan once each.' }] } };
    await open(page);
    const before = rereads(central);
    await plan(page).getByTestId('media-handle').first().focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(notices(page).filter({ hasText: 'The list must hold every plan once each.' })).toHaveCount(1);
    await expect(names(plan(page))).toHaveText([PDF1, 'ផែនការទីពីរ']);
    await expect.poll(() => rereads(central)).toBeGreaterThan(before);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
  });

  test('the section is locked until the write and the re-read have both answered', async ({ page }) => {
    await open(page);
    central.contentDelay = 1500;
    await plan(page).getByTestId('media-handle').first().focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(notices(page).filter({ hasText: 'Order saved.' })).toHaveCount(1);
    await expect(plan(page).getByTestId('media-switch').first()).toBeDisabled();
    await expect(plan(page).getByTestId('media-remove').first()).toBeDisabled();
    await expect(plan(page).getByTestId('media-add')).toBeDisabled();
    await expect(learning(page).getByTestId('media-add')).toBeEnabled();
    central.contentDelay = 0;
    await expect(plan(page).getByTestId('media-switch').first()).toBeEnabled();
  });

  test('without the learning permissions the sections are read-only', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signedIn(page, central, [...READ, 'update_lesson']);
    await open(page);
    await expect(names(learning(page))).toHaveText([V1, V2]);
    await expect(learning(page).getByTestId('section-row-state')).toHaveText(['On', 'Off']);
    for (const section of [learning(page), plan(page)]) {
      await expect(section.getByTestId('media-add')).toHaveCount(0);
      await expect(section.getByTestId('media-handle')).toHaveCount(0);
      await expect(section.getByTestId('media-switch')).toHaveCount(0);
      await expect(section.getByTestId('media-remove')).toHaveCount(0);
    }
  });

  test('a single row has no handle (nowhere to go)', async ({ page }) => {
    central.plans.pop();
    await open(page);
    await expect(plan(page).getByTestId('media-handle')).toHaveCount(0);
    await expect(plan(page).getByTestId('media-switch')).toHaveCount(1);
  });

  test('the old Learning and Teacher plan addresses open this page', async ({ page }) => {
    for (const old of ['learning', 'teacher-plan']) {
      await page.goto(`/lesson/${old}/s1`);
      await expect(page).toHaveURL(/\/curriculum\/workspace\/c-school\?node=lesson:s1$/);
      await expect(learning(page)).toBeVisible();
    }
  });
});
