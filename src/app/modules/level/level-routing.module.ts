import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard } from 'src/app/guards/auth-guard.service';
import { Role } from 'src/app/models/enums/role.enum';
import { LEGACY_LEVEL_ROUTES } from '../curriculum/legacy-redirect';
import { LevelQuizComponent } from './level-quiz/level-quiz.component';

const routes: Routes = [
  {
    path: '',
    children: [
      // The old Level list, create and edit screens are retired: those addresses go to the curriculum list or the workspace.
      ...LEGACY_LEVEL_ROUTES,
      {
        path: 'quiz/:levelid',
        component: LevelQuizComponent,
        canActivate: [AuthGuard],
        data: {
          crumb: 'Quiz',
          roles: [Role.admin, Role.superadmin, Role.user],
        },
      }
    ],
  },
];


@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class LevelRoutingModule { }
