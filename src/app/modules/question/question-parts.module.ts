import { CUSTOM_ELEMENTS_SCHEMA, NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SharedModule } from 'src/app/shared/shared.module';
import { SharedComponentsModule } from '../shared-modules/shared-components.module';
import { QuestionAssociateComponent } from './question-associate/question-associate.component';
import { QuestionDistractorComponent } from './question-distractor/question-distractor.component';
import { QuestionHeadingComponent } from './question-heading/question-heading.component';
import { QuestionOptionHolderComponent } from './question-option-holder/question-option-holder.component';
import { QuestionOptionComponent } from './question-option/question-option.component';

/**
 * The pieces a question form is made of (heading, options, distractors, associations), declared once so the question form can be
 * used from the question screens and from the Curricula workspace's picker without importing the question module's routes.
 */
@NgModule({
  declarations: [
    QuestionHeadingComponent,
    QuestionDistractorComponent,
    QuestionAssociateComponent,
    QuestionOptionComponent,
    QuestionOptionHolderComponent,
  ],
  imports: [CommonModule, SharedModule, SharedComponentsModule],
  exports: [
    QuestionHeadingComponent,
    QuestionDistractorComponent,
    QuestionAssociateComponent,
    QuestionOptionComponent,
    QuestionOptionHolderComponent,
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class QuestionPartsModule {}
