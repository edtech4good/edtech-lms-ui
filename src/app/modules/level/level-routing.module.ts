import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { LEGACY_LEVEL_ROUTES } from '../curriculum/legacy-redirect';

const routes: Routes = [
  {
    path: '',
    // The old Level list, create and edit screens and the module quiz screen are retired: those addresses go to the curriculum list or the workspace.
    children: [...LEGACY_LEVEL_ROUTES],
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class LevelRoutingModule { }
