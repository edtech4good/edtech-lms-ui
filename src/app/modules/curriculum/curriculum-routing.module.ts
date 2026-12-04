import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard } from 'src/app/guards/auth-guard.service';
import { requirePermission } from 'src/app/guards/permission.guard';
import { Role } from 'src/app/models/enums/role.enum';
import { CurriculumCreateComponent } from './curriculum-create/curriculum-create.component';
import { CurriculumIndexComponent } from './curriculum-index/curriculum-index.component';
import { CurriculumUpdateComponent } from './curriculum-update/curriculum-update.component';

const routes: Routes = [
  {
    path: '',
    children: [
      {
        path: '',
        redirectTo: 'index',
        pathMatch: 'full',
      },
      {
        path: 'index',
        component: CurriculumIndexComponent,
        canActivate: [AuthGuard],
        data: {
          roles: [Role.admin, Role.superadmin, Role.user],
        },
      },
      {
        path: 'create',
        component: CurriculumCreateComponent,
        canActivate: [AuthGuard],
        data: {
          crumb: 'New',
          roles: [Role.admin, Role.superadmin, Role.user],
        },
      },
      {
        path: 'workspace/:curriculumid',
        loadComponent: () =>
          import('./workspace/curriculum-workspace.component').then((m) => m.CurriculumWorkspaceComponent),
        canActivate: [AuthGuard, requirePermission('view_curriculum')],
        data: {
          group: 'Content',
          roles: [Role.admin, Role.superadmin, Role.user],
        },
      },
      {
        path: 'update/:curriculumid',
        component: CurriculumUpdateComponent,
        canActivate: [AuthGuard],
        data: {
          crumb: 'Edit',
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
export class CurriculumRoutingModule { }
