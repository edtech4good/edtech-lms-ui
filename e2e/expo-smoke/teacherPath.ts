/**
 * The teacher's pages of the learner app, in Khmer and in both designs.
 * phone-teacher-path.spec.ts and teacher-path.spec.ts run them at their own
 * window sizes.
 *
 * Every test here but the one in `teacherRealServerTests` answers all of the
 * app's requests itself, with the invented classes of teacherAnswers.ts, so it
 * signs nobody in on the server and leaves nothing behind. The design follows
 * the sign-in's answer (the token's `uitheme`) and the school's branding.
 */
import { test, expect, Page, Locator, Route } from "@playwright/test";
import {
  ANY_BACK,
  CORPORATE_STUDENT,
  CORPORATE_TEACHER,
  KIDS_TEACHER,
  KM,
  KIDS_TEACHERS_LEARNER,
  goToFirstDcrsLessonActivities,
  waitForPressesToArm,
} from "./fixtures";
import { answer, questionOnScreen, questionsIn, Question } from "./kidsPath";
import { expectInWindow } from "./layout";
import { T, t } from "./teacherTexts";
import * as A from "./teacherAnswers";
import type { Design } from "./teacherAnswers";

export const DESIGNS: Design[] = ["kids", "corporate"];
export const otherDesign = (design: Design): Design => (design === "kids" ? "corporate" : "kids");

const { L, CLASS, MODULE, LESSON, QUIZ, QUIZ_NAME } = A;

// ---- the server, invented -----------------------------------------------------------------------------------------

export interface Invented {
  /** While set, the teacher routes that match it get no answer at all. */
  down: RegExp | null;
  /** Ids that are answered "not found". */
  gone: Set<string>;
  /** While set, the teacher routes wait for it before they answer. */
  held: Promise<void> | null;
  /** Changes an answer before it is sent. */
  change: ((path: string, data: any) => void) | null;
  /** The teacher routes asked for, in order. */
  asked: string[];
  /** Every request that left the app's own address, in order (no preflights). */
  requests: { method: string; path: string }[];
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
};

const encode = (value: object) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
const claimsOf = (header: string | undefined): any =>
  JSON.parse(Buffer.from((header ?? "").split(".")[1] ?? "e30", "base64url").toString("utf8"));

function tokenFor(who: Omit<A.Teacher, "classes" | "learnersOf">, design: Design, role: 3 | 4 = 3): string {
  return [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({
      sub: who.schooluserid,
      schooluserid: who.schooluserid,
      studentid: who.schooluserid,
      schoolusername: who.username,
      schooluserrole: role,
      studentfirstname: who.firstname,
      studentlastname: role === 3 ? "Teacher" : "Learner",
      schoolname: who.schoolname,
      uitheme: design,
      is_teacher_acc: role === 3,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
    "invented",
  ].join(".");
}

/**
 * Answers every request that leaves the app's own address. Nothing reaches the
 * student API, so no sign-in of the suite's accounts is ended.
 */
export async function inventServer(page: Page, design: Design): Promise<Invented> {
  const server: Invented = { down: null, gone: new Set(), held: null, change: null, asked: [], requests: [] };
  const teachers = [
    { teacher: A.FIRST_TEACHER, design },
    { teacher: A.SECOND_TEACHER, design: otherDesign(design) },
  ];
  const appOrigin = new URL(test.info().project.use.baseURL!).origin;
  const send = (route: Route, data: unknown, status = 200) =>
    route.fulfill({ status, headers: CORS, json: status === 200 ? { data, error: false } : { data: false, error: true } });

  await page.route(
    (url) => url.origin !== appOrigin,
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      server.requests.push({ method: request.method(), path });
      // A teacher route that is down is counted as asked for first (below).
      if (server.down?.test(path) && !path.startsWith("/teacher/"))
        return route.abort("internetdisconnected").catch(() => undefined);

      if (path.endsWith("/auth/login")) {
        const typed = request.postDataJSON()?.studentusername;
        if (typed === A.INVENTED_LEARNER.username)
          return send(route, { accessToken: tokenFor(A.INVENTED_LEARNER, design, 4) });
        const found = teachers.find((x) => x.teacher.username === typed);
        if (!found) return send(route, false, 401);
        return send(route, { accessToken: tokenFor(found.teacher, found.design) });
      }
      if (path.endsWith("/school/branding")) {
        const found = teachers.find((x) => x.teacher.schoolname === url.searchParams.get("schoolname"));
        return send(route, { uitheme: found?.design ?? design, brandingconfig: null });
      }
      // The lesson's own routes, as the preview reads them.
      const [, first, second, third, fourth] = path.split("/");
      if (first === "lesson" && third === "learning") {
        const lesson = A.lessonContent(second);
        server.change?.(path, lesson);
        return send(route, lesson);
      }
      if (first === "question" && second === "practice") return send(route, A.practiceQuestions());
      if (first === "question" && second === "quiz") return send(route, A.quizQuestions(third));
      if (first === "question" && second === "level") return send(route, A.levelQuestions(fourth ?? third));
      if (!path.startsWith("/teacher/")) return send(route, {});

      server.asked.push(path);
      if (server.held) await server.held;
      if (server.down?.test(path)) return route.abort("internetdisconnected").catch(() => undefined);
      const who = claimsOf(request.headers()["authorization"]).sub;
      const teacher = teachers.find((x) => x.teacher.schooluserid === who)?.teacher;
      if (!teacher) return send(route, false, 401);
      const [, , kind, id, part, partId, last] = path.split("/");
      if (server.gone.has(id) || server.gone.has(partId)) return send(route, false, 404);
      const now = Date.now();
      let data: unknown;
      if (kind === "classes" && !id) data = A.classesAnswer(teacher, now);
      else if (kind === "learners") data = A.learnerAnswer(teacher, id, now);
      else if (part === "overview") data = A.overviewAnswer(teacher, id, now);
      else if (part === "modules" && last === "quiz") data = A.moduleQuizAnswer(teacher, id, partId, now);
      else if (part === "modules") data = A.moduleAnswer(teacher, id, partId, now);
      else if (part === "lessons") data = A.lessonAnswer(teacher, id, partId, now);
      else return send(route, false, 404);
      server.change?.(path, data);
      return send(route, data).catch(() => undefined);
    }
  );
  return server;
}

// ---- the app ------------------------------------------------------------------------------------------------------

export const see = (page: Page, testid: string): Locator => page.getByTestId(testid).filter({ visible: true });
export const startingWith = (page: Page, prefix: string): Locator =>
  page.locator(`[data-testid^="${prefix}"]`).filter({ visible: true });

/**
 * The first part of each row's spoken sentence, who or what the row is, where
 * the row also draws it; else what it draws instead.
 */
export const firstWords = (rows: Locator) =>
  rows.evaluateAll((all) =>
    all.map((el) => {
      const said = (el.getAttribute("aria-label") ?? "").split(", ")[0];
      const shown = (el as HTMLElement).innerText.split("\n").map((line) => line.trim());
      return shown.includes(said) ? said : `${said}, but shown: ${shown.slice(0, 3).join(" / ")}`;
    })
  );

/**
 * What the eye gets of something read as one sentence: its texts, without the
 * sentence a screen reader is given instead.
 */
export const drawn = (box: Locator) => box.locator('[aria-hidden="true"]').first();
/** A number, a name or a word, drawn as a text of its own. */
const expectDrawn = (box: Locator, text: string) =>
  expect(box.getByText(text, { exact: true }).first()).toBeVisible();
const idsOf = (rows: Locator) =>
  rows.evaluateAll((all) => all.map((el) => el.getAttribute("data-testid")!.slice(-36)));

export const learnerRow = (page: Page, who: { studentid: string }) => see(page, `teacher-learner-${who.studentid}`);
export const learnerRows = (page: Page) => startingWith(page, "teacher-learner-a1");

/** The names listed, top to bottom. A long list draws its last rows once it is scrolled to them. */
async function listed(page: Page, read: (rows: Locator) => Promise<string[]> = firstWords) {
  const rows = learnerRows(page);
  if ((await rows.count()) > 0) await rows.last().scrollIntoViewIfNeeded({ timeout: 1_000 }).catch(() => undefined);
  return read(rows);
}

export type Section = "class" | "learners" | "scores" | "profile";

export const sectionName = (design: Design, section: Section) =>
  section === "class"
    ? T[design === "kids" ? "teacher.nav.class" : "teacher.nav.cohort"]
    : section === "profile"
      ? T["drawer.profile"]
      : T[`teacher.nav.${section}`];

/** The corporate design on a narrow window has a tab bar; kids always a menu. */
export const hasTabs = (page: Page, design: Design) => design === "corporate" && page.viewportSize()!.width < 768;

/** A button of the corporate design's side menu. */
function sideButton(page: Page, design: Design, section: Section) {
  const block = section === "profile" && page.viewportSize()!.width >= 1280;
  const name = block ? new RegExp(`${T["drawer.profileAndSettings"]}$`) : sectionName(design, section);
  return page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
}

export async function openMenu(page: Page) {
  await page.getByTestId("menu-button").filter({ visible: true }).last().click();
  return page.getByTestId("kids-menu");
}

export async function go(page: Page, design: Design, section: Section) {
  if (design === "kids") {
    const menu = await openMenu(page);
    await menu.getByRole("button", { name: sectionName(design, section), exact: true }).click();
  } else if (hasTabs(page, design)) {
    await page.getByTestId(`tab-teacher-${section}`).click();
  } else {
    await sideButton(page, design, section).click();
  }
  const path = { class: "/teacher", learners: "/teacher/learners", scores: "/teacher/scores", profile: "/teacher/profile" };
  await expect(page).toHaveURL(new RegExp(`${path[section]}/?(\\?.*)?$`));
}

export const back = (page: Page) => page.getByRole("button", { name: ANY_BACK }).filter({ visible: true }).first().click();

/** Fills the sign-in form that is on screen, without loading the app anew. */
export async function fillSignIn(page: Page, username: string, password: string) {
  await page.locator('input[type="text"]').filter({ visible: true }).first().fill(username);
  await page.locator('input[type="password"]').filter({ visible: true }).first().fill(password);
  // The sign-in button is worded by the design the device was last left in.
  const words = new RegExp(`^(${T["screen.login.loginButton"]}|${T["screen.login.signInButton"]})$`);
  await page.getByText(words).filter({ visible: true }).click();
  await page.waitForURL(/\/teacher$/, { timeout: 15_000 });
}

export async function signIn(page: Page, teacher: A.Teacher = A.FIRST_TEACHER) {
  await page.goto("/");
  await fillSignIn(page, teacher.username, "invented");
}

/** Signs the first invented teacher in and waits for My class. */
export async function openMyClass(page: Page) {
  await signIn(page);
  await expect(see(page, "teacher-class-stats")).toBeVisible();
}

export async function openLearners(page: Page, design: Design) {
  await openMyClass(page);
  await go(page, design, "learners");
  await expect(learnerRows(page).first()).toBeVisible();
}

async function openLearner(page: Page, design: Design, who: { studentid: string }) {
  await openLearners(page, design);
  await learnerRow(page, who).click();
  await expect(page).toHaveURL(new RegExp(`/teacher/learners/${who.studentid}`));
}

export async function openScores(page: Page, design: Design) {
  await openMyClass(page);
  await go(page, design, "scores");
  await expect(see(page, `scores-lesson-${LESSON.counting.lessonid}`)).toBeVisible();
}

export async function openLesson(page: Page, design: Design, lesson: { lessonid: string }) {
  await openScores(page, design);
  await see(page, `scores-lesson-${lesson.lessonid}`).click();
  await expect(page).toHaveURL(new RegExp(`/teacher/scores/${lesson.lessonid}`));
  await expect(see(page, "quiz-learners")).toBeVisible();
}

export async function openModuleQuiz(page: Page, design: Design) {
  await openScores(page, design);
  await see(page, "scores-module-quiz").click();
  await expect(page).toHaveURL(new RegExp(`/teacher/scores/module/${MODULE.main.levelid}`));
  await expect(see(page, "quiz-learners")).toBeVisible();
}

export async function choose(page: Page, chooser: string, option: string) {
  await see(page, chooser).click();
  await page.getByTestId(`${chooser}-dialog-option-${option}`).click();
  await expect(page.getByTestId(`${chooser}-dialog`)).toHaveCount(0);
}

/** The time of day in the line at the foot of a page, which says how old its answer is. */
export async function clockOfPage(page: Page) {
  const line = see(page, "teacher-as-of");
  await expect(line).toHaveText(/\d{1,2}:\d{2}/);
  return (await line.innerText()).match(/\d{1,2}:\d{2}/)![0];
}

/** Nothing that plays is ever asked for, whatever a page holds. */
export async function neverPlay(page: Page) {
  await page.route(/\.(mp4|m4v|webm|mov|mp3|m4a|wav|ogg)(\?|$)/i, (route) => route.abort());
}

const quizRowsOf = (page: Page) => startingWith(page, "quiz-learner-");
const questionNumbers = (page: Page) =>
  startingWith(page, "quiz-question-")
    .filter({ hasText: T["teacher.questions.number"].split("{{")[0] })
    .evaluateAll((all) => all.map((el) => Number(el.getAttribute("data-testid")!.split("-").pop())));

/**
 * No text of the page on screen leaves the window to a side, lies over another
 * text, or spills out of its own box. What scrolls sideways on purpose (the
 * table of a module) may continue beyond the window.
 */
export async function expectTidy(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const wrong: string[] = [];
        const found: { el: Element; text: string; x: number; y: number; r: number; b: number }[] = [];
        for (const el of Array.from(document.querySelectorAll<HTMLElement>("div, span, h1, h2, h3, input"))) {
          const own = Array.from(el.childNodes).some((c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim());
          if (!own && el.tagName !== "INPUT") continue;
          if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
          if (el.closest('[data-testid="kids-menu"]')) continue;
          const box = el.getBoundingClientRect();
          // The sentences only a screen reader gets are one point large.
          if (box.width <= 2 || box.height <= 2) continue;
          const text = (el.textContent ?? "").trim().slice(0, 30) || el.tagName;
          const sideways = !!el.closest('[data-testid="glance-scroll"]');
          if (!sideways && (box.left < -0.5 || box.right > innerWidth + 0.5)) {
            wrong.push(`outside: ${text} ${Math.round(box.left)}..${Math.round(box.right)}`);
          }
          if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).overflowX === "visible") {
            wrong.push(`spills: ${text} ${el.scrollWidth} in ${el.clientWidth}`);
          }
          // What a scroller has cut away covers nothing.
          let { left, top, right, bottom } = box;
          // A Khmer text keeps room below for its lowest signs: a padding, and
          // the same as a negative margin so that nothing moves. That room, and
          // no more, lies under the next text on purpose.
          const { paddingBottom, marginBottom } = getComputedStyle(el);
          bottom -= Math.min(parseFloat(paddingBottom) || 0, Math.max(0, -(parseFloat(marginBottom) || 0)));
          for (let up = el.parentElement; up; up = up.parentElement) {
            const style = getComputedStyle(up);
            if (style.overflowX === "visible" && style.overflowY === "visible") continue;
            const clip = up.getBoundingClientRect();
            left = Math.max(left, clip.left);
            top = Math.max(top, clip.top);
            right = Math.min(right, clip.right);
            bottom = Math.min(bottom, clip.bottom);
          }
          if (right - left <= 1 || bottom - top <= 1) continue;
          found.push({ el, text, x: left, y: top, r: right, b: bottom });
        }
        // The names of the table stay put while its columns pass behind them.
        const pinned = (el: Element) => !!el.closest('[role="rowheader"]');
        found.forEach((a, i) =>
          found.slice(i + 1).forEach((c) => {
            if (a.el.contains(c.el) || c.el.contains(a.el) || pinned(a.el) !== pinned(c.el)) return;
            const x = Math.min(a.r, c.r) - Math.max(a.x, c.x);
            const y = Math.min(a.b, c.b) - Math.max(a.y, c.y);
            if (x > 1.5 && y > 1.5) wrong.push(`over: "${a.text}" and "${c.text}"`);
          })
        );
        if (found.length < 3) wrong.push("no page to look at");
        return wrong;
      })
    )
    .toEqual([]);
}

/** Every scroller of the page, and the window, to the top or to the end. */
const scrollAll = (page: Page, end: boolean) =>
  page.evaluate((toEnd) => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("*"))) {
      if (el.scrollHeight <= el.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue;
      el.scrollTop = toEnd ? el.scrollHeight : 0;
    }
    window.scrollTo(0, toEnd ? document.body.scrollHeight : 0);
  }, end);

/**
 * The page in a tall window, where a scroller cuts no text off, and then at the
 * height a person has: at its top and at its end, where a line pinned to the
 * window lies over the page.
 */
async function expectTidyAtBothHeights(page: Page, width: number) {
  await expectTidy(page);
  await page.setViewportSize({ width, height: width < 768 ? 844 : 800 });
  for (const end of [false, true]) {
    await scrollAll(page, end);
    // Two drawn frames: by then the app has heard of the new height.
    await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
    await expectTidy(page);
  }
  await scrollAll(page, false);
  await page.setViewportSize({ width, height: 4000 });
}

// ---- the path -----------------------------------------------------------------------------------------------------

export function teacherPathTests(size: { width: number; height: number }, widths: number[]) {
  const wide = size.width >= 768;

  test.use({ viewport: size });
  test.describe.configure({ timeout: 90_000 });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  for (const design of DESIGNS) {
    test.describe(`${design} design`, () => {
      const corporate = design === "corporate";
      const hardWord = T[corporate ? "teacher.scores.hardCohort" : "teacher.scores.hardClass"];
      let server: Invented;

      test.beforeEach(async ({ page }) => {
        server = await inventServer(page, design);
      });

      test("signing in as a teacher opens My class with the teacher's places only", async ({ page }) => {
        await openMyClass(page);
        await expect(page).toHaveURL(/\/teacher$/);
        const places = (["class", "learners", "scores", "profile"] as const).map((s) => sectionName(design, s));
        const learners = [T["drawer.home"], T["screen.myProgress.title"], T["drawer.library"]];
        if (design === "kids") {
          const menu = await openMenu(page);
          await expect
            .poll(() => menu.getByRole("button").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label"))))
            .toEqual([...places, T["drawer.logout"]]);
        } else if (hasTabs(page, design)) {
          await expect(startingWith(page, "tab-")).toHaveText(places.map((p) => new RegExp(p)));
        } else {
          for (const section of ["class", "learners", "scores", "profile"] as const) {
            await expect(sideButton(page, design, section)).toBeVisible();
          }
          for (const name of learners) {
            await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
          }
        }
        await expect(page.getByTestId("tab-progress")).toHaveCount(0);
      });

      test("My class: three numbers, those to look at, a learner and back, and See all", async ({ page }) => {
        await openMyClass(page);
        await expectDrawn(see(page, "teacher-stat-learners"), "12");
        await expectDrawn(see(page, "teacher-stat-active"), "7");
        await expectDrawn(see(page, "teacher-stat-done"), "42%");
        await expectDrawn(see(page, "teacher-recent-lessons"), "9");
        await expectDrawn(see(page, "teacher-recent-quizzes"), "14");

        const look = startingWith(page, "teacher-look-a1");
        await expect.poll(() => look.evaluateAll((all) => all.map((el) => el.getAttribute("data-testid")))).toEqual(
          [L.sokhaK, L.sokhaM, L.vuthy].map((l) => `teacher-look-${l.studentid}`)
        );
        await expect(look.first()).toContainText(t("teacher.reason.stuckLesson", { n: 4, count: 5, best: 40 }));
        await expect(look.last()).toContainText(t("teacher.reason.inactive", { count: 20 }));

        await look.last().click();
        await expect(page).toHaveURL(new RegExp(`/teacher/learners/${L.vuthy.studentid}`));
        await back(page);
        await expect(page).toHaveURL(/\/teacher$/);

        await page.getByText(t("teacher.look.seeAll", { count: 6 }), { exact: true }).click();
        await expect(page).toHaveURL(/\/teacher\/learners/);
        await expect(see(page, "teacher-sort-look")).toHaveAttribute("aria-checked", "true");
        await expect.poll(() => listed(page).then((n) => n.slice(0, 6))).toEqual(
          [L.sokhaK, L.sokhaM, L.vuthy, L.bora, L.long, L.chantha].map((l) => l.firstname)
        );
      });

      test("Learners: part of a username, part of a Khmer name, and nobody", async ({ page }) => {
        await openLearners(page, design);
        await expect.poll(async () => (await listed(page)).length).toBe(12);
        const field = page.getByTestId("teacher-search").filter({ visible: true });

        await field.fill("THY.P");
        await expect.poll(() => firstWords(learnerRows(page))).toEqual([L.rithy.firstname]);
        await field.fill("ន់ថ");
        await expect.poll(() => firstWords(learnerRows(page))).toEqual([L.chantha.firstname]);
        await field.fill("zzqx");
        await expect(learnerRows(page)).toHaveCount(0);
        await expect(see(page, "teacher-search-result")).toHaveText(t("teacher.learners.noMatch", { text: "zzqx" }));
        await field.fill("");
        await expect.poll(async () => (await listed(page)).length).toBe(12);
      });

      test("Learners: each order, and it stays after a learner and back", async ({ page }) => {
        await openLearners(page, design);
        const names = () => listed(page);
        const byName = [
          "Anna", "Bora", "dina.nofirst", "Maximiliana Alexandrina Montgomery-Featherstonehaugh", "រិទ្ធី", "សុខា",
          "សុខា", "ចាន់ថា", "Vuthy", "Mony", "Kanha", "Pisey",
        ];
        await expect.poll(names).toEqual(byName);
        // Each row draws when the learner was last active and how far they are.
        const rows: Array<[{ studentid: string }, string, number, number]> = [
          [L.anna, T["teacher.when.yesterday"], 8, 10],
          [L.bora, t("teacher.when.daysAgo", { count: 12 }), 3, 10],
          [L.long, T["teacher.when.never"], 0, 10],
        ];
        for (const [who, when, done, total] of rows) {
          const row = see(page, `teacher-learner-${who.studentid}`);
          await expectDrawn(row, when);
          await expectDrawn(row, t("screen.myProgress.lessonsOfTotal", { done, total }));
        }

        const [a, b, d, lo, r, k, m, c, v, mo, ka, p] = Object.values(L).map((l) => l.studentid);
        const ids = () => listed(page, idsOf);
        const inNameOrder = [a, b, d, lo, r, k, m, c, v, mo, ka, p];
        const orders: Array<[string, string[]]> = [
          // Stuck (most tries first), then inactive (longest first), then not started; then everybody else.
          ["look", [k, m, v, b, lo, c, a, d, r, mo, ka, p]],
          // The smallest part of their own lessons first; without lessons last.
          ["progress", [lo, c, p, v, b, m, d, k, mo, a, r, ka]],
          // Never first of all, then the longest ago.
          ["active", [lo, c, ka, v, b, mo, p, m, d, k, a, r]],
          ["name", inNameOrder],
        ];
        for (const [sort, expected] of orders) {
          await see(page, `teacher-sort-${sort}`).click();
          await expect.poll(ids, sort).toEqual(expected);
        }
        await expect.poll(names).toEqual(byName);

        await see(page, "teacher-sort-progress").click();
        await expect.poll(ids).toEqual(orders[1][1]);
        await learnerRows(page).first().scrollIntoViewIfNeeded();
        await learnerRows(page).first().click();
        await expect(page).toHaveURL(/\/teacher\/learners\/a1/);
        await back(page);
        await expect(page).toHaveURL(/\/teacher\/learners\/?$/);
        await expect(see(page, "teacher-sort-progress")).toHaveAttribute("aria-checked", "true");
        await expect.poll(ids).toEqual(orders[1][1]);
      });

      test("One learner: where they are, a module that is done, the quizzes newest first", async ({ page }) => {
        await openLearner(page, design, L.sokhaK);
        await expect(see(page, "teacher-learner-percent")).toHaveText("57%");
        const summary = drawn(see(page, "teacher-learner-summary"));
        await expect(summary).toContainText(t("screen.myProgress.lessonsOfTotal", { done: 8, total: 14 }));
        await expect(summary).toContainText(
          t("teacher.lastActive", { when: t("teacher.when.daysAgo", { count: 2 }) })
        );
        await expect(see(page, "teacher-learner-reason")).toHaveText(
          [t("teacher.reason.stuckLesson", { n: 4, count: 5, best: 40 })].map((r) => new RegExp(`${r}$`))
        );

        const modules = see(page, "teacher-module-row");
        await expect(modules).toHaveCount(3);
        await expect(drawn(modules.nth(0))).toContainText(MODULE.first.levelname);
        await expect(drawn(modules.nth(0))).toContainText(T["screen.lesson.status.done"]);
        await expect(modules.nth(1)).not.toContainText(T["screen.lesson.status.done"]);
        await expect(drawn(modules.nth(2))).toContainText(T["screen.lesson.status.todo"]);

        const quizzes = see(page, "teacher-quiz-row");
        const chip = T["screen.level.moduleQuiz.chip"];
        const firstName = (n: number) => `Invented first ${n}`;
        const newestFirst = [
          LESSON.hard.lessonname, LESSON.twoQuizzes.lessonname, LESSON.twoQuizzes.lessonname, chip,
          ...[8, 7, 6, 5, 4, 3, 2, 1].map(firstName),
        ];
        const startingEach = (names: string[]) => names.map((name) => new RegExp(`^${name}`));
        await expect(quizzes).toHaveText(startingEach(newestFirst.slice(0, 10)));
        await expect(drawn(quizzes.first())).toContainText("40%");
        await expect(drawn(quizzes.first())).toContainText(T["teacher.notYet"]);
        await expect(drawn(quizzes.nth(3))).toContainText("90%");
        await expect(drawn(quizzes.nth(3))).toContainText(T["teacher.passed"]);

        await expect(see(page, "teacher-quiz-show-all")).toContainText(t("teacher.showAll", { count: 12 }));
        await see(page, "teacher-quiz-show-all").click();
        await expect(quizzes).toHaveText(startingEach(newestFirst));
        for (const list of ["teacher-learner-awards", "teacher-learner-certificates"]) {
          const rows = see(page, list).locator('[aria-hidden="true"]');
          await expect(rows.filter({ hasText: MODULE.first.levelname }).first()).toBeVisible();
        }
      });

      test("One learner: two quizzes of one lesson each start with their own name", async ({ page }) => {
        await openLearner(page, design, L.sokhaK);
        const quizzes = see(page, "teacher-quiz-row");
        await expect(drawn(quizzes.nth(1))).toContainText(QUIZ_NAME.twoA);
        await expect(drawn(quizzes.nth(2))).toContainText(QUIZ_NAME.twoB);
        // A lesson of which only one quiz was tried adds no name.
        await expect(quizzes.nth(0)).not.toContainText("Invented hard quiz");
      });

      test("One learner: a module says Not started only when no quiz of it was tried", async ({ page }) => {
        await openLearner(page, design, L.sokhaK);
        const modules = see(page, "teacher-module-row");
        await expect(drawn(modules.nth(1))).toContainText(t("screen.myProgress.lessonsOfTotal", { done: 0, total: 4 }));
        await expect(modules.nth(1)).not.toContainText(T["screen.lesson.status.todo"]);
        await expect(drawn(modules.nth(2))).toContainText(T["screen.lesson.status.todo"]);
      });

      test("Scores: where most learners are, another choice kept, a hard lesson, one without a quiz", async ({ page }) => {
        await openScores(page, design);
        const chooser = see(page, "module-choice");
        await expect(chooser).toContainText(MODULE.main.levelname);

        await expect(page.getByTestId(`scores-lesson-${LESSON.hard.lessonid}-hard`)).toHaveText(hardWord);
        await expect(page.getByTestId(`scores-lesson-${LESSON.counting.lessonid}-hard`)).toHaveCount(0);
        const counting = see(page, `scores-lesson-${LESSON.counting.lessonid}`);
        await expect(counting).toContainText(t("teacher.scores.passedOf", { passed: 5, total: 12 }));
        await expect(counting).toContainText(t("teacher.scores.average", { average: 87 }));
        const without = see(page, `scores-lesson-${LESSON.noQuiz.lessonid}`);
        await expect(without).toContainText(T["teacher.scores.noQuiz"]);
        await expect(counting).toHaveAttribute("role", "button");

        await choose(page, "module-choice", MODULE.first.levelid);
        await expect(chooser).toContainText(MODULE.first.levelname);
        await go(page, design, "class");
        await go(page, design, "scores");
        await expect(chooser).toContainText(MODULE.first.levelname);
        await expect(page.getByText("Invented first 1", { exact: true }).filter({ visible: true })).toBeVisible();
      });

      test("One lesson: the four choices, the hardest questions, a learner and back", async ({ page }) => {
        await openLesson(page, design, LESSON.counting);
        const names = () => firstWords(quizRowsOf(page));
        const ids = () => idsOf(quizRowsOf(page));
        const idOf = (l: { studentid: string }) => l.studentid;
        const passed = [L.anna, L.rithy, L.pisey, L.mony, L.dina].map(idOf);
        const notYet = [L.sokhaM, L.bora].map(idOf);
        const untried = [L.long, L.sokhaK, L.chantha, L.vuthy, L.kanha].map(idOf);
        const byId = { all: [...passed, ...notYet, ...untried], passed, notYet, notTried: untried };
        const anna = "Anna", rithy = L.rithy.firstname, pisey = "Pisey", mony = "Mony", dina = "dina.nofirst";
        const sokha = "សុខា", bora = "Bora";
        const notTried = [L.long.firstname, sokha, L.chantha.firstname, "Vuthy", "Kanha"];
        const shows: Array<[string, "all" | "passed" | "notYet" | "notTried", string[]]> = [
          ["all", "all", [anna, rithy, pisey, mony, dina, sokha, bora, ...notTried]],
          ["passed", "passed", [anna, rithy, pisey, mony, dina]],
          ["notYet", "notYet", [sokha, bora]],
          ["notTried", "notTried", notTried],
        ];
        for (const [id, key, expected] of shows) {
          const chip = see(page, `quiz-filter-${id}`);
          await expect(chip).toHaveText(t(`teacher.filter.${key}`, { count: expected.length }));
          await chip.click();
          await expect.poll(names, id).toEqual(expected);
          await expect.poll(ids, id).toEqual(byId[key]);
        }
        await see(page, "quiz-filter-all").click();
        // 79.6 is not a pass, and does not read as one.
        await expect(see(page, `quiz-learner-${L.sokhaM.studentid}`)).toContainText("79%");
        await expect(see(page, `quiz-learner-${L.sokhaM.studentid}`)).toContainText(T["teacher.notYet"]);

        await expect.poll(() => questionNumbers(page)).toEqual(A.MISSED_IN_COUNTING.slice(0, 5));
        const blank = see(page, "quiz-question-1");
        await expect(blank).toContainText("Four and one make _____.");
        await expect(blank).toContainText(t("teacher.questions.right", { right: 2, tried: 7 }));
        await see(page, "quiz-questions-all").click();
        await expect.poll(() => questionNumbers(page)).toEqual(A.MISSED_IN_COUNTING);

        await see(page, `quiz-learner-${L.mony.studentid}`).click();
        await expect(page).toHaveURL(new RegExp(`/teacher/learners/${L.mony.studentid}`));
        await back(page);
        await expect(page).toHaveURL(new RegExp(`/teacher/scores/${LESSON.counting.lessonid}`));
        await expect(see(page, "quiz-learners")).toBeVisible();
      });

      test("One lesson with two quizzes: the second changes the learners and the questions", async ({ page }) => {
        await openLesson(page, design, LESSON.twoQuizzes);
        const first = see(page, `quiz-choice-${QUIZ.twoA}`);
        await expect(first).toHaveAttribute("aria-checked", "true");
        await expect(first).toHaveText(QUIZ_NAME.twoA);
        await see(page, "quiz-filter-passed").click();
        await expect.poll(() => firstWords(quizRowsOf(page))).toEqual(["Anna", "dina.nofirst"].sort());
        await expect(see(page, "quiz-questions")).toContainText("Quiz A, first question");

        await see(page, `quiz-choice-${QUIZ.twoB}`).click();
        await expect(see(page, `quiz-choice-${QUIZ.twoB}`)).toHaveAttribute("aria-checked", "true");
        await see(page, "quiz-filter-passed").click();
        await expect.poll(() => firstWords(quizRowsOf(page))).toEqual([L.rithy.firstname]);
        await expect(see(page, "quiz-questions")).toContainText("Quiz B, first question");
        await expect(see(page, "quiz-questions")).not.toContainText("Quiz A, first question");
      });

      test("the module quiz: its learners and questions, and back to Scores", async ({ page }) => {
        await openModuleQuiz(page, design);
        await expect(see(page, "quiz-filter-passed")).toHaveText(t("teacher.filter.passed", { count: 2 }));
        await expect(see(page, "quiz-filter-notTried")).toHaveText(t("teacher.filter.notTried", { count: 9 }));
        await see(page, "quiz-filter-passed").click();
        await expect.poll(() => firstWords(quizRowsOf(page))).toEqual(["Anna", L.rithy.firstname]);
        await expect.poll(() => questionNumbers(page)).toEqual([1, 2]);
        await expect(page.getByTestId("quiz-questions-all")).toHaveCount(0);
        await back(page);
        await expect(page).toHaveURL(/\/teacher\/scores\/?$/);
      });

      const openCounting = async (page: Page, change: (quiz: any) => void) => {
        server.change = (path, data) => {
          if (path.endsWith(`/lessons/${LESSON.counting.lessonid}`)) change(data.quizzes[0]);
        };
        await openLesson(page, design, LESSON.counting);
      };
      const everybodyRight = (quiz: any) => {
        quiz.questions.forEach((q: any) => Object.assign(q, { tried: quiz.tried, right: quiz.tried }));
        quiz.results.forEach((r: any) => Object.assign(r, { best: 100, passed: true }));
      };

      test("everybody got every question right: the page says so", async ({ page }) => {
        await openCounting(page, everybodyRight);
        await expect(see(page, "quiz-questions")).toContainText(T["teacher.questions.allRight"]);
      });

      test("no question to list, but a best under 100: no sentence that everybody was right", async ({ page }) => {
        await openCounting(page, (quiz) => {
          everybodyRight(quiz);
          quiz.results[0].best = 90;
        });
        await expect(see(page, "quiz-filter-all")).toBeVisible();
        await expect(page.getByText(T["teacher.questions.allRight"])).toHaveCount(0);
        await expect(page.getByTestId("quiz-questions")).toHaveCount(0);
      });

      test("questions nobody has answered: no sentence that everybody was right", async ({ page }) => {
        await openCounting(page, (quiz) => {
          everybodyRight(quiz);
          quiz.questions.forEach((q: any) => Object.assign(q, { tried: 0, right: 0 }));
        });
        await expect(see(page, "quiz-filter-all")).toBeVisible();
        await expect(page.getByText(T["teacher.questions.allRight"])).toHaveCount(0);
        await expect(page.getByTestId("quiz-questions")).toHaveCount(0);
      });

      test("choosing the other class changes every page, and Cancel and Escape change nothing", async ({ page }) => {
        await openMyClass(page);
        const chooser = see(page, "class-choice");
        await expect(chooser).toContainText(CLASS.a.standardname);

        await chooser.click();
        await page.getByTestId("class-choice-dialog-cancel").click();
        await expect(page.getByTestId("class-choice-dialog")).toHaveCount(0);
        await expect(chooser).toContainText(CLASS.a.standardname);
        await chooser.click();
        // The chosen row takes the focus once the dialog is open.
        await expect(page.getByTestId(`class-choice-dialog-option-${CLASS.a.standardid}`)).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("class-choice-dialog")).toHaveCount(0);
        await expect(chooser).toContainText(CLASS.a.standardname);
        await expectDrawn(see(page, "teacher-stat-learners"), "12");

        await choose(page, "class-choice", CLASS.b.standardid);
        await expect(chooser).toContainText(CLASS.b.standardname);
        await expectDrawn(see(page, "teacher-stat-learners"), "2");
        await expect(see(page, "teacher-look")).toContainText(T["teacher.look.none"]);
        await go(page, design, "learners");
        await expect.poll(() => firstWords(learnerRows(page))).toEqual(["Thida", "Narin"]);
        await go(page, design, "scores");
        await expect(see(page, `scores-lesson-${LESSON.counting.lessonid}`)).toContainText(
          T["teacher.scores.nobody"]
        );
        await expect(see(page, "class-choice")).toContainText(CLASS.b.standardname);

        await choose(page, "class-choice", CLASS.empty.standardid);
        await go(page, design, "learners");
        const empty = T[corporate ? "teacher.learners.emptyCohort" : "teacher.learners.emptyClass"];
        await expect(see(page, "teacher-class-empty")).toHaveText(empty);
        await expect(learnerRows(page)).toHaveCount(0);
        await go(page, design, "class");
        await expect(see(page, "teacher-class-empty")).toHaveText(empty);
        await expect(see(page, "teacher-class-stats")).toHaveCount(0);
      });

      test("Learners by need with nobody to look at says so over the list", async ({ page }) => {
        await openMyClass(page);
        await choose(page, "class-choice", CLASS.b.standardid);
        await go(page, design, "learners");
        await expect.poll(() => firstWords(learnerRows(page))).toEqual(["Thida", "Narin"]);
        await see(page, "teacher-sort-look").click();
        await expect(see(page, "teacher-learners-count")).toContainText(T["teacher.look.none"]);
      });

      for (const width of widths) {
        test(`every page is inside a window ${width} wide and no text lies over another`, async ({ page }) => {
          // Tall: a text the page's scroller has cut off is not looked at.
          await page.setViewportSize({ width, height: 4000 });
          await openMyClass(page);
          if (width >= 768) await expect(see(page, "teacher-glance")).toContainText("Invented counting");
          // The grey placeholder carries the same id as the numbers.
          await expectInWindow(startingWith(page, "teacher-look-a1"));
          await expect(page.getByTestId("teacher-loading")).toHaveCount(0);
          await expectTidyAtBothHeights(page, width);

          await go(page, design, "learners");
          await see(page, "teacher-sort-look").click();
          await expectInWindow(learnerRows(page));
          await expectTidyAtBothHeights(page, width);

          await learnerRow(page, L.sokhaK).click();
          await expect(see(page, "teacher-learner-percent")).toBeVisible();
          await expectInWindow(see(page, "teacher-quiz-row"));
          await expectTidyAtBothHeights(page, width);
          await back(page);
          await learnerRow(page, L.long).click();
          await expect(see(page, "teacher-learner-percent")).toBeVisible();
          await expectTidyAtBothHeights(page, width);

          await go(page, design, "scores");
          await expect(see(page, `scores-lesson-${LESSON.hard.lessonid}`)).toBeVisible();
          await expectInWindow(startingWith(page, "scores-lesson-").and(page.getByRole("button")));
          await expectTidyAtBothHeights(page, width);

          await see(page, `scores-lesson-${LESSON.twoQuizzes.lessonid}`).click();
          await expectInWindow(quizRowsOf(page));
          await expectTidyAtBothHeights(page, width);
          await back(page);
          await see(page, `scores-lesson-${LESSON.counting.lessonid}`).click();
          await expectInWindow(quizRowsOf(page));
          await expectInWindow(startingWith(page, "quiz-filter-"));
          await expectTidyAtBothHeights(page, width);
          await back(page);
          await see(page, "scores-module-quiz").click();
          await expectInWindow(quizRowsOf(page));
          await expectTidyAtBothHeights(page, width);

          await go(page, design, "profile");
          await expect(page.getByText(A.FIRST_TEACHER.username).filter({ visible: true }).first()).toBeVisible();
          await expectTidyAtBothHeights(page, width);
        });
      }

      test("the connection goes: what was seen stays, what was not asks for it", async ({ page, context }) => {
        // So that the clock can be moved: a saved answer's time is not the present.
        await page.clock.install();
        await openLearners(page, design);
        await go(page, design, "class");
        const savedAt = await clockOfPage(page);

        await page.clock.fastForward("07:00");
        server.down = /./;
        await context.setOffline(true);
        await see(page, "teacher-refresh").click();
        const note = see(page, "teacher-saved-note");
        await expect(note).toContainText(T["teacher.saved"].split("{{")[0]);
        await expect(note).toContainText(savedAt);
        await expectDrawn(see(page, "teacher-stat-learners"), "12");

        await go(page, design, "learners");
        await expect.poll(async () => (await listed(page)).length).toBe(12);
        await learnerRow(page, L.anna).click();
        const message = see(page, "teacher-unavailable-message");
        await expect(message).toHaveText(T["screen.offline.needsConnection"]);
        await expect(see(page, "teacher-unavailable-retry")).toBeVisible();
        await expect(see(page, "teacher-unavailable-back")).toBeVisible();

        // The connection is back but the server is not yet: the page still waits.
        const before = server.asked.length;
        await context.setOffline(false);
        await expect.poll(() => server.asked.length).toBeGreaterThan(before);
        await expect(message).toHaveText(T["screen.offline.needsConnection"]);
        server.down = null;
        await see(page, "teacher-unavailable-retry").click();
        await expect(see(page, "teacher-learner-percent")).toHaveText("80%");
        await expect(page.getByTestId("teacher-unavailable-message")).toHaveCount(0);
      });

      test("Scores speaks of a saved answer only when its module's answer is one", async ({ page }) => {
        await openScores(page, design);
        const note = see(page, "teacher-saved-note");
        server.down = /\/(overview|modules)\b/;
        await see(page, "teacher-refresh").click();
        await expect(note).toBeVisible();
        server.down = /\/overview$/;
        await see(page, "teacher-saved-retry").click();
        await expect(see(page, "teacher-saved-note")).toHaveCount(0);
      });

      test("a learner who is gone says so, and its button goes back", async ({ page }) => {
        await openLearners(page, design);
        server.gone.add(L.anna.studentid);
        await learnerRow(page, L.anna).click();
        await expect(see(page, "teacher-unavailable-message")).toHaveText(T["screen.offline.unavailable"]);
        await expect(page.getByTestId("teacher-unavailable-retry")).toHaveCount(0);
        await see(page, "teacher-unavailable-back").click();
        await expect(page).toHaveURL(/\/teacher\/learners\/?$/);
        await expect.poll(async () => (await listed(page)).length).toBe(12);
      });

      test("an address of the old teacher pages opens My class", async ({ page }) => {
        await openMyClass(page);
        await page.goto("/teacher/students");
        await expect(page).toHaveURL(/\/teacher$/);
        await expect(see(page, "teacher-class-stats")).toBeVisible();
      });

      if (wide) {
        const cell = (page: Page, who: { studentid: string }, column: string) =>
          page.getByTestId(`glance-cell-${who.studentid}-${column}`);
        const sentenceOf = (name: string, lesson: string, result: string) =>
          t("teacher.grid.cell", { name, lesson, result });
        const lessonLabel = (n: number) => t("screen.level.lessonChip", { n });

        test("My class has the table of a module", async ({ page }) => {
          await openMyClass(page);
          const table = see(page, "teacher-glance");
          await expect(see(page, "glance-module")).toContainText(MODULE.main.levelname);
          const heads = startingWith(page, "glance-head-");
          await expect
            .poll(() => heads.evaluateAll((all) => all.map((el) => el.getAttribute("data-testid"))))
            .toEqual(
              [LESSON.counting.lessonid, LESSON.twoQuizzes.lessonid, LESSON.hard.lessonid, "module-quiz"].map(
                (key) => `glance-head-${key}`
              )
            );
          await expect(startingWith(page, "glance-row-")).toHaveCount(10);
          // The names are drawn, not only read out.
          for (const who of [L.anna, L.bora, L.long])
            await expectDrawn(see(page, `glance-name-${who.studentid}`), who.firstname);

          await expect(cell(page, L.anna, LESSON.counting.lessonid)).toContainText(
            sentenceOf("Anna", lessonLabel(1), T["teacher.passed"])
          );
          await expectDrawn(cell(page, L.bora, LESSON.counting.lessonid), "60%");
          await expect(cell(page, L.bora, LESSON.counting.lessonid)).toContainText(
            sentenceOf("Bora", lessonLabel(1), t("teacher.grid.cellBest", { best: 60 }))
          );
          await expectDrawn(cell(page, L.long, LESSON.counting.lessonid), "–");
          await expect(cell(page, L.long, LESSON.counting.lessonid)).toContainText(
            sentenceOf(L.long.firstname, lessonLabel(1), T["teacher.notTried"])
          );
          await expect(drawn(cell(page, L.anna, LESSON.twoQuizzes.lessonid))).toHaveText(
            t("teacher.grid.of", { passed: 1, total: 2 })
          );
          await expect(drawn(page.getByTestId(`glance-passed-${LESSON.counting.lessonid}`))).toContainText(
            t("teacher.grid.of", { passed: 5, total: 12 })
          );

          await see(page, "glance-show-all").click();
          await expect(startingWith(page, "glance-row-")).toHaveCount(12);
          await expect(table).toBeVisible();

          await see(page, `glance-head-${LESSON.counting.lessonid}`).click();
          await expect(page).toHaveURL(new RegExp(`/teacher/scores/${LESSON.counting.lessonid}`));
          await expect(see(page, "quiz-learners")).toBeVisible();
          await go(page, design, "class");
          await see(page, `glance-name-${L.bora.studentid}`).click();
          await expect(page).toHaveURL(new RegExp(`/teacher/learners/${L.bora.studentid}`));
          await back(page);
          await expect(page).toHaveURL(/\/teacher$/);

          await see(page, "glance-module").click();
          await page.getByTestId(`glance-module-dialog-option-${MODULE.first.levelid}`).click();
          await expect(see(page, "glance-module")).toContainText(MODULE.first.levelname);
          await expect(heads).toHaveCount(9);
        });

        test("a module without any quiz says so in the table's place", async ({ page }) => {
          await openMyClass(page);
          await expect(see(page, "glance-module")).toContainText(MODULE.main.levelname);
          await see(page, "glance-module").click();
          await page.getByTestId(`glance-module-dialog-option-${MODULE.noQuiz.levelid}`).click();
          await expect(see(page, "glance-module")).toContainText(MODULE.noQuiz.levelname);
          await expect(see(page, "teacher-glance")).toContainText(T["teacher.grid.noQuiz"]);
          await expect(page.getByTestId("glance-table")).toHaveCount(0);
          await expect(page.getByTestId("glance-legend")).toHaveCount(0);
        });
      }

      /** The row says which of two namesakes it is, to the eye and aloud. */
      const expectUsername = async (row: Locator, username: string, carried: boolean) => {
        await expect(row).toBeVisible();
        const said = (await row.getAttribute("aria-label")) ?? (await row.textContent())!;
        expect(said.includes(username), `${username} in "${said}"`).toBe(carried);
        await expect(row.getByText(username, { exact: false }).filter({ visible: true })).toHaveCount(
          carried ? 1 : 0
        );
      };

      test("two learners with one first name carry their usernames on My class", async ({ page }) => {
        await openMyClass(page);
        await expectUsername(see(page, `teacher-look-${L.sokhaK.studentid}`), L.sokhaK.username, true);
        await expectUsername(see(page, `teacher-look-${L.sokhaM.studentid}`), L.sokhaM.username, true);
        await expectUsername(see(page, `teacher-look-${L.vuthy.studentid}`), L.vuthy.username, false);
      });

      test("two learners with one first name carry their usernames on the quiz pages", async ({ page }) => {
        const rows = async () => {
          for (const who of [L.sokhaK, L.sokhaM]) {
            await expectUsername(see(page, `quiz-learner-${who.studentid}`), who.username, true);
          }
          await expectUsername(see(page, `quiz-learner-${L.anna.studentid}`), L.anna.username, false);
        };
        await openLesson(page, design, LESSON.counting);
        await rows();
        await back(page);
        await see(page, "scores-module-quiz").click();
        await rows();
      });

      if (wide) {
        test("two learners with one first name carry their usernames in the table and the new lists", async ({ page }) => {
          await openMyClass(page);
          for (const [who, module] of [
            [L.sokhaK, MODULE.first],
            [L.sokhaM, MODULE.noQuiz],
          ] as const) {
            const name = see(page, `glance-name-${who.studentid}`);
            await expect(name).toContainText(who.username);
            await expect(name).toHaveAttribute("aria-label", new RegExp(who.username));
            await expectUsername(
              see(page, `glance-earned-${who.studentid}-${module.levelid}`),
              who.username,
              true
            );
          }
          await expectUsername(
            see(page, `glance-earned-${L.sokhaM.studentid}-level-${MODULE.noQuiz.levelid}`),
            L.sokhaM.username,
            true
          );
          await expect(see(page, `glance-name-${L.anna.studentid}`)).not.toContainText(L.anna.username);
          await expectUsername(
            see(page, `glance-earned-${L.anna.studentid}-${MODULE.first.levelid}`),
            L.anna.username,
            false
          );
        });
      }

      test("Log out asks first, and the next teacher sees nothing of the class", async ({ page }) => {
        await openMyClass(page);
        await choose(page, "class-choice", CLASS.b.standardid);
        await choose(page, "class-choice", CLASS.a.standardid);
        await go(page, design, "learners");
        await see(page, "teacher-sort-progress").click();
        await learnerRow(page, L.sokhaK).click();
        await expect(see(page, "teacher-learner-percent")).toBeVisible();
        await go(page, design, "scores");
        await see(page, `scores-lesson-${LESSON.counting.lessonid}`).click();
        await expect(see(page, "quiz-learners")).toBeVisible();

        const askToLogOut = async () => {
          if (design === "kids") {
            // The menu is still open behind the question after a "no".
            const trigger = page.getByTestId("menu-button").filter({ visible: true }).last();
            const open = (await trigger.getAttribute("aria-expanded")) === "true";
            const menu = open ? page.getByTestId("kids-menu") : await openMenu(page);
            await menu.getByRole("button", { name: T["drawer.logout"], exact: true }).click();
          } else if (hasTabs(page, design)) {
            await go(page, design, "profile");
            await see(page, "logout-button").click();
          } else {
            await page.getByRole("button", { name: T["drawer.logout"], exact: true }).filter({ visible: true }).click();
          }
          await expect(page.getByText(T["screen.profile.logoutConfirmTitle"], { exact: true })).toBeVisible();
        };
        await askToLogOut();
        const stayed = page.url();
        await page.getByTestId("logout-cancel").click();
        await expect(page.getByText(T["screen.profile.logoutConfirmTitle"], { exact: true })).toHaveCount(0);
        expect(page.url()).toBe(stayed);
        await askToLogOut();
        await page.getByTestId("logout-confirm").click();
        await expect(page).toHaveURL(/\/login/);

        let release = () => {};
        server.held = new Promise<void>((resolve) => (release = resolve));
        await fillSignIn(page, A.SECOND_TEACHER.username, "invented");

        const second = otherDesign(design);
        /** Everything on screen, shown or spoken, that was the first teacher's. */
        const leftOver = () =>
          page.evaluate((words) => {
            const said = Array.from(document.querySelectorAll<HTMLElement>("[aria-label]"))
              .filter((el) => el.checkVisibility({ visibilityProperty: true }))
              .map((el) => el.getAttribute("aria-label"));
            const all = `${document.body.innerText}\n${said.join("\n")}`;
            return words.filter((word) => all.includes(word));
          }, A.FIRST_ONLY);

        const drawn = page
          .locator(
            '[data-testid="teacher-loading"], [data-testid="teacher-class-stats"], ' +
              '[data-testid^="teacher-learner-a1"], [data-testid="module-choice"]'
          )
          .filter({ visible: true })
          .first();
        const pages: Section[] = ["class", "learners", "scores", "profile", "class"];
        for (const section of pages) {
          await go(page, second, section);
          // Once the page has drawn something of its own, waiting or not.
          if (section !== "profile") await expect(drawn).toBeVisible();
          expect(await leftOver(), `${section}, before the answers`).toEqual([]);
          if (section !== "profile") await expect(see(page, "teacher-loading")).toBeVisible();
        }
        server.held = null;
        release();
        await expect(see(page, "teacher-class-stats")).toBeVisible();
        await expect(see(page, "class-choice")).toContainText(CLASS.z.standardname);
        for (const section of ["learners", "scores", "class"] as const) {
          await go(page, second, section);
          const shows =
            section === "learners"
              ? learnerRows(page).first()
              : section === "scores"
                ? see(page, "module-choice")
                : see(page, "teacher-class-stats");
          await expect(shows).toBeVisible();
          expect(await leftOver(), section).toEqual([]);
          if (section === "learners") {
            await expect.poll(() => firstWords(learnerRows(page))).toEqual(["Nimol", "Ratha"]);
            await expect(see(page, "teacher-sort-name")).toHaveAttribute("aria-checked", "true");
          }
        }
      });
    });
  }
}

// ---- against the real server --------------------------------------------------------------------------------------

/** The percent and the lessons done, as the learner's own My progress says them. */
export async function readMyProgress(page: Page, design: Design) {
  if (design === "kids") {
    const menu = await openMenu(page);
    await menu.getByRole("button", { name: T["screen.myProgress.title"], exact: true }).click();
  } else {
    await page
      .getByRole("button", { name: T["screen.myProgress.title"], exact: true })
      .filter({ visible: true })
      .first()
      .click();
  }
  await expect(page).toHaveURL(/\/progress/);
  const ring = page.getByLabel(T["screen.myProgress.overallProgress"]).filter({ visible: true });
  await expect(ring).toHaveText(/^\d+%/);
  const block = page
    .getByText(T["screen.myProgress.lessonsCompleted"], { exact: true })
    .filter({ visible: true })
    .locator("xpath=../..");
  const [, , done, ofTotal] = (await block.innerText()).split("\n").map((line) => line.trim()).filter(Boolean);
  return { percent: (await ring.innerText()).match(/^\d+%/)![0], done: Number(done), total: Number(ofTotal.replace(/\D/g, "")) };
}

/** The lesson whose quiz the learner of each design takes, by its name in the seeds. */
const FIRST_LESSON = { kids: "Counting to ten", corporate: "Why direction matters" };

/** Takes the first lesson's quiz on screen, every question right. */
async function passFirstQuiz(page: Page, design: Design) {
  let questions: Question[] = [];
  await page.route(/\/question\/quiz\/[^/?]+(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    questions = questionsIn(body);
    await route.fulfill({ response, json: body });
  });
  // A module at its award mark from earlier runs would open a sheet over the result.
  await page.route(/\/student\/awards\/overview/, (route) => route.abort());

  if (design === "kids") {
    for (const name of ["Demo Curriculum", "Grade 1", "Level 1", FIRST_LESSON.kids]) {
      await page.getByRole("button").filter({ hasText: name }).last().click();
    }
    await expect(page).toHaveURL(/\/home\/lessons/);
  } else {
    await goToFirstDcrsLessonActivities(page, FIRST_LESSON.corporate);
  }
  await page.locator('[data-testid^="activity-row-quiz-"]').click();
  await expect(page).toHaveURL(/\/home\/quizzes/);
  await expect.poll(() => questions.length).toBeGreaterThan(0);
  for (let i = 0; i < questions.length; i++) {
    await answer(page, await questionOnScreen(page, () => questions), true);
    await expect(page.getByTestId("result-next")).toBeVisible();
    await waitForPressesToArm(page);
    await page.getByTestId("result-next").click();
  }
  await expect(page).toHaveURL(/\/home\/result/);
  await expect(page.getByText(/^[\d.,]+%$/).filter({ visible: true }).last()).toHaveText("100%");
  await page.getByRole("button", { name: KM.finishButton, exact: true }).click();
  await expect(page).toHaveURL(/\/home\/lessons/);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await neverPlay(page);
}

/**
 * Nothing is replaced here: the student API of the running app answers. It
 * needs the six teacher routes, and each test is skipped where
 * `teacher/classes` answers 404.
 */
export function teacherRealServerTests(size: { width: number; height: number }) {
  test.use({ viewport: size });
  test.describe.configure({ timeout: 120_000 });

  test.beforeEach(async ({ page }) => {
    await neverPlay(page);
  });

  // The test takes a quiz as the learner the suite shares: it stores results
  // for that learner, as no seed makes a learner for this test alone. After a
  // pass the server stores no further try of a quiz: where the learner has
  // passed it already, the quiz is not taken again and no new try is looked for.
  for (const design of DESIGNS) {
    test(`${design}: the teacher sees what the learner sees`, async ({ page, browser, baseURL }) => {
      const teacher = design === "kids" ? KIDS_TEACHER : CORPORATE_TEACHER;
      const learner = design === "kids" ? KIDS_TEACHERS_LEARNER : CORPORATE_STUDENT;
      test.skip(!teacher.username, "E2E_EXPO_CORPORATE_TEACHER is not set");

      const classes = page.waitForResponse(
        (res) => res.request().method() === "GET" && /\/teacher\/classes(\?|$)/.test(res.url()),
        { timeout: 20_000 }
      );
      classes.catch(() => undefined);
      await page.goto("/");
      await fillSignIn(page, teacher.username!, teacher.password);
      test.skip((await classes).status() === 404, "this student API has no teacher routes");
      await expect(see(page, "teacher-class-stats")).toBeVisible();

      const openTheLearner = async () => {
        await go(page, design, "learners");
        await page.getByTestId("teacher-search").filter({ visible: true }).fill(learner.username);
        const row = startingWith(page, "teacher-learner-").and(page.getByRole("button"));
        await expect(row).toHaveCount(1);
        await row.click();
        await expect(see(page, "teacher-learner-percent")).toBeVisible();
      };
      // How often each quiz has been tried, by the name it is listed under.
      const triesByTitle = async () => {
        const all = see(page, "teacher-quiz-show-all");
        if (await all.count()) await all.click();
        await expect(all).toHaveCount(0);
        const counted = new RegExp(T["teacher.tries"].replace("{{count}}", "(\\d+)"));
        const lines = await see(page, "teacher-quiz-row").evaluateAll((rows) =>
          rows.map((row) => (row.querySelector('[aria-hidden="true"]') as HTMLElement).innerText.split("\n"))
        );
        return new Map(lines.map(([title, detail]) => [title, Number(detail.match(counted)![1])]));
      };
      await openTheLearner();
      const before = await triesByTitle();
      // By the lesson's name: another module has a lesson 1 too.
      const lesson = page.getByText(FIRST_LESSON[design], { exact: true });
      const passedBefore = see(page, "teacher-quiz-row")
        .locator('[aria-hidden="true"]')
        .filter({ has: lesson })
        .filter({ has: page.getByText(T["teacher.passed"], { exact: true }) });
      // triesByTitle has shown every row.
      const passedAlready = (await passedBefore.count()) > 0;
      if (passedAlready)
        test.info().annotations.push({
          type: "left out",
          description: "one try more: the learner had passed this quiz, and the server stores no further try of it",
        });

      const theirs = await browser.newContext({ baseURL, viewport: size, timezoneId: "Asia/Phnom_Penh" });
      let own: Awaited<ReturnType<typeof readMyProgress>>;
      try {
        const mine = await theirs.newPage();
        await neverPlay(mine);
        await mine.goto("/");
        await mine.locator('input[type="text"]').first().fill(learner.username);
        await mine.locator('input[type="password"]').first().fill(learner.password);
        await mine.getByText(T["screen.login.loginButton"], { exact: true }).click();
        await mine.waitForURL(/\/home/, { timeout: 15_000 });
        if (!passedAlready) await passFirstQuiz(mine, design);
        // The course, not the lesson, is where both designs' menus are.
        await mine.goto("/home/courses");
        own = await readMyProgress(mine, design);
      } finally {
        await theirs.close();
      }
      expect(own.total).toBeGreaterThan(0);

      // Loaded anew, the pages show the answers they kept and then ask again.
      await page.goto("/teacher");
      await expect(see(page, "teacher-class-stats")).toBeVisible();
      await openTheLearner();

      // The quiz just taken is the newest; one passed before stands where it was.
      const quiz = passedAlready ? passedBefore.first() : drawn(see(page, "teacher-quiz-row").first());
      if (passedAlready) await triesByTitle();
      await expect(quiz.filter({ has: lesson })).toHaveCount(1);
      await expect(quiz).toContainText("100%");
      await expect(quiz).toContainText(T["teacher.passed"]);
      // The figures after the quiz's row: a try just taken is only in the new
      // answer, so by now that one is shown. Without a new try nothing has
      // changed on the teacher's side since the answer kept.
      await expect(see(page, "teacher-learner-percent")).toHaveText(own.percent);
      await expect(drawn(see(page, "teacher-learner-summary"))).toContainText(
        t("screen.myProgress.lessonsOfTotal", { done: own.done, total: own.total })
      );
      if (passedAlready) return;
      // And it is one try more than before: an old pass cannot stand for it.
      const title = (await quiz.innerText()).split("\n")[0];
      await expect.poll(async () => (await triesByTitle()).get(title)).toBe((before.get(title) ?? 0) + 1);
    });
  }
}
