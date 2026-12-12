import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { LevelQuizQuestionService } from 'src/app/services/level.quiz.question.service';
import { Section } from './curriculum-lesson-logic';
import {
  ApiModuleQuizContent,
  QUESTIONS_HEADING,
  SCORE_NOTE,
  VISIBILITY_NOTE,
  pointsNote,
  quizEyebrow,
  quizTitle,
  ruleText,
} from './curriculum-module-quiz-logic';
import { CurriculumQuestionSectionComponent } from './curriculum-question-section.component';
import { TreeNode, stateWords } from './curriculum-tree-logic';
import { WorkspaceIconComponent } from './workspace-icon.component';

/**
 * The module quiz page of the Curricula workspace (design w8): the card (its title and state come from the module, the pass-mark
 * rule is a locked box, two notes) and the Questions section, which is the lesson page's question section in its module mode.
 * The page reads `level/quiz/content/:levelid` once and again after every change.
 */
@Component({
  selector: 'app-curriculum-module-quiz',
  standalone: true,
  imports: [CurriculumQuestionSectionComponent, WorkspaceIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card" aria-labelledby="mq-h" data-testid="quiz-card">
      <div class="head">
        <div class="head-text">
          <div class="eyebrow" data-testid="quiz-eyebrow">{{ eyebrow() }}</div>
          <h2 id="mq-h" #heading tabindex="-1" data-testid="quiz-title">{{ title() }}</h2>
        </div>
        <span class="pill" [class]="'st-' + node().state" data-testid="quiz-state"><app-ws-icon [name]="icon()" [size]="14" />{{ stateText() }}</span>
      </div>
      <p class="note" data-testid="quiz-visibility-note">{{ visibilityNote }}</p>
      @switch (readState()) {
        @case ('loading') {
          <p class="note" role="status" data-testid="quiz-loading">Loading the quiz…</p>
        }
        @case ('missing') {
          <p class="note" role="alert" data-testid="quiz-missing">This quiz could not be found. Its module may have been deleted.</p>
        }
        @case ('forbidden') {
          <p class="note" role="alert" data-testid="quiz-forbidden">You don't have access to this quiz.</p>
        }
        @case ('failed') {
          <p class="note" role="alert" data-testid="quiz-failed">
            This quiz could not be loaded. Check the connection and try again.
            <button type="button" class="btn" (click)="retry()" data-testid="quiz-retry">Try again</button>
          </p>
        }
        @default {
          <div class="rule" data-testid="quiz-rule">
            <span class="rule-icon"><app-ws-icon name="lock" [size]="18" [stroke]="2.2" /></span>
            <div class="rule-text"><span data-testid="quiz-rule-text">{{ rule() }}</span> @if (points()) { <span class="pts" data-testid="quiz-points">{{ points() }}</span> }</div>
          </div>
          <div class="strip" role="note" data-testid="quiz-score-note"><app-ws-icon name="info" [size]="20" [stroke]="2.2" /><span>{{ scoreNote }}</span></div>
        }
      }
    </section>
    @if (content(); as c) {
      <app-curriculum-question-section kind="level" [section]="section()" [module]="c" [locked]="locked()" [organisationId]="organisationId()" (moduleChanged)="onChanged($event)" />
    }
  `,
  styles: [
    `
      :host { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-body); color: var(--color-ink); }
      .card { background: #fff; border-radius: 24px; box-shadow: inset 0 0 0 1.5px var(--color-edge); padding: 24px 28px; display: flex; flex-direction: column; gap: 14px; }
      .head { display: flex; align-items: flex-start; gap: 14px; }
      .head-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      .eyebrow { font: 600 12px/1.7 var(--font-body); letter-spacing: 0.12em; color: var(--color-text-2-dark); overflow-wrap: anywhere; }
      h2 { margin: 0; font: 700 22px/1.7 var(--font-body); overflow-wrap: anywhere; }
      h2:focus { outline: none; }
      h2:focus-visible { outline: 2px solid var(--color-action); outline-offset: 4px; border-radius: 6px; }
      .pill { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 0 12px 0 8px; border-radius: 999px; font: 600 13px/1 var(--font-body); white-space: nowrap; background: var(--color-slate-tint); color: var(--color-text-2-dark); }
      .pill.st-published { background: var(--color-published-tint); color: var(--color-published-ink); }
      .pill.st-changed { background: var(--color-plan-tint); color: var(--color-plan-ink); }
      .note { margin: 0; font: 400 14px/1.7 var(--font-body); color: var(--color-text-2-dark); }
      .rule { display: flex; align-items: center; gap: 14px; border-radius: 20px; background: var(--color-paper); box-shadow: inset 0 0 0 1.5px var(--color-edge); padding: 14px 18px; }
      .rule-icon { width: 36px; height: 36px; flex-shrink: 0; border-radius: 11px; background: #fff; box-shadow: inset 0 0 0 1.5px var(--color-edge); display: flex; align-items: center; justify-content: center; }
      .rule-text { flex: 1; font: 500 14px/1.7 var(--font-body); overflow-wrap: anywhere; }
      .pts { color: var(--color-text-2-dark); white-space: nowrap; margin-left: 6px; }
      .strip { display: flex; align-items: center; gap: 12px; border-radius: 16px; background: var(--color-plan-tint); color: var(--color-plan-ink); padding: 12px 16px; font: 500 14px/1.7 var(--font-body); }
      .btn { display: inline-flex; align-items: center; min-height: 36px; padding: 0 14px; border: none; border-radius: 12px; background: #fff; color: var(--color-ink); font: 600 13px/1 var(--font-body); cursor: pointer; box-shadow: 0 3px 0 #cbd5e1, inset 0 0 0 1.5px var(--color-field-edge); }
    `,
  ],
})
export class CurriculumModuleQuizComponent {
  private readonly service = inject(LevelQuizQuestionService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  /** The quiz node of the tree (`quiz:<levelid>`): its id is the module's, its state the module's. */
  readonly node = input.required<TreeNode>();
  readonly moduleName = input.required<string>();
  /** The page is reading the tree again after a change: the questions wait. */
  readonly locked = input(false);
  readonly organisationId = input<string | null>(null);
  /** A change went through: the page reads the tree again (the question count and the module's points moved). */
  readonly changed = output<void>();

  readonly content = signal<ApiModuleQuizContent | null>(null);
  readonly readState = signal<'loading' | 'ready' | 'missing' | 'forbidden' | 'failed'>('loading');
  private read: Subscription | null = null;
  private shownId = '';

  readonly visibilityNote = VISIBILITY_NOTE;
  readonly scoreNote = SCORE_NOTE;
  readonly eyebrow = computed(() => quizEyebrow(this.moduleName()));
  readonly title = computed(() => quizTitle(this.moduleName()));
  readonly stateText = computed(() => stateWords(this.node().state));
  readonly icon = computed(() => (this.node().state === 'published' ? 'published' : this.node().state === 'changed' ? 'changed' : 'never'));
  readonly rule = computed(() => ruleText(this.content()?.curriculumname));
  readonly points = computed(() => pointsNote(this.content()?.quiz_points));
  readonly section = computed<Section>(() => ({ key: 'quiz', title: QUESTIONS_HEADING, subline: '', count: String(this.content()?.questions?.length ?? 0), rows: [] }));

  constructor() {
    // Only a different module reads the quiz: the tree being read again after a change hands down a new node object with the same
    // id, and the section has already read the quiz again itself.
    const id$ = computed(() => this.node().id);
    effect(() => {
      const id = id$();
      untracked(() => {
        if (this.shownId !== id) {
          this.shownId = id;
          this.content.set(null);
          this.readState.set('loading');
        }
        this.load(id);
      });
    });
  }

  private load(id: string): void {
    this.read?.unsubscribe();
    this.read = this.service.content(id).subscribe({
      next: (res) => {
        const data = res?.data as ApiModuleQuizContent | undefined;
        if (!data || data.levelid !== id) return this.fail(404);
        this.content.set(data);
        this.readState.set('ready');
      },
      error: (e: HttpErrorResponse) => this.fail(e.status),
    });
  }

  private fail(status: number): void {
    if (this.content() !== null) return;
    this.readState.set(status === 400 || status === 404 ? 'missing' : status === 403 ? 'forbidden' : 'failed');
  }

  retry(): void {
    this.readState.set('loading');
    this.load(this.node().id);
  }

  onChanged(data: ApiModuleQuizContent): void {
    this.content.set(data);
    this.changed.emit();
  }

  focusHeading(): void {
    this.heading()?.nativeElement.focus();
  }
}
