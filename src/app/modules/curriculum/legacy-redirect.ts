import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { Observable, catchError, map, of, switchMap } from 'rxjs';
import { AuthGuard } from 'src/app/guards/auth-guard.service';
import { Role } from 'src/app/models/enums/role.enum';
import { GradeService } from 'src/app/services/grade.service';
import { LessonPracticeQuestionService } from 'src/app/services/lesson.practice.question.service';
import { LessonQuizQuestionService } from 'src/app/services/lesson.quiz.question.service';
import { LessonService } from 'src/app/services/lesson.service';
import { LevelService } from 'src/app/services/level.service';
import { LIST_COMMANDS, LIST_URL, LegacyKind, NO_LESSON_STATUS, curriculumIdOfGrade, gradeIdOfLevel, legacyParam, lessonIdOfLinks, levelIdOfLesson, lookupFailedText, workspaceTarget } from './legacy-redirect-logic';

/** A read that answered without the id the next step needs: treated as a missing row. */
class NoIdError extends Error {
  status = 404;
}

/** A practice or quiz that answered with no link to read its lesson from. */
class NoLessonError extends Error {
  status = NO_LESSON_STATUS;
}

/**
 * The old edit address of a grade or module: the guard reads the row (a module, then its grade) for the curriculum it is in and
 * answers with the workspace's address, so the router goes there directly and nothing is drawn at the old address. A lookup that
 * fails goes to the curriculum list with one notice.
 */
export const legacyRedirect =
  (kind: LegacyKind): CanActivateFn =>
  (route) => {
    const router = inject(Router);
    const grades = inject(GradeService);
    const levels = inject(LevelService);
    const lessons = inject(LessonService);
    const practiceLinks = inject(LessonPracticeQuestionService);
    const quizLinks = inject(LessonQuizQuestionService);
    const notification = inject(NzNotificationService);
    const id = route.paramMap.get(legacyParam(kind)) ?? '';
    const need = <T>(value: T | null): T => {
      if (value === null) throw new NoIdError();
      return value;
    };
    const curriculumOfGrade = (gradeId: string): Observable<string> => grades.lookup(gradeId).pipe(map((a) => need(curriculumIdOfGrade(a))));
    const curriculumOfLevel = (levelId: string): Observable<string> => levels.lookup(levelId).pipe(map((a) => need(gradeIdOfLevel(a))), switchMap(curriculumOfGrade));
    const curriculumOfLesson = (lessonId: string): Observable<string> => lessons.lookup(lessonId).pipe(map((a) => need(levelIdOfLesson(a))), switchMap(curriculumOfLevel));
    // a practice or a quiz is opened as its lesson (the old address named the row, so its lesson is read from its question links)
    const lessonOfLinks = (links: Observable<unknown>): Observable<string> =>
      links.pipe(
        map((a) => {
          const found = lessonIdOfLinks(a);
          if (found === null) throw new NoLessonError();
          return found;
        }),
      );
    const lesson$: Observable<string> | null = kind === 'practice' ? lessonOfLinks(practiceLinks.getpracticequestion(id)) : kind === 'quiz' ? lessonOfLinks(quizLinks.getquizquestion(id)) : null;
    const target$: Observable<{ curriculumId: string; kind: LegacyKind; id: string }> =
      lesson$ !== null
        ? lesson$.pipe(switchMap((lessonId) => curriculumOfLesson(lessonId).pipe(map((curriculumId) => ({ curriculumId, kind: 'lesson' as const, id: lessonId })))))
        : (kind === 'grade' ? curriculumOfGrade(id) : kind === 'level' || kind === 'modulequiz' ? curriculumOfLevel(id) : curriculumOfLesson(id)).pipe(map((curriculumId) => ({ curriculumId, kind, id })));
    return target$.pipe(
      map((found) => {
        const target = workspaceTarget(found.curriculumId, found.kind, found.id);
        return router.createUrlTree(target.commands, { queryParams: target.queryParams });
      }),
      catchError((error: { status?: number }) => {
        notification.create('error', 'Error', lookupFailedText(kind, error?.status));
        return of(router.createUrlTree([...LIST_COMMANDS]));
      }),
    );
  };

const ROLES = [Role.admin, Role.superadmin, Role.user];
const toList = (path: string) => ({ path, pathMatch: 'full' as const, redirectTo: LIST_URL });

/** `/grade/…`: the lists and the create form go to the curriculum list; an edit address goes to the workspace. */
export const LEGACY_GRADE_ROUTES: Routes = [
  toList(''),
  toList('index'),
  toList('create'),
  { path: 'update/:gradeid', canActivate: [AuthGuard, legacyRedirect('grade')], data: { roles: ROLES }, children: [] },
];

/** The same for `/level/…`; the module quiz address goes to the quiz page of the workspace (`?node=quiz:<levelid>`). */
export const LEGACY_LEVEL_ROUTES: Routes = [
  toList(''),
  toList('index'),
  toList('create'),
  { path: 'update/:levelid', canActivate: [AuthGuard, legacyRedirect('level')], data: { roles: ROLES }, children: [] },
  { path: 'quiz/:levelid', canActivate: [AuthGuard, legacyRedirect('modulequiz')], data: { roles: ROLES }, children: [] },
];

/** The same for `/lesson/…`: the lists and the create form go to the curriculum list; an edit address goes to the workspace. The screens of a lesson's sections are not here. */
export const LEGACY_LESSON_ROUTES: Routes = [
  toList(''),
  toList('index'),
  toList('create'),
  { path: 'update/:lessonid', canActivate: [AuthGuard, legacyRedirect('lesson')], data: { roles: ROLES }, children: [] },
];

/**
 * The old Learning, Teacher plan, Practice and Quiz screens of a lesson, and the screens of a practice's or a quiz's questions, are
 * now edited in the lesson's page: their addresses go to the workspace with that lesson selected. The two that name a practice or
 * a quiz rather than a lesson find the lesson from that row's question links.
 */
export const LEGACY_LESSON_SECTION_ROUTES: Routes = [
  { path: 'learning/:lessonid', canActivate: [AuthGuard, legacyRedirect('lesson')], data: { roles: ROLES }, children: [] },
  { path: 'teacher-plan/:lessonid', canActivate: [AuthGuard, legacyRedirect('lesson')], data: { roles: ROLES }, children: [] },
  { path: 'practice/:lessonid', canActivate: [AuthGuard, legacyRedirect('lesson')], data: { roles: ROLES }, children: [] },
  { path: 'quiz/:lessonid', canActivate: [AuthGuard, legacyRedirect('lesson')], data: { roles: ROLES }, children: [] },
  { path: 'practice/question/:lessonpracticeid', canActivate: [AuthGuard, legacyRedirect('practice')], data: { roles: ROLES }, children: [] },
  { path: 'quiz/question/:lessonquizid', canActivate: [AuthGuard, legacyRedirect('quiz')], data: { roles: ROLES }, children: [] },
];
