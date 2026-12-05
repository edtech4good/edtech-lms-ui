import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ApiLessonContent, sectionsOf } from './curriculum-lesson-logic';
import { CurriculumMediaSectionComponent } from './curriculum-media-section.component';
import { CurriculumQuestionSectionComponent } from './curriculum-question-section.component';

/** The lesson's four sections, each edited in place: Learning and Teacher plan (media), Practice and Quiz (bank questions). */
@Component({
  selector: 'app-curriculum-lesson-sections',
  standalone: true,
  imports: [CurriculumMediaSectionComponent, CurriculumQuestionSectionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (section of sections(); track section.key) {
      @if (section.key === 'learning' || section.key === 'plan') {
        <app-curriculum-media-section [kind]="section.key === 'plan' ? 'plan' : 'learning'" [section]="section" [content]="content()" [locked]="locked()" [organisationId]="organisationId()" (changed)="changed.emit($event)" />
      } @else {
        <app-curriculum-question-section [kind]="section.key === 'quiz' ? 'quiz' : 'practice'" [section]="section" [content]="content()" [locked]="locked()" [organisationId]="organisationId()" (changed)="changed.emit($event)" />
      }
    }
  `,
  styles: [
    `
      :host { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-body); color: var(--color-ink); }
    `,
  ],
})
export class CurriculumLessonSectionsComponent {
  readonly content = input.required<ApiLessonContent>();
  /** The page is reading the tree again: the editable sections wait. */
  readonly locked = input(false);
  /** The organisation that owns the curriculum, for the pickers. */
  readonly organisationId = input<string | null>(null);
  /** A section was changed and the lesson read again: the new content. */
  readonly changed = output<ApiLessonContent>();
  readonly sections = computed(() => sectionsOf(this.content()));
}
