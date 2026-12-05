import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard } from 'src/app/guards/auth-guard.service';
import { Role } from 'src/app/models/enums/role.enum';
import { LEGACY_LESSON_ROUTES, LEGACY_LESSON_SECTION_ROUTES } from '../curriculum/legacy-redirect';
import { LessonPracticeQuestionsComponent } from './lesson-practice-questions/lesson-practice-questions.component';
import { LessonPracticeComponent } from './lesson-practice/lesson-practice.component';
import { LessonQuizQuestionsComponent } from './lesson-quiz-questions/lesson-quiz-questions.component';
import { LessonQuizComponent } from './lesson-quiz/lesson-quiz.component';

const routes: Routes = [
  {
    path: '',
    children: [
      // The old lesson list, create and edit screens are retired: their addresses go to the curriculum list or the workspace.
      ...LEGACY_LESSON_ROUTES,
      // Learning and Teacher plan are edited in the lesson's page: their old addresses go there.
      ...LEGACY_LESSON_SECTION_ROUTES,
      {
        path: 'practice/:lessonid',
        component: LessonPracticeComponent,
        canActivate: [AuthGuard],
        data: {
          crumb: 'Practice',
          roles: [Role.admin, Role.superadmin, Role.user],
        },
      },
      {
        path: 'practice/question/:lessonpracticeid',
        component: LessonPracticeQuestionsComponent,
        canActivate: [AuthGuard],
        data: {
          crumb: 'Practice questions',
          roles: [Role.admin, Role.superadmin, Role.user],
        },
      },
      {
        path: 'quiz/:lessonid',
        component: LessonQuizComponent,
        canActivate: [AuthGuard],
        data: {
          crumb: 'Quiz',
          roles: [Role.admin, Role.superadmin, Role.user],
        },
      },
      {
        path: 'quiz/question/:lessonquizid',
        component: LessonQuizQuestionsComponent,
        canActivate: [AuthGuard],
        data: {
          crumb: 'Quiz questions',
          roles: [Role.admin, Role.superadmin, Role.user],
        },
      },
    ],
  },
];


@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class LessonRoutingModule { }
