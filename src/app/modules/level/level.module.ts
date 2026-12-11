import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { LevelRoutingModule } from './level-routing.module';

/** The old Level screens are retired: this module only holds the redirects of their addresses (see level-routing.module.ts). */
@NgModule({
  imports: [CommonModule, LevelRoutingModule],
})
export class LevelModule { }
