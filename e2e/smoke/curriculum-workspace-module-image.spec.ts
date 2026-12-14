import { mkdirSync } from 'node:fs';
import { Page, Route, expect, test } from '@playwright/test';
import { API_URL } from '../fixtures/env';

/**
 * The module image, in its own card below the module's settings: the picture in a 16:10 frame, Upload / Replace and Remove (which
 * asks first), the fixed note, a picture that goes to the module it was chosen for, and what is sent: one JPEG, at most 1600 px on its long side, on a white background. Every answer is a mocked route and
 * the session is a token written into session storage: no API, no sign-in, no bucket. The pictures are drawn by the test.
 */
const ADMIN_ROLE = 'zr5ER4QD';
const PERMS = ['view_curriculum', 'update_curriculum', 'update_grade', 'update_level', 'view_level', 'publish_curriculum', 'view_lesson', 'view_level_quiz'];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.SHOTS_DIR ?? '';
const NOTE = 'Applies at once, without Save or Publish. Phones that already showed the old image may keep it.';

const G1 = 'ថ្នាក់ទីមួយ';
const M1 = 'ម៉ូឌុលមួយ';
const M2 = 'ម៉ូឌុលពីរ';
const lesson = (id: string, order: number) => ({ lessonid: id, lessonname: `មេរៀន ${id}`, lessonorder: order, lessonstatus: true, isdeleted: false, state: 'never' });
const level = (id: string, name: string, order: number) => ({
  levelid: id, levelname: name, leveldescription: `ពិពណ៌នា ${name}`, levelorder: order, levelstatus: true, isdeleted: false, state: 'published',
  points: 1200, quiz_points: 200, passing_points: 600, lessons: [lesson(`${id}-s1`, 1)], levelquiz: { questioncount: 2, activequestioncount: 2 },
});
const tree = () => ({
  curriculumid: 'c-1', curriculumname: 'ការថែទាំអតិថិជន', curriculumdescription: 'ជំនាញមូលដ្ឋាន', curriculumstatus: true, isdeleted: false, organisationid: 'o-1',
  state: 'changed', publicationstatus: 'published', publishedat: '2026-10-14T12:00:00.000Z',
  labels: { hideSingleItemTiers: false, labelsresolved: { curriculum: { en: { one: 'Programme', other: 'Programmes' } }, grade: { en: { one: 'Track', other: 'Tracks' } }, level: { en: { one: 'Module', other: 'Modules' } }, lesson: { en: { one: 'Lesson', other: 'Lessons' } } } },
  countryid: ['k-1'], subjectid: 's-1',
  grades: [{ gradeid: 'g1', gradename: G1, gradedescription: 'x', gradeorder: 1, gradestatus: true, isdeleted: false, state: 'changed', points: 1500, passing_points: 700, levels: [level('m1', M1, 1), level('m2', M2, 2)] }],
});

interface Call { method: string; path: string; body: Buffer | null; type: string }

class Central {
  calls: Call[] = [];
  /** Which modules have a picture, and the stamp central answers with. */
  images = new Map<string, string>();
  uploadAnswer: { status: number; body: unknown } | null = null;
  /** A pause (ms) before central answers the next read of a module's picture (the answer itself is worked out when it is asked), upload and remove. */
  statusDelayOnce = 0;
  statusStatus = 200;
  uploadDelay = 0;
  deleteDelay = 0;
  async handle(route: Route): Promise<void> {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const reply = (a: { status: number; contentType?: string; body: string }) => route.fulfill({ ...a, headers: CORS });
    const image = /^\/level\/([^/]+)\/image$/.exec(path);
    if (image) {
      const id = image[1];
      if (method === 'GET') {
        const stamp = this.images.get(id);
        const answer = this.statusStatus === 200 ? json(200, { error: false, data: { exists: stamp !== undefined, lastupdated: stamp ?? null } }) : json(this.statusStatus, { error: true, errormessage: 'x', fields: [] });
        const wait = this.statusDelayOnce;
        this.statusDelayOnce = 0;
        if (wait) await new Promise((done) => setTimeout(done, wait));
        return reply(answer);
      }
      this.calls.push({ method, path, body: req.postDataBuffer(), type: req.headers()['content-type'] ?? '' });
      if (method === 'POST') {
        if (this.uploadDelay) await new Promise((done) => setTimeout(done, this.uploadDelay));
        if (this.uploadAnswer) return reply(json(this.uploadAnswer.status, this.uploadAnswer.body));
        this.images.set(id, new Date().toISOString());
        return reply(json(200, { error: false, data: true }));
      }
      if (method === 'DELETE') {
        if (this.deleteDelay) await new Promise((done) => setTimeout(done, this.deleteDelay));
        this.images.delete(id);
        return reply(json(200, { error: false, data: true }));
      }
    }
    const t = /^\/curriculum\/tree\/(.+)$/.exec(path);
    if (method === 'GET' && t) return reply(json(200, { error: false, data: [tree()] }));
    const pub = /^\/curriculum\/publication\/(.+)$/.exec(path);
    if (method === 'GET' && pub) return reply(json(200, { error: false, data: { curriculumid: pub[1], publicationstatus: 'published', publishedat: null, changedsincepublish: true, problem: null, publicationid: null, pending: null, latest: null, translationcoverage: null } }));
    if (method === 'GET' && path === '/organisation/mine') return reply(json(200, { error: false, data: { organisationid: 'o-1', organisationname: 'Test Org', organisationpreset: 'company' } }));
    if (method === 'GET' && /^\/translations\//.test(path)) return reply(json(200, { error: false, data: { language: null, languages: [], rows: [] } }));
    return reply(json(200, { error: false, data: [] }));
  }
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function signedIn(page: Page, central: Central, permissions: string[] = PERMS): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const payload = { lmsuserid: 'u-1', lmsusername: 'author@example.com', firstname: 'Ana', lastname: 'Author', lmsuserrole: ADMIN_ROLE, permissions, organisationid: 'o-1', isplatform: false, iat: now, exp: now + 3600 };
  const [alg, p, h] = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature`.split('.');
  await page.addInitScript(([a, pp, hh]) => {
    for (const k of ['access', 'refresh']) {
      sessionStorage.setItem(`lms_${k}_alg`, a);
      sessionStorage.setItem(`lms_${k}_payload`, pp);
      sessionStorage.setItem(`lms_${k}_hash`, hh);
    }
  }, [alg, p, h]);
  await page.route(`${API_URL}/**`, (route) => central.handle(route));
}

const notices = (page: Page) => page.locator('.ant-notification-notice');
const settled = (page: Page) => page.evaluate(() => new Promise<void>((done) => setTimeout(done, 500)));
const shot = async (page: Page, name: string) => {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.evaluate(() => document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }));
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};
async function open(page: Page, node = 'level:m1'): Promise<void> {
  await page.goto(`/curriculum/workspace/c-1?node=${node}`);
  await expect(page.getByTestId('node-card')).toBeVisible();
}
/** Moves the page to another module by its row in the tree (no reload: the same card stays on the page). */
const switchTo = async (page: Page, node: string) => {
  await page.locator(`[data-testid="tree-row"][data-key="${node}"]`).click();
  await expect(page.locator(`[data-testid="tree-row"][data-key="${node}"]`)).toHaveAttribute('aria-selected', 'true');
};
/** Makes the browser's picture decoding slow, so a conversion takes `ms`. */
const slowConversion = (page: Page, ms: number) =>
  page.evaluate((wait) => {
    const w = window as unknown as { createImageBitmap: (...a: unknown[]) => Promise<unknown> };
    const original = w.createImageBitmap.bind(window);
    w.createImageBitmap = async (...a: unknown[]) => {
      await new Promise((done) => setTimeout(done, wait));
      return original(...a);
    };
  }, ms);

/** A picture drawn by the test: `wide` x `high`, red on its left half and transparent on its right (PNG), or a plain red (JPEG). */
async function drawn(page: Page, type: 'image/png' | 'image/jpeg', wide: number, high: number): Promise<Buffer> {
  const data = await page.evaluate(([t, w, h]) => {
    const c = document.createElement('canvas');
    c.width = w as number;
    c.height = h as number;
    const x = c.getContext('2d')!;
    x.fillStyle = '#cc0000';
    x.fillRect(0, 0, t === 'image/png' ? (w as number) / 2 : (w as number), h as number);
    return c.toDataURL(t as string, 0.9).split(',')[1];
  }, [type, wide, high] as const);
  return Buffer.from(data, 'base64');
}

/** The file part of a multipart body, as its bytes. */
function filePart(call: Call): Buffer {
  const boundary = /boundary=(.+)$/.exec(call.type)![1];
  const body = call.body!;
  const start = body.indexOf('\r\n\r\n') + 4;
  const end = body.lastIndexOf(Buffer.from(`\r\n--${boundary}`));
  return body.subarray(start, end);
}
const MEDIA = 'https://example.com';

test.describe('the workspace: the module image', () => {
  let central: Central;
  let jpeg: Buffer;
  test.beforeEach(async ({ page }) => {
    central = new Central();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('about:blank');
    jpeg = await drawn(page, 'image/jpeg', 640, 400);
    await page.route(`${MEDIA}/**`, (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: jpeg }));
    await signedIn(page, central);
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a module with no image shows an empty frame, Upload image and the fixed note; no Remove', async ({ page }) => {
    await open(page);
    await expect(page.getByTestId('module-image-card').getByRole('heading', { name: 'Module image' })).toBeVisible();
    await expect(page.getByTestId('module-image-empty')).toHaveText('No image yet.');
    await expect(page.getByTestId('module-image-preview')).toHaveCount(0);
    await expect(page.getByTestId('module-image-upload')).toHaveText('Upload image');
    await expect(page.getByTestId('module-image-remove')).toHaveCount(0);
    await expect(page.getByTestId('module-image-note')).toHaveText(NOTE);
    await shot(page, '9-module-without-image');
  });

  test('the image is its own card, below the module settings and above the lessons, not inside the settings card', async ({ page }) => {
    await open(page);
    await expect(page.getByTestId('node-card').getByTestId('module-image')).toHaveCount(0);
    const [settings, image, lessons] = await Promise.all(['node-card', 'module-image-card', 'node-children'].map((id) => page.getByTestId(id).boundingBox()));
    expect(image!.y).toBeGreaterThanOrEqual(settings!.y + settings!.height);
    expect(lessons!.y).toBeGreaterThanOrEqual(image!.y + image!.height);
  });

  test('a module with an image shows it in a 16:10 frame from the media address with a stamp, and Replace image and Remove', async ({ page }) => {
    central.images.set('m1', '2026-12-01T10:20:30.000Z');
    await open(page);
    const img = page.getByTestId('module-image-preview');
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute('src', `${MEDIA}/level-m1.jpg?v=${Date.parse('2026-12-01T10:20:30.000Z')}`);
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
    const frame = await page.getByTestId('module-image-frame').boundingBox();
    expect(Math.abs(frame!.width / frame!.height - 1.6)).toBeLessThan(0.02);
    await expect(page.getByTestId('module-image-upload')).toHaveText('Replace image');
    await expect(page.getByTestId('module-image-remove')).toHaveText('Remove');
    await expect(page.getByTestId('module-image-note')).toHaveText(NOTE);
    await shot(page, '9-module-with-image');
  });

  test('a grade card has no module image', async ({ page }) => {
    await open(page, 'grade:g1');
    await expect(page.getByTestId('node-card')).toBeVisible();
    await expect(page.getByTestId('module-image')).toHaveCount(0);
    expect(central.calls).toEqual([]);
  });

  test('a PNG with transparency is sent as one JPEG, at most 1600 px on its long side, on white', async ({ page }) => {
    await open(page);
    const png = await drawn(page, 'image/png', 2400, 1200);
    await page.getByTestId('module-image-input').setInputFiles({ name: 'ပုံ.png', mimeType: 'image/png', buffer: png });
    await expect(notices(page).filter({ hasText: `The image of ${M1} was saved.` })).toHaveCount(1);
    const posts = central.calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.path)).toEqual(['/level/m1/image']);
    const sent = filePart(posts[0]);
    expect([...sent.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(sent.length).toBeLessThan(5 * 1024 * 1024);
    // what was sent, decoded: its size, a pixel where the PNG was transparent and one where it was red
    const read = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const x = c.getContext('2d')!;
      x.drawImage(bmp, 0, 0);
      return { w: bmp.width, h: bmp.height, clear: [...x.getImageData(Math.floor(bmp.width * 0.75), 100, 1, 1).data], red: [...x.getImageData(Math.floor(bmp.width * 0.25), 100, 1, 1).data] };
    }, sent.toString('base64'));
    expect(read.w).toBe(1600);
    expect(read.h).toBe(800);
    expect(Math.min(read.clear[0], read.clear[1], read.clear[2])).toBeGreaterThan(240);
    expect(read.red[0]).toBeGreaterThan(150);
    expect(read.red[1]).toBeLessThan(90);
    // the field now shows a picture, with Replace and Remove, and the note
    await expect(page.getByTestId('module-image-preview')).toBeVisible();
    await expect(page.getByTestId('module-image-upload')).toHaveText('Replace image');
    await expect(page.getByTestId('module-image-remove')).toBeVisible();
  });

  test('a small JPEG keeps its size', async ({ page }) => {
    await open(page);
    await page.getByTestId('module-image-input').setInputFiles({ name: 'small.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect(notices(page).filter({ hasText: 'was saved' })).toHaveCount(1);
    const sent = filePart(central.calls.filter((c) => c.method === 'POST')[0]);
    const size = await page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }));
      return [bmp.width, bmp.height];
    }, sent.toString('base64'));
    expect(size).toEqual([640, 400]);
  });

  test('a file that is not a JPEG, PNG or WebP, or cannot be read as a picture, is refused here and nothing is sent', async ({ page }) => {
    await open(page);
    await page.getByTestId('module-image-input').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a picture') });
    await expect(notices(page).filter({ hasText: 'Choose a JPEG, PNG or WebP picture.' })).toHaveCount(1);
    await shot(page, '9-upload-refused');
    await page.getByTestId('module-image-input').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
    await expect(notices(page).filter({ hasText: "That file can't be read as a picture." })).toHaveCount(1);
    await settled(page);
    expect(central.calls).toEqual([]);
    await expect(page.getByTestId('module-image-empty')).toHaveText('No image yet.');
  });

  test('a refusal from central is said once and the field is unchanged', async ({ page }) => {
    central.uploadAnswer = { status: 400, body: { error: true, code: 'FILE_REJECTED', errormessage: 'The image must be a JPEG file.', fields: [] } };
    await open(page);
    await page.getByTestId('module-image-input').setInputFiles({ name: 'small.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect(notices(page)).toHaveCount(1);
    await settled(page);
    expect(await notices(page).count()).toBe(1);
    await expect(page.getByTestId('module-image-empty')).toHaveText('No image yet.');
    await expect(page.getByTestId('module-image-upload')).toHaveText('Upload image');
  });

  test('Remove asks first: Cancel sends nothing; Remove image sends one DELETE and the frame is empty again', async ({ page }) => {
    central.images.set('m1', '2026-12-01T10:20:30.000Z');
    await open(page);
    await page.getByTestId('module-image-remove').click();
    const dialog = page.getByTestId('module-image-confirm');
    await expect(dialog).toHaveAttribute('role', 'alertdialog');
    await expect(page.getByTestId('module-image-confirm-text')).toHaveText(`Remove the image of ${M1}? This applies at once.`);
    await expect(page.getByTestId('module-image-confirm-ok')).toBeFocused();
    await shot(page, '9-remove-confirm');
    await page.getByTestId('module-image-confirm-cancel').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('module-image-remove')).toBeFocused();
    expect(central.calls).toEqual([]);
    await page.getByTestId('module-image-remove').click();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(central.calls).toEqual([]);
    await page.getByTestId('module-image-remove').click();
    await page.getByTestId('module-image-confirm-ok').click();
    await expect(notices(page).filter({ hasText: `The image of ${M1} was removed.` })).toHaveCount(1);
    expect(central.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['DELETE /level/m1/image']);
    await expect(page.getByTestId('module-image-empty')).toHaveText('No image yet.');
    await expect(page.getByTestId('module-image-remove')).toHaveCount(0);
    await expect(page.getByTestId('module-image-upload')).toHaveText('Upload image');
  });

  test('without the right to update modules the picture shows and there are no buttons', async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.route(`${MEDIA}/**`, (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: jpeg }));
    await signedIn(page, central, PERMS.filter((p) => p !== 'update_level'));
    central.images.set('m1', '2026-12-01T10:20:30.000Z');
    await open(page);
    await expect(page.getByTestId('module-image-preview')).toBeVisible();
    await expect(page.getByTestId('module-image-upload')).toHaveCount(0);
    await expect(page.getByTestId('module-image-remove')).toHaveCount(0);
    await expect(page.getByTestId('module-image-note')).toHaveCount(0);
  });

  test('another module has its own picture: its address names its own id', async ({ page }) => {
    central.images.set('m2', '2026-12-02T00:00:00.000Z');
    await open(page, 'level:m2');
    await expect(page.getByTestId('module-image-preview')).toHaveAttribute('src', `${MEDIA}/level-m2.jpg?v=${Date.parse('2026-12-02T00:00:00.000Z')}`);
  });
  test('a picture chosen for a module goes to that module when the author moves to another during a slow conversion; the other card is not changed', async ({ page }) => {
    await open(page);
    await slowConversion(page, 1500);
    await page.getByTestId('module-image-input').setInputFiles({ name: 'ပုံ.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await switchTo(page, 'level:m2');
    await expect(page.getByTestId('node-name')).toHaveValue(M2);
    await expect(notices(page).filter({ hasText: `The image of ${M1} was saved.` })).toHaveCount(1);
    expect(central.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /level/m1/image']);
    // the card on the page is the other module's: still no picture, and no notice names it
    await expect(page.getByTestId('module-image-empty')).toHaveText('No image yet.');
    await expect(page.getByTestId('module-image-preview')).toHaveCount(0);
    await expect(page.getByTestId('module-image-upload')).toHaveText('Upload image');
    await expect(notices(page).filter({ hasText: M2 })).toHaveCount(0);
    // back on the first module the picture is there
    await switchTo(page, 'level:m1');
    await expect(page.getByTestId('module-image-preview')).toBeVisible();
  });

  test('the same during a slow upload: the picture is stored for the module it was chosen for, and the notice names it', async ({ page }) => {
    central.uploadDelay = 1500;
    await open(page);
    await page.getByTestId('module-image-input').setInputFiles({ name: 'ပုံ.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect.poll(() => central.calls.length).toBe(1);
    await switchTo(page, 'level:m2');
    await expect(notices(page).filter({ hasText: `The image of ${M1} was saved.` })).toHaveCount(1);
    expect(central.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /level/m1/image']);
    await expect(page.getByTestId('module-image-empty')).toHaveText('No image yet.');
    await expect(page.getByTestId('module-image-preview')).toHaveCount(0);
    await expect(page.getByTestId('module-image-remove')).toHaveCount(0);
    expect(central.images.has('m2')).toBe(false);
  });

  test('a removal during which the author moves to another module removes the first module\'s picture, names it, and leaves the other card as it was', async ({ page }) => {
    central.images.set('m1', '2026-12-01T10:20:30.000Z');
    central.images.set('m2', '2026-12-02T00:00:00.000Z');
    central.deleteDelay = 1500;
    await open(page);
    await page.getByTestId('module-image-remove').click();
    await page.getByTestId('module-image-confirm-ok').click();
    await expect.poll(() => central.calls.length).toBe(1);
    await switchTo(page, 'level:m2');
    await expect(notices(page).filter({ hasText: `The image of ${M1} was removed.` })).toHaveCount(1);
    expect(central.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['DELETE /level/m1/image']);
    expect(central.images.has('m1')).toBe(false);
    expect(central.images.has('m2')).toBe(true);
    await expect(page.getByTestId('module-image-preview')).toHaveAttribute('src', `${MEDIA}/level-m2.jpg?v=${Date.parse('2026-12-02T00:00:00.000Z')}`);
    await expect(page.getByTestId('module-image-remove')).toBeVisible();
  });

  test('a slow read of whether there is a picture that answers after an upload is ignored', async ({ page }) => {
    central.statusDelayOnce = 2500;
    await open(page);
    await page.getByTestId('module-image-input').setInputFiles({ name: 'small.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect(notices(page).filter({ hasText: `The image of ${M1} was saved.` })).toHaveCount(1);
    await expect(page.getByTestId('module-image-preview')).toBeVisible();
    // the read began before the upload and said "none": it answers now
    await page.waitForTimeout(3200);
    await expect(page.getByTestId('module-image-preview')).toBeVisible();
    await expect(page.getByTestId('module-image-upload')).toHaveText('Replace image');
    await expect(page.getByTestId('module-image-empty')).toHaveCount(0);
  });

  test('an upload for the first module that finishes while the second module\'s read is pending does not discard that read', async ({ page }) => {
    central.images.set('m2', '2026-12-02T00:00:00.000Z');
    central.uploadDelay = 1000;
    await open(page);
    await page.getByTestId('module-image-input').setInputFiles({ name: 'small.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect.poll(() => central.calls.length).toBe(1);
    central.statusDelayOnce = 2500;
    await switchTo(page, 'level:m2');
    await expect(notices(page).filter({ hasText: `The image of ${M1} was saved.` })).toHaveCount(1);
    // the second module's read is still pending: it answers afterwards, and is used
    await expect(page.getByTestId('module-image-preview')).toHaveAttribute('src', `${MEDIA}/level-m2.jpg?v=${Date.parse('2026-12-02T00:00:00.000Z')}`, { timeout: 6000 });
    await expect(page.getByTestId('module-image-upload')).toHaveText('Replace image');
    await expect(page.getByTestId('module-image-empty')).toHaveCount(0);
  });

  test('a removal for the first module that finishes while the second module\'s read is pending does not discard that read', async ({ page }) => {
    central.images.set('m1', '2026-12-01T10:20:30.000Z');
    central.images.set('m2', '2026-12-02T00:00:00.000Z');
    central.deleteDelay = 1000;
    await open(page);
    await page.getByTestId('module-image-remove').click();
    await page.getByTestId('module-image-confirm-ok').click();
    await expect.poll(() => central.calls.length).toBe(1);
    central.statusDelayOnce = 2500;
    await switchTo(page, 'level:m2');
    await expect(notices(page).filter({ hasText: `The image of ${M1} was removed.` })).toHaveCount(1);
    await expect(page.getByTestId('module-image-preview')).toHaveAttribute('src', `${MEDIA}/level-m2.jpg?v=${Date.parse('2026-12-02T00:00:00.000Z')}`, { timeout: 6000 });
    await expect(page.getByTestId('module-image-remove')).toBeVisible();
    await expect(page.getByTestId('module-image-empty')).toHaveCount(0);
  });

  test('after a removal, moving to another module and back: the new read answers late and is the one used', async ({ page }) => {
    central.images.set('m1', '2026-12-01T10:20:30.000Z');
    await open(page);
    await page.getByTestId('module-image-remove').click();
    await page.getByTestId('module-image-confirm-ok').click();
    await expect(notices(page).filter({ hasText: `The image of ${M1} was removed.` })).toHaveCount(1);
    await expect(page.getByTestId('module-image-empty')).toHaveText('No image yet.');
    await switchTo(page, 'level:m2');
    await expect(page.getByTestId('module-image-empty')).toHaveText('No image yet.');
    // someone else gives the first module a picture meanwhile; the read made on coming back answers late
    central.images.set('m1', '2026-12-05T08:00:00.000Z');
    central.statusDelayOnce = 1500;
    await switchTo(page, 'level:m1');
    await expect(page.getByTestId('module-image-preview')).toHaveAttribute('src', `${MEDIA}/level-m1.jpg?v=${Date.parse('2026-12-05T08:00:00.000Z')}`, { timeout: 6000 });
    await expect(page.getByTestId('module-image-upload')).toHaveText('Replace image');
  });

  test('a slow read for a module that is no longer selected does not change the module that is', async ({ page }) => {
    central.images.set('m1', '2026-12-01T10:20:30.000Z');
    central.statusDelayOnce = 2500;
    await open(page);
    await switchTo(page, 'level:m2');
    await expect(page.getByTestId('module-image-empty')).toHaveText('No image yet.');
    await page.waitForTimeout(3200);
    await expect(page.getByTestId('module-image-empty')).toHaveText('No image yet.');
    await expect(page.getByTestId('module-image-preview')).toHaveCount(0);
    await expect(page.getByTestId('module-image-upload')).toHaveText('Upload image');
  });

  test('replacing a picture changes the preview address, so the new one is fetched', async ({ page }) => {
    central.images.set('m1', '2026-12-01T10:20:30.000Z');
    await open(page);
    const img = page.getByTestId('module-image-preview');
    const before = `${MEDIA}/level-m1.jpg?v=${Date.parse('2026-12-01T10:20:30.000Z')}`;
    await expect(img).toHaveAttribute('src', before);
    await page.getByTestId('module-image-input').setInputFiles({ name: 'new.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect(notices(page).filter({ hasText: `The image of ${M1} was saved.` })).toHaveCount(1);
    const after = await img.getAttribute('src');
    expect(after).toMatch(new RegExp(`^${MEDIA.replace(/[.]/g, '\\.')}/level-m1\\.jpg\\?v=\\d+$`));
    expect(after).not.toBe(before);
    expect(Number(after!.split('?v=')[1])).toBeGreaterThan(Date.parse('2026-12-01T10:20:30.000Z'));
  });

  test('a preview that fails to load says the image could not be shown, never "No image yet.", and still offers Replace and Remove', async ({ page }) => {
    await page.route(`${MEDIA}/**`, (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'gone' }));
    central.images.set('m1', '2026-12-01T10:20:30.000Z');
    await open(page);
    await expect(page.getByTestId('module-image-broken')).toHaveText("The image couldn't be shown.");
    await expect(page.getByTestId('module-image-empty')).toHaveCount(0);
    await expect(page.getByTestId('module-image-card')).not.toContainText('No image yet.');
    await expect(page.getByTestId('module-image-upload')).toHaveText('Replace image');
    await expect(page.getByTestId('module-image-remove')).toBeVisible();
    await shot(page, '9-preview-failed');
  });

  test('a read of whether there is a picture that fails says so, and offers both Upload and Remove', async ({ page }) => {
    central.statusStatus = 500;
    await open(page);
    await expect(page.getByTestId('module-image-empty')).toHaveText("Couldn't check whether this module has an image.");
    await expect(page.getByTestId('module-image-upload')).toHaveText('Upload image');
    await expect(page.getByTestId('module-image-remove')).toBeVisible();
    await expect(page.getByTestId('module-image-card')).not.toContainText('No image yet.');
    // Remove asks first, in the same words
    await page.getByTestId('module-image-remove').click();
    await expect(page.getByTestId('module-image-confirm-text')).toHaveText(`Remove the image of ${M1}? This applies at once.`);
  });
});
