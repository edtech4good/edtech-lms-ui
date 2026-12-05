import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { LEGACY_LESSON_ROUTES, LEGACY_LESSON_SECTION_ROUTES } from '../curriculum/legacy-redirect';

const routes: Routes = [
  {
    path: '',
    children: [
      // The old lesson list, create and edit screens are retired: their addresses go to the curriculum list or the workspace.
      ...LEGACY_LESSON_ROUTES,
      // Learning, Teacher plan, Practice and Quiz (and the screens of a practice's or a quiz's questions) are edited in the lesson's
      // page: their old addresses go there.
      ...LEGACY_LESSON_SECTION_ROUTES,
    ],
  },
];


@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class LessonRoutingModule { }
