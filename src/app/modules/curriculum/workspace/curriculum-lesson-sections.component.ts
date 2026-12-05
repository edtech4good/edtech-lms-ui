import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiLessonContent, EDIT_OLD_SCREEN, SectionKey, sectionsOf } from './curriculum-lesson-logic';
import { WorkspaceIconComponent } from './workspace-icon.component';

/**
 * The lesson's four sections as a read-only overview: Learning, Practice, Quiz and Teacher plan, each with its count, its words
 * and its rows (name and on/off, and the question count of a practice or a quiz). Editing is still in the old section screens,
 * which each section links to; a practice or a quiz row links to its own questions.
 */
@Component({
  selector: 'app-curriculum-lesson-sections',
  standalone: true,
  imports: [RouterLink, WorkspaceIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (section of sections(); track section.key) {
      <section class="section" [attr.aria-labelledby]="'sec-h-' + section.key" [attr.data-testid]="'section-' + section.key">
        <div class="sec-head">
          <span class="sec-tile" aria-hidden="true" [style.background]="colours[section.key]"></span>
          <div class="sec-text">
            <h2 [id]="'sec-h-' + section.key" data-testid="section-title">{{ section.title }} <span class="count" data-testid="section-count">· {{ section.count }}</span></h2>
            <span class="subline" data-testid="section-subline">{{ section.subline }}</span>
          </div>
          @if (section.editRoute; as route) {
          <a class="btn small" [routerLink]="route" [attr.aria-label]="editLabel + ': ' + section.title" data-testid="section-edit">{{ editLabel }}</a>
          }
        </div>
        @if (section.rows.length === 0) {
          <p class="empty" data-testid="section-empty">Nothing here yet.</p>
        } @else {
          <ul class="rows">
            @for (row of section.rows; track row.id) {
              <li class="row" data-testid="section-row">
                <div class="row-text">
                  <span class="row-name" data-testid="section-row-name">{{ row.name }}</span>
                  @if (row.meta) {
                    <span class="row-meta" data-testid="section-row-meta">{{ row.meta }}</span>
                  }
                </div>
                @if (row.off) {
                  <app-ws-icon name="hidden" [size]="16" />
                }
                <span class="row-state" data-testid="section-row-state">{{ row.off ? 'Off' : 'On' }}</span>
                @if (row.questionsRoute; as route) {
                  <a class="btn small" [routerLink]="route" [attr.aria-label]="'Edit questions of ' + row.name + ' in the old screen'" data-testid="section-row-edit">Questions</a>
                }
              </li>
            }
          </ul>
        }
      </section>
    }
  `,
  styles: [
    `
      :host { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-body); color: var(--color-ink); }
      .section { background: #fff; border-radius: 24px; box-shadow: inset 0 0 0 1.5px var(--color-edge); padding: 20px 28px; display: flex; flex-direction: column; gap: 10px; }
      .sec-head { display: flex; align-items: center; gap: 12px; }
      .sec-tile { width: 36px; height: 36px; flex-shrink: 0; border-radius: 11px; }
      .sec-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      h2 { margin: 0; font: 700 17px/1.6 var(--font-body); }
      .count { font: 500 13px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .subline { font: 400 13px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .rows { list-style: none; margin: 0; padding: 0 0 0 48px; display: flex; flex-direction: column; gap: 4px; }
      .row { display: flex; align-items: center; gap: 12px; padding: 6px 8px; border-radius: 14px; box-shadow: inset 0 0 0 1.5px #eef1f8; }
      .row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      .row-name { font: 500 14px/1.7 var(--font-body); overflow-wrap: anywhere; }
      .row-meta { font: 400 12px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .row-state { font: 600 12px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .empty { margin: 0 0 0 48px; font: 400 14px/1.7 var(--font-body); color: var(--color-text-2-dark); }
      .btn { display: inline-flex; align-items: center; min-height: 36px; padding: 0 14px; border-radius: 12px; background: #fff; color: var(--color-ink); font: 600 13px/1 var(--font-body); text-decoration: none; box-shadow: 0 3px 0 #cbd5e1, inset 0 0 0 1.5px var(--color-field-edge); }
      .btn:focus-visible { outline: 2px solid var(--color-action); outline-offset: 2px; }
    `,
  ],
})
export class CurriculumLessonSectionsComponent {
  readonly content = input.required<ApiLessonContent>();
  readonly sections = computed(() => sectionsOf(this.content()));
  readonly editLabel = EDIT_OLD_SCREEN;
  readonly colours: Record<SectionKey, string> = { learning: '#0E8A94', practice: '#6D5BD0', quiz: '#E0560A', plan: '#C98F00' };
}
