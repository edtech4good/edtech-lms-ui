import { CUSTOM_ELEMENTS_SCHEMA, NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';

import { QuestionRoutingModule } from './question-routing.module';
import { QuestionCreateComponent } from './question-create/question-create.component';
import { SharedModule } from 'src/app/shared/shared.module';
import { QuestionIndexComponent } from '../question/question-index/question-index.component';
import { QuestionUpdateComponent } from './question-update/question-update.component';
import { QuestionFormComponent } from './question-form/question-form.component';
import { QuestionPartsModule } from './question-parts.module';
import { SharedComponentsModule } from '../shared-modules/shared-components.module';


@NgModule({
  declarations: [
    QuestionCreateComponent,
    QuestionUpdateComponent,
    QuestionIndexComponent
  ],
  imports: [
    CommonModule,
    SharedModule,
    SharedComponentsModule,
    QuestionPartsModule,
    QuestionFormComponent,
    QuestionRoutingModule
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class QuestionModule { }
