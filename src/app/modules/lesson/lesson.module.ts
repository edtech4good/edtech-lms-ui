import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { LessonRoutingModule } from './lesson-routing.module';

/** The lesson's old addresses: every one redirects (the lesson is edited in the Curricula workspace). */
@NgModule({
  imports: [CommonModule, LessonRoutingModule],
})
export class LessonModule { }
