import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { Observable, catchError, map, of, switchMap } from 'rxjs';
import { AuthGuard } from 'src/app/guards/auth-guard.service';
import { Role } from 'src/app/models/enums/role.enum';
import { GradeService } from 'src/app/services/grade.service';
import { LessonService } from 'src/app/services/lesson.service';
import { LevelService } from 'src/app/services/level.service';
import { LIST_COMMANDS, LIST_URL, LegacyKind, curriculumIdOfGrade, gradeIdOfLevel, legacyParam, levelIdOfLesson, lookupFailedText, workspaceTarget } from './legacy-redirect-logic';

/** A read that answered without the id the next step needs: treated as a missing row. */
class NoIdError extends Error {
  status = 404;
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
    const notification = inject(NzNotificationService);
    const id = route.paramMap.get(legacyParam(kind)) ?? '';
    const need = <T>(value: T | null): T => {
      if (value === null) throw new NoIdError();
      return value;
    };
    const curriculumOfGrade = (gradeId: string): Observable<string> => grades.lookup(gradeId).pipe(map((a) => need(curriculumIdOfGrade(a))));
    const curriculumOfLevel = (levelId: string): Observable<string> => levels.lookup(levelId).pipe(map((a) => need(gradeIdOfLevel(a))), switchMap(curriculumOfGrade));
    const curriculum$: Observable<string> =
      kind === 'grade'
        ? curriculumOfGrade(id)
        : kind === 'level'
          ? curriculumOfLevel(id)
          : lessons.lookup(id).pipe(map((a) => need(levelIdOfLesson(a))), switchMap(curriculumOfLevel));
    return curriculum$.pipe(
      map((curriculumId) => {
        const target = workspaceTarget(curriculumId, kind, id);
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

/** The same for `/level/…`, without the quiz address, which is still its own screen. */
export const LEGACY_LEVEL_ROUTES: Routes = [
  toList(''),
  toList('index'),
  toList('create'),
  { path: 'update/:levelid', canActivate: [AuthGuard, legacyRedirect('level')], data: { roles: ROLES }, children: [] },
];

/** The same for `/lesson/…`: the lists and the create form go to the curriculum list; an edit address goes to the workspace. The screens of a lesson's sections are not here. */
export const LEGACY_LESSON_ROUTES: Routes = [
  toList(''),
  toList('index'),
  toList('create'),
  { path: 'update/:lessonid', canActivate: [AuthGuard, legacyRedirect('lesson')], data: { roles: ROLES }, children: [] },
];

/** The old Learning and Teacher plan screens of a lesson, now edited in the lesson's page: their addresses go to the workspace with that lesson selected. */
export const LEGACY_LESSON_SECTION_ROUTES: Routes = [
  { path: 'learning/:lessonid', canActivate: [AuthGuard, legacyRedirect('lesson')], data: { roles: ROLES }, children: [] },
  { path: 'teacher-plan/:lessonid', canActivate: [AuthGuard, legacyRedirect('lesson')], data: { roles: ROLES }, children: [] },
];
