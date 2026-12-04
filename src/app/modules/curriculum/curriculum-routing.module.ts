import { NgModule, inject } from '@angular/core';
import { Router, RouterModule, Routes } from '@angular/router';
import { AuthGuard } from 'src/app/guards/auth-guard.service';
import { requirePermission } from 'src/app/guards/permission.guard';
import { Role } from 'src/app/models/enums/role.enum';
import { CurriculumIndexComponent } from './curriculum-index/curriculum-index.component';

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
        // The old add form is the new-curriculum form over the list.
        path: 'create',
        pathMatch: 'full',
        redirectTo: () => inject(Router).createUrlTree(['/curriculum', 'index'], { queryParams: { new: '1' } }),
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
        // The old edit form is the settings card of the workspace.
        path: 'update/:curriculumid',
        pathMatch: 'full',
        redirectTo: ({ params }) => `/curriculum/workspace/${params['curriculumid']}`,
      },
    ],
  },
];


@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class CurriculumRoutingModule { }
