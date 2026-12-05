import { CommonModule } from '@angular/common';
import { CUSTOM_ELEMENTS_SCHEMA, NgModule } from '@angular/core';
import { SharedModule } from 'src/app/shared/shared.module';
import { LevelRoutingModule } from './level-routing.module';
import { LevelQuizComponent } from './level-quiz/level-quiz.component';
import { SharedComponentsModule } from '../shared-modules/shared-components.module';


@NgModule({
  declarations: [
    LevelQuizComponent,
  ],
  imports: [
    CommonModule,
    SharedModule,
    LevelRoutingModule,
    SharedComponentsModule
  ],
  providers: [
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class LevelModule { }
