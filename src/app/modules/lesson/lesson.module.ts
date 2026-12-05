import { CommonModule } from '@angular/common';
import { CUSTOM_ELEMENTS_SCHEMA, NgModule } from '@angular/core';
import { SharedModule } from 'src/app/shared/shared.module';
import { LessonRoutingModule } from './lesson-routing.module';
import { LessonPracticeComponent } from './lesson-practice/lesson-practice.component';
import { LessonQuizComponent } from './lesson-quiz/lesson-quiz.component';
import { LessonQuizQuestionsComponent } from './lesson-quiz-questions/lesson-quiz-questions.component';
import { LessonPracticeQuestionsComponent } from './lesson-practice-questions/lesson-practice-questions.component';
import { SharedComponentsModule } from '../shared-modules/shared-components.module';


@NgModule({
  declarations: [
    LessonPracticeComponent,
    LessonQuizComponent,
    LessonQuizQuestionsComponent,
    LessonPracticeQuestionsComponent,
  ],
  imports: [
    CommonModule,
    SharedComponentsModule,
    SharedModule,
    LessonRoutingModule
  ],
  providers: [
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class LessonModule { }
