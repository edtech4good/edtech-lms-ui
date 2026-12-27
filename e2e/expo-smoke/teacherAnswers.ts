/**
 * Invented answers of the six teacher routes of the student API, as functions
 * of "now" so that no date goes stale. The shapes are those of the learner
 * app's src/models/Teacher.ts (and of the server's `lessonquiz` on a tried
 * quiz). What two answers say about one learner comes from the same constants:
 * when they were last active (no try, award or certificate is newer), their
 * tries (TRIES, which also gives "stuck"), and their awards and certificates.
 * One thing is not modelled: a learner with ten lessons in all shows them in
 * the first and the third module, also where they have tried quizzes of the
 * second.
 *
 * Two teachers: the first has three classes (one of them empty), the second one
 * class of its own with no name in common with the first.
 */
const DAY = 86_400_000;
const PASS = 80;
/** Tries without a pass from which a learner is stuck, as the server has it. */
const STUCK = 3;

export type Design = "kids" | "corporate";

interface Person {
  studentid: string;
  firstname: string;
  username: string;
}

interface Learner extends Person {
  /** Days since last active; null: never. */
  days: number | null;
  done: number;
  total: number;
  reason?: "stuck" | "inactive" | "not_started";
}

const sid = (n: number) => `a1000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

const learner = (
  n: number,
  firstname: string,
  username: string,
  days: number | null,
  done: number,
  total: number,
  reason?: Learner["reason"]
): Learner => ({ studentid: sid(n), firstname, username, days, done, total, reason });

/** The first class, in the server's name order. */
export const L = {
  anna: learner(1, "Anna", "anna.k", 1, 8, 10),
  bora: learner(2, "Bora", "bora.s", 12, 3, 10, "inactive"),
  dina: learner(3, "", "dina.nofirst", 3, 5, 10),
  long: learner(4, "Maximiliana Alexandrina Montgomery-Featherstonehaugh", "maximiliana.long", null, 0, 10, "not_started"),
  rithy: learner(5, "រិទ្ធី", "rithy.p", 0, 10, 10),
  sokhaK: learner(6, "សុខា", "sokha.k", 2, 8, 14, "stuck"),
  sokhaM: learner(7, "សុខា", "sokha.m", 4, 4, 10, "stuck"),
  chantha: learner(8, "ចាន់ថា", "chantha.v", null, 0, 10, "not_started"),
  vuthy: learner(9, "Vuthy", "vuthy.r", 20, 2, 10, "inactive"),
  mony: learner(10, "Mony", "mony.t", 6, 7, 10),
  kanha: learner(11, "Kanha", "kanha.d", 40, 0, 0),
  pisey: learner(12, "Pisey", "pisey.n", 5, 1, 10),
};
const CLASS_A: Learner[] = Object.values(L);
const CLASS_B: Learner[] = [
  learner(21, "Thida", "thida.b", 1, 2, 4),
  learner(22, "Narin", "narin.b", 2, 3, 4),
];
const CLASS_Z: Learner[] = [
  learner(31, "Nimol", "nimol.z", 1, 1, 4),
  learner(32, "Ratha", "ratha.z", 9, 1, 4, "inactive"),
];

export const CLASS = {
  a: { standardid: "c1000000-0000-4000-8000-000000000001", standardname: "ថ្នាក់ ១ក" },
  b: { standardid: "c1000000-0000-4000-8000-000000000002", standardname: "Class 2B" },
  empty: { standardid: "c1000000-0000-4000-8000-000000000003", standardname: "Class 3C" },
  z: { standardid: "c1000000-0000-4000-8000-000000000009", standardname: "Class 9Z" },
};

const PLACE = {
  grade: { gradeid: "91000000-0000-4000-8000-000000000001", gradename: "Grade 1" },
  curriculum: { curriculumid: "92000000-0000-4000-8000-000000000001", curriculumname: "Invented course" },
};
const level = (n: number, levelname: string) => ({
  levelid: `b1000000-0000-4000-8000-00000000000${n}`,
  levelname,
  levelorder: n,
});
export const MODULE = {
  first: level(1, "ម៉ូឌុលទីមួយ"),
  /** Where most learners are. */
  main: level(2, "Invented module two"),
  noQuiz: level(3, "Invented module three"),
  other: level(9, "Invented module nine"),
};

const lessonName = (module: number, order: number, lessonname: string) => ({
  lessonid: `d1000000-0000-4000-8000-0000000000${module}${order}`,
  lessonname,
  lessonorder: order,
});
export const LESSON = {
  counting: lessonName(2, 1, "Invented counting"),
  twoQuizzes: lessonName(2, 2, "មេរៀនមានតេស្តពីរ"),
  noQuiz: lessonName(2, 3, "Invented reading without a quiz"),
  hard: lessonName(2, 4, "Invented hard lesson"),
};
const FIRST_LESSONS = Array.from({ length: 8 }, (_, i) => lessonName(1, i + 1, `Invented first ${i + 1}`));
const NO_QUIZ_LESSONS = [lessonName(3, 1, "Invented story"), lessonName(3, 2, "Invented song")];

export const QUIZ = {
  counting: "e1000000-0000-4000-8000-000000000021",
  twoA: "e1000000-0000-4000-8000-000000000022",
  twoB: "e1000000-0000-4000-8000-000000000023",
  hard: "e1000000-0000-4000-8000-000000000024",
};
export const QUIZ_NAME = { twoA: "Invented quiz A", twoB: "សាកល្បងទីពីរ" };

/** [learner, best, tries]. */
type Try = [Learner, number, number?];

/** Where sokha.k's try of a quiz stands among their others: 0 is the newest. */
const triedAt = (who: Learner, place: number) => who.days! + (who === L.sokhaK ? place : 0);

const results = (tries: Try[], now: number, place: number) =>
  tries.map(([who, best, count]) => ({
    studentid: who.studentid,
    tries: count ?? 1,
    best,
    passed: best >= PASS,
    lasttry: new Date(now - triedAt(who, place) * DAY).toISOString(),
  }));

const standing = (tries: Try[], now: number, place = 0) => {
  const passed = tries.filter(([, best]) => best >= PASS).length;
  return {
    tried: tries.length,
    passed,
    average: tries.length ? tries.reduce((sum, [, best]) => sum + best, 0) / tries.length : null,
    hard: tries.length >= 3 && (tries.length - passed) * 3 >= tries.length,
    results: results(tries, now, place),
  };
};

/** The tries of the first class at the main module's quizzes. */
const TRIES: Record<"counting" | "twoA" | "twoB" | "hard" | "module", Try[]> = {
  counting: [[L.anna, 100], [L.bora, 60], [L.dina, 85], [L.rithy, 100], [L.sokhaM, 79.6], [L.mony, 90], [L.pisey, 95]],
  twoA: [[L.anna, 100], [L.bora, 40], [L.dina, 90], [L.sokhaK, 30, 2]],
  twoB: [[L.anna, 50], [L.rithy, 100], [L.sokhaK, 0]],
  hard: [[L.anna, 100], [L.bora, 50], [L.rithy, 90], [L.sokhaK, 40, 5], [L.sokhaM, 55, 4], [L.vuthy, 20]],
  module: [[L.anna, 100], [L.bora, 30], [L.rithy, 80]],
};

const question = (n: number, templatetypeid: number, text: string, heading = text) => ({
  questionid: `f1000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`,
  templatetypeid,
  questiontext: text,
  questionheading: { headingtext: heading },
});

/** [number in the quiz, right of tried, question]; hardest first. */
type Asked = [number, number, ReturnType<typeof question>];

/** Seven questions somebody got wrong and one everybody got right. */
const COUNTING_QUESTIONS: Asked[] = [
  [3, 1, question(3, 1, "Which number comes after four?")],
  [1, 2, question(1, 8, "Four and one make -----.", "Fill in the blank")],
  [5, 3, question(5, 1, "តើលេខណាធំជាងគេ?")],
  [2, 4, question(2, 3, "Choose every even number")],
  [7, 5, question(7, 5, "Put the numbers in order")],
  [4, 6, question(4, 1, "How many fingers are on one hand?")],
  [6, 6, question(6, 1, "Which is the smallest?")],
  [8, 7, question(8, 1, "What is one and one?")],
];
export const MISSED_IN_COUNTING = [3, 1, 5, 2, 7, 4, 6];

const asked = (list: Asked[], tried: number) =>
  list.map(([number, right, q]) => ({ number, tried, right: Math.min(right, tried), question: q }));

const two = (from: number, a: string, b: string, right: [number, number]): Asked[] => [
  [1, right[0], question(from, 1, a)],
  [2, right[1], question(from + 1, 1, b)],
];

/** The quizzes of two questions, as the scores and the learner's quiz page list them. */
const twoQuestions = {
  twoA: two(20, "Quiz A, first question", "Quiz A, second question", [1, 3]),
  twoB: two(30, "Quiz B, first question", "Quiz B, second question", [1, 2]),
  hard: two(40, "A hard question", "Another hard question", [1, 2]),
};

const person = ({ studentid, firstname, username }: Person) => ({ studentid, firstname, username });
const ago = (now: number, days: number | null) =>
  days === null ? null : new Date(now - days * DAY).toISOString();

/** The lesson quizzes of TRIES, in the order sokha.k last tried them. */
const TRIED_QUIZZES = () =>
  [
    { key: "hard", lesson: LESSON.hard, lessonquizid: QUIZ.hard, lessonquizname: "Invented hard quiz" },
    { key: "twoA", lesson: LESSON.twoQuizzes, lessonquizid: QUIZ.twoA, lessonquizname: QUIZ_NAME.twoA },
    { key: "twoB", lesson: LESSON.twoQuizzes, lessonquizid: QUIZ.twoB, lessonquizname: QUIZ_NAME.twoB },
    { key: "counting", lesson: LESSON.counting, lessonquizid: QUIZ.counting, lessonquizname: "Invented counting quiz" },
  ] as const;

/** A learner's try of one quiz of TRIES. */
const triesOf = (who: Learner, key: keyof typeof TRIES) => {
  const found = TRIES[key].find(([other]) => other === who);
  return found && { best: found[1], tries: found[2] ?? 1 };
};

function reasonsOf(who: Learner) {
  if (who.reason === "stuck") {
    // The quiz with the most tries and no pass.
    const worst = TRIED_QUIZZES()
      .map(({ key, lesson }) => ({ lesson, ...triesOf(who, key)! }))
      .filter((quiz) => quiz.tries >= STUCK && quiz.best < PASS)
      .sort((a, b) => b.tries - a.tries || a.best - b.best)[0];
    return [{ reason: "stuck", level: MODULE.main, lesson: worst.lesson, tries: worst.tries, best: worst.best }];
  }
  if (who.reason === "inactive") return [{ reason: "inactive", days: who.days }];
  return who.reason ? [{ reason: who.reason }] : [];
}

const listed = (who: Learner, now: number) => ({
  ...person(who),
  lastactive: ago(now, who.days),
  lessonsCompleted: who.done,
  lessonsTotal: who.total,
  reasons: reasonsOf(who),
});

/**
 * Awards and certificates of the first class, newest first: [learner, days
 * ago, module]. The learner has finished every lesson of that module, and was
 * active no longer ago.
 */
const earned = (): Array<[Learner, number, typeof MODULE.main]> => [
  [L.sokhaK, 2, MODULE.first],
  [L.anna, 3, MODULE.first],
  [L.sokhaM, 4, MODULE.noQuiz],
];
const award = ([who, days, module]: [Learner, number, typeof MODULE.main], now: number) => ({
  studentid: who.studentid,
  earnedat: ago(now, days),
  level: module,
});
const certificate = ([who, days, module]: [Learner, number, typeof MODULE.main], now: number) => ({
  studentid: who.studentid,
  issuedat: ago(now, days),
  scope: "level",
  scopeid: module.levelid,
  name: module.levelname,
});

const overviewModule = (module: typeof MODULE.main, learners: number, current: number) => ({
  ...module,
  ...PLACE,
  learners,
  current,
});

export interface Teacher {
  /** Typed in the sign-in form. */
  username: string;
  schooluserid: string;
  firstname: string;
  schoolname: string;
  classes: Array<{ standardid: string; standardname: string }>;
  learnersOf: Record<string, Learner[]>;
}

export const FIRST_TEACHER: Teacher = {
  username: "demo.numeracy.teacher",
  schooluserid: "a2000000-0000-4000-8000-000000000001",
  firstname: "Invented",
  schoolname: "Invented School",
  classes: [CLASS.a, CLASS.b, CLASS.empty],
  learnersOf: {
    [CLASS.a.standardid]: CLASS_A,
    [CLASS.b.standardid]: CLASS_B,
    [CLASS.empty.standardid]: [],
  },
};

export const SECOND_TEACHER: Teacher = {
  username: "invented.second.teacher",
  schooluserid: "a2000000-0000-4000-8000-000000000002",
  firstname: "Another",
  schoolname: "Another Invented School",
  classes: [CLASS.z],
  learnersOf: { [CLASS.z.standardid]: CLASS_Z },
};

/** A learner who can sign in, to type a teacher's address with. */
export const INVENTED_LEARNER = {
  username: "invented.learner",
  schooluserid: "a3000000-0000-4000-8000-000000000001",
  firstname: "Invented",
  schoolname: "Invented School",
};

/** Every word of the first teacher's classes that must not outlive a sign-out. */
export const FIRST_ONLY = [
  CLASS.a.standardname,
  CLASS.b.standardname,
  MODULE.main.levelname,
  MODULE.first.levelname,
  ...CLASS_A.map((l) => l.username),
  ...CLASS_A.map((l) => l.firstname).filter(Boolean),
];

export function classesAnswer(teacher: Teacher, now: number) {
  return {
    asof: new Date(now).toISOString(),
    classes: teacher.classes.map((c) => ({ ...c, learners: teacher.learnersOf[c.standardid].length })),
  };
}

export function overviewAnswer(teacher: Teacher, standardid: string, now: number) {
  const klass = teacher.classes.find((c) => c.standardid === standardid)!;
  const learners = teacher.learnersOf[standardid];
  const first = standardid === CLASS.a.standardid;
  const modules =
    standardid === CLASS.z.standardid
      ? [overviewModule(MODULE.other, learners.length, learners.length)]
      : learners.length === 0
        ? []
        : first
          ? [
              overviewModule(MODULE.first, learners.length, 3),
              overviewModule(MODULE.main, learners.length, 7),
              overviewModule(MODULE.noQuiz, learners.length, 0),
            ]
          : [overviewModule(MODULE.main, learners.length, 2)];
  const newawards = first ? earned().map((one) => award(one, now)) : [];
  const newcertificates = first ? earned().map((one) => certificate(one, now)) : [];
  return {
    asof: new Date(now).toISOString(),
    recent: {
      days: 7,
      since: ago(now, 7),
      lessonsCompleted: first ? 9 : 1,
      quizzesPassed: first ? 14 : 1,
      awards: newawards.length,
      certificates: newcertificates.length,
    },
    class: klass,
    totals: {
      learners: learners.length,
      active: learners.filter((l) => l.days !== null && l.days < 7).length,
      lessonsCompleted: learners.reduce((sum, l) => sum + l.done, 0),
      lessonsTotal: learners.reduce((sum, l) => sum + l.total, 0),
    },
    learners: learners.map((l) => listed(l, now)),
    modules,
    newawards,
    newcertificates,
  };
}

/**
 * The tries of a module's own quiz: the main module's in the first class, and
 * sokha.k's of the first module.
 */
function moduleQuizTries(module: typeof MODULE.main, standardid: string): Try[] {
  if (standardid !== CLASS.a.standardid) return [];
  if (module === MODULE.main) return TRIES.module;
  return module === MODULE.first ? [[L.sokhaK, 90]] : [];
}

/** sokha.k's quizzes, newest first: twelve, two of them of one lesson. */
function quizzesOfSokha(now: number) {
  const entry = (
    module: typeof MODULE.main,
    lesson: ReturnType<typeof lessonName> | null,
    best: number,
    tries: number,
    lessonquiz: { lessonquizid: string; lessonquizname: string } | null
  ) => ({ level: module, lesson, lessonquiz, tries, best, passed: best >= PASS });
  const quizOf = (lessonquizid: string, lessonquizname: string) => ({ lessonquizid, lessonquizname });
  return [
    ...TRIED_QUIZZES().flatMap(({ key, lesson, lessonquizid, lessonquizname }) => {
      const tried = triesOf(L.sokhaK, key);
      return tried
        ? [entry(MODULE.main, lesson, tried.best, tried.tries, quizOf(lessonquizid, lessonquizname))]
        : [];
    }),
    // The first module's own quiz.
    ...moduleQuizTries(MODULE.first, CLASS.a.standardid).map(([, best, tries]) =>
      entry(MODULE.first, null, best, tries ?? 1, null)
    ),
    ...[...FIRST_LESSONS]
      .reverse()
      .map((lesson) => entry(MODULE.first, lesson, 100, 1, quizOf(`e1000000-0000-4000-8000-0000000001${lesson.lessonorder}0`, `Invented quiz ${lesson.lessonorder}`))),
  ].map((quiz, i) => ({ ...quiz, lasttry: ago(now, triedAt(L.sokhaK, i)) }));
}

/** The quizzes of any other learner of the first class, all from their last day. */
function quizzesFromTries(who: Learner, now: number) {
  const lessons = TRIED_QUIZZES().flatMap(({ key, lesson, lessonquizid, lessonquizname }) => {
    const tried = triesOf(who, key);
    return tried ? [{ lesson, lessonquiz: { lessonquizid, lessonquizname }, ...tried }] : [];
  });
  const own = triesOf(who, "module");
  return [...lessons, ...(own ? [{ lesson: null, lessonquiz: null, ...own }] : [])].map((quiz) => ({
    level: MODULE.main,
    ...quiz,
    passed: quiz.best >= PASS,
    lasttry: ago(now, who.days),
  }));
}

const learnerModule = (module: typeof MODULE.main, done: number, total: number) => ({
  ...module,
  ...PLACE,
  lessonsCompleted: done,
  lessonsTotal: total,
  completed: total > 0 && done === total,
});

export function learnerAnswer(teacher: Teacher, studentid: string, now: number) {
  const [standardid, learners] = Object.entries(teacher.learnersOf).find(([, list]) =>
    list.some((l) => l.studentid === studentid)
  )!;
  const who = learners.find((l) => l.studentid === studentid)!;
  const stuck = who === L.sokhaK;
  const mine = earned().filter(([other]) => other === who);
  const inFirst = standardid === CLASS.a.standardid;
  // In the first class: eight lessons of the first module and two of the third.
  const third = mine.some(([, , module]) => module === MODULE.noQuiz) ? 2 : Math.max(0, who.done - 8);
  const modules = stuck
    ? [
        learnerModule(MODULE.first, 8, 8),
        // Nothing finished, but quizzes of it were tried.
        learnerModule(MODULE.main, 0, 4),
        // Nothing finished and nothing tried.
        learnerModule(MODULE.noQuiz, 0, 2),
      ]
    : !inFirst
      ? [learnerModule(standardid === CLASS.z.standardid ? MODULE.other : MODULE.main, who.done, who.total)]
      : who.total === 0
        ? []
        : [learnerModule(MODULE.first, who.done - third, 8), learnerModule(MODULE.noQuiz, third, 2)];
  return {
    asof: new Date(now).toISOString(),
    learner: {
      ...person(who),
      class: teacher.classes.find((c) => c.standardid === standardid)!,
      lastactive: ago(now, who.days),
    },
    totals: { lessonsCompleted: who.done, lessonsTotal: who.total },
    reasons: reasonsOf(who),
    modules,
    quizzes: stuck ? quizzesOfSokha(now) : inFirst ? quizzesFromTries(who, now) : [],
    awards: mine.map((one) => ({ ...award(one, now), studentid: undefined, approximate: false })),
    certificates: mine.map((one) => ({ ...certificate(one, now), studentid: undefined })),
  };
}

export function moduleAnswer(teacher: Teacher, standardid: string, levelid: string, now: number) {
  const klass = teacher.classes.find((c) => c.standardid === standardid)!;
  const module = Object.values(MODULE).find((m) => m.levelid === levelid)!;
  const main = module === MODULE.main && standardid === CLASS.a.standardid;
  const quiz = (lessonquizid: string, lessonquizname: string, tries: Try[], place = 0) => ({
    lessonquizid,
    lessonquizname,
    ...standing(tries, now, place),
  });
  const lessons =
    module === MODULE.main
      ? [
          { ...LESSON.counting, quizzes: [quiz(QUIZ.counting, "Invented counting quiz", main ? TRIES.counting : [])] },
          {
            ...LESSON.twoQuizzes,
            quizzes: [
              quiz(QUIZ.twoA, QUIZ_NAME.twoA, main ? TRIES.twoA : [], 1),
              quiz(QUIZ.twoB, QUIZ_NAME.twoB, main ? TRIES.twoB : [], 2),
            ],
          },
          { ...LESSON.noQuiz, quizzes: [] },
          { ...LESSON.hard, quizzes: [quiz(QUIZ.hard, "Invented hard quiz", main ? TRIES.hard : [])] },
        ]
      : module === MODULE.noQuiz
        ? NO_QUIZ_LESSONS.map((l) => ({ ...l, quizzes: [] }))
        : FIRST_LESSONS.map((l) => ({
            ...l,
            // sokha.k has passed every quiz of the first module.
            quizzes: [
              quiz(
                `e1000000-0000-4000-8000-0000000001${l.lessonorder}0`,
                `Invented quiz ${l.lessonorder}`,
                standardid === CLASS.a.standardid ? [[L.sokhaK, 100]] : [],
                // Lesson 8 first: after the module's own quiz (place 3).
                4 + FIRST_LESSONS.length - l.lessonorder
              ),
            ],
          }));
  return {
    asof: new Date(now).toISOString(),
    class: klass,
    level: { ...module, ...PLACE },
    learners: teacher.learnersOf[standardid].map(person),
    lessons,
    levelquiz:
      module === MODULE.noQuiz
        ? null
        : standing(moduleQuizTries(module, standardid), now, 3),
  };
}

const quizStanding = (
  lessonquizid: string | null,
  lessonquizname: string | null,
  tries: Try[],
  questions: Asked[],
  now: number,
  place = 0
) => ({
  lessonquizid,
  lessonquizname,
  ...standing(tries, now, place),
  questions: tries.length ? asked(questions, tries.length) : [],
});

export function lessonAnswer(teacher: Teacher, standardid: string, lessonid: string, now: number) {
  const klass = teacher.classes.find((c) => c.standardid === standardid)!;
  const lesson = Object.values(LESSON).find((l) => l.lessonid === lessonid);
  // The other modules' lessons have no answer of their own here.
  if (!lesson) throw new Error(`no invented answer for the lesson ${lessonid}`);
  const main = standardid === CLASS.a.standardid;
  const tries = (key: keyof typeof TRIES) => (main ? TRIES[key] : []);
  const quizzes =
    lesson === LESSON.counting
      ? [quizStanding(QUIZ.counting, "Invented counting quiz", tries("counting"), COUNTING_QUESTIONS, now)]
      : lesson === LESSON.twoQuizzes
        ? [
            quizStanding(QUIZ.twoA, QUIZ_NAME.twoA, tries("twoA"), twoQuestions.twoA, now, 1),
            quizStanding(QUIZ.twoB, QUIZ_NAME.twoB, tries("twoB"), twoQuestions.twoB, now, 2),
          ]
        : lesson === LESSON.hard
          ? [quizStanding(QUIZ.hard, "Invented hard quiz", tries("hard"), twoQuestions.hard, now)]
          : [];
  return {
    asof: new Date(now).toISOString(),
    class: klass,
    level: MODULE.main,
    lesson,
    learners: teacher.learnersOf[standardid].map(person),
    quizzes,
  };
}

export function moduleQuizAnswer(teacher: Teacher, standardid: string, levelid: string, now: number) {
  const klass = teacher.classes.find((c) => c.standardid === standardid)!;
  const module = Object.values(MODULE).find((m) => m.levelid === levelid)!;
  return {
    asof: new Date(now).toISOString(),
    class: klass,
    level: module,
    lesson: null,
    learners: teacher.learnersOf[standardid].map(person),
    quizzes: [
      quizStanding(
        null,
        null,
        moduleQuizTries(module, standardid),
        two(50, "Module question one", "Module question two", [1, 2]),
        now,
        3
      ),
    ],
  };
}

// ---- what the preview reads: a lesson, its practice and its quizzes -----------------------------------------------
// The shapes are those of the student API's lesson and question routes. No
// lesson here has a video or a sound.

export const PRACTICE_ID = "f2000000-0000-4000-8000-000000000001";

interface Asked_ {
  id: string;
  text: string;
  right: string;
  wrong: string;
}

const asQuestion = ({ id, text, right, wrong }: Asked_) => {
  const option = (n: number, words: string, correct: boolean) => ({
    questionoptionid: `${id}-opt-${n}`,
    questionoptiontext: words,
    questionoptionvalue: words,
    questionoptionfile: null,
    questionoptionistext: true,
    questionoptionsequence: n,
    questionoptioniscorrect: correct,
    questionoptionisfraction: false,
    questionoptionisstaticfile: false,
  });
  const body = {
    questiontext: text,
    questionheading: { headingtext: text, headingfile: null },
    questionoptions: [option(1, right, true), option(2, wrong, false)],
    questionfile: null,
    questiondistractors: [],
    questioncorrectvalue: null,
    questionfeedback: null,
  };
  return {
    ...body,
    questionobject: body,
    questionid: id,
    templatetypeid: 1,
    isdeleted: false,
    questionstatus: true,
  };
};

const said = (text: string, id: string): Asked_ => ({ id, text, right: `Right: ${text}`, wrong: `Wrong: ${text}` });

/** The questions of each quiz, in the quiz's order. */
function quizWords(lessonquizid: string): Asked_[] {
  if (lessonquizid === QUIZ.counting) {
    return [...COUNTING_QUESTIONS]
      .sort((a, b) => a[0] - b[0])
      .map(([, , q]) => said(q.templatetypeid === 1 ? q.questiontext : `Counting, ${q.questionid.slice(-2)}`, q.questionid));
  }
  const two =
    lessonquizid === QUIZ.twoA ? twoQuestions.twoA : lessonquizid === QUIZ.twoB ? twoQuestions.twoB : twoQuestions.hard;
  return two.map(([, , q]) => said(q.questiontext, q.questionid));
}

export function lessonContent(lessonid: string) {
  const lesson = Object.values(LESSON).find((l) => l.lessonid === lessonid)!;
  const quizzes =
    lesson === LESSON.counting
      ? [[QUIZ.counting, "Invented counting quiz"]]
      : lesson === LESSON.twoQuizzes
        ? [
            [QUIZ.twoA, QUIZ_NAME.twoA],
            [QUIZ.twoB, QUIZ_NAME.twoB],
          ]
        : lesson === LESSON.noQuiz
          ? []
          : [[QUIZ.hard, "Invented hard quiz"]];
  return {
    ...lesson,
    lessonheading: lesson.lessonname,
    levelid: MODULE.main.levelid,
    lessondescription: "An invented lesson.",
    practicecount: 1,
    quizcount: quizzes.length,
    lessonpasspercentage: PASS,
    lessonstatus: true,
    isdeleted: false,
    lessonlearnings: [],
    lessonplans: [],
    lessonpractices: [{ lessonpracticeid: PRACTICE_ID, lessonpracticename: "Invented practice", lessonpracticeorder: 1 }],
    lessonquizzes: quizzes.map(([lessonquizid, lessonquizname], i) => ({
      lessonquizid,
      lessonquizname,
      lessonquizorder: i + 1,
    })),
  };
}

export const practiceQuestions = () =>
  [said("Practice question one", "f2000000-0000-4000-8000-000000000011"), said("Practice question two", "f2000000-0000-4000-8000-000000000012")].map(
    (q, i) => ({
      lessonpracticeid: PRACTICE_ID,
      lessonpracticequestionid: `${q.id}-row`,
      lessonpracticequestionorder: i + 1,
      lessonpracticequestionstatus: true,
      questionid: q.id,
      question: asQuestion(q),
    })
  );

export const quizQuestions = (lessonquizid: string) =>
  quizWords(lessonquizid).map((q, i) => ({
    lessonquizid,
    lessonquizquestionid: `${q.id}-row`,
    lessonquizquestionorder: i + 1,
    lessonquizquestionstatus: true,
    questionid: q.id,
    question: asQuestion(q),
  }));

export const levelQuestions = (levelid: string) => ({
  levelquizquestions: [1, 2].map((n) => {
    const q = said(n === 1 ? "Module question one" : "Module question two", `f1000000-0000-4000-8000-0000000000${50 + n - 1}`);
    return {
      levelid,
      levelquizquestionid: `${q.id}-row`,
      levelquizquestionorder: n,
      levelquizquestionstatus: true,
      questionid: q.id,
      question: asQuestion(q),
    };
  }),
});
