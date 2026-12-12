import { A11yModule } from '@angular/cdk/a11y';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, OnInit, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgxPermissionsService } from 'ngx-permissions';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { firstValueFrom } from 'rxjs';
import { Question } from 'src/app/models/question.model';
import { QuestionService } from '../../question/services/question.service';
import { LessonPracticeQuestionService } from 'src/app/services/lesson.practice.question.service';
import { LessonPracticeService } from 'src/app/services/lesson.practice.service';
import { LessonQuizQuestionService } from 'src/app/services/lesson.quiz.question.service';
import { LessonQuizService } from 'src/app/services/lesson.quiz.service';
import { LevelQuizQuestionService } from 'src/app/services/level.quiz.question.service';
import { LessonService } from 'src/app/services/lesson.service';
import { ApiLessonContent, Section } from './curriculum-lesson-logic';
import {
  ApiModuleQuizContent,
  Chip,
  LESSON_TIE_NOTE,
  MODULE_QUIZ_PERMISSION,
  NONE_ON_NOTE,
  NO_QUESTIONS,
  chipOf,
  lessonValueOf,
  moduleGroup,
} from './curriculum-module-quiz-logic';
import {
  BANK_PERMISSION,
  BankQuestion,
  EDIT_QUESTION_PERMISSION,
  NEW_QUESTION,
  NO_QUESTIONS_YET,
  PickerTab,
  QUESTION_PERMISSION,
  QuestionGroup,
  QuestionKind,
  QuestionRow,
  REMOVE_STAYS,
  SECTION_REREAD_FAILED,
  AddPlan,
  addPlan,
  addedText,
  editLabel,
  emptyWarning,
  groupSwitchLabel,
  groupsOf,
  inOrder,
  linkedIds,
  refusalLine,
  removeAsk,
  removeLabel,
  removedText,
  reorderIds,
  severalNote,
  switchedText,
  WRITE_PERMISSION,
  writeOutcome,
  writePlan,
} from './curriculum-question-logic';
import { CurriculumQuestionPickerComponent } from './curriculum-question-picker.component';
import { WorkspaceIconComponent } from './workspace-icon.component';
import {
  Grab,
  ORDER_SAVED,
  cancelGrab,
  cancelledText,
  droppedText,
  dropGrab,
  edgeText,
  grab,
  grabbedText,
  handleLabel,
  moveGrab,
  moveId,
  movedText,
  positionOf,
  sameOrder,
} from './curriculum-reorder-logic';

interface PlanFailure {
  stage: 'group' | 'noid' | 'link';
  label: string;
  status: number | undefined;
  body: unknown;
}

/**
 * One editable section of the lesson page, Practice or Quiz: each practice (or quiz) the lesson has, with its name, points and
 * switch, and its question rows (drag handle, type tile, the question's words, a switch, remove), and "Add from bank" with the
 * picker. A lesson that has none gets one made, named after it, when the first question is added. Every change is one request
 * and the section stays locked until the request and the re-read of the lesson have answered; a refusal puts the old state back.
 */
@Component({
  selector: 'app-curriculum-question-section',
  standalone: true,
  imports: [A11yModule, DragDropModule, RouterLink, CurriculumQuestionPickerComponent, WorkspaceIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="section" [attr.aria-labelledby]="'q-h-' + kind()" [attr.data-testid]="'section-' + kind()">
      <div class="sec-head">
        <span class="sec-tile" aria-hidden="true" [style.background]="colour()"><app-ws-icon [name]="tileIcon()" [size]="18" [stroke]="2.2" /></span>
        <div class="sec-text">
          <h2 [id]="'q-h-' + kind()" #heading tabindex="-1" data-testid="section-title">{{ section().title }} <span class="count" data-testid="section-count">· {{ section().count }}</span></h2>
          <span class="subline" data-testid="section-subline">{{ section().subline }}</span>
        </div>
        @if ((groups().length === 0 || isLevel()) && canWriteHere()) {
          <button type="button" class="btn small" [disabled]="locked() || working()" (click)="openPicker(null, 'write')" data-testid="question-new">{{ newLabel }}</button>
        }
        @if ((groups().length === 0 || isLevel()) && canAddHere()) {
          <button type="button" class="btn small" [disabled]="locked() || working()" (click)="openPicker(null)" data-testid="question-add">Add from bank</button>
        }
      </div>
      @if (groups().length === 0) {
        <p class="empty" data-testid="section-empty">{{ none() }}</p>
      }
      @if (several()) {
        <p class="empty" data-testid="section-several">{{ severalText() }}</p>
      }
      @for (g of groups(); track g.id) {
        <div class="group" [class.flat]="isLevel()" [attr.data-testid]="'group-' + kind()" [attr.data-id]="g.id">
          @if (!isLevel()) {
          <div class="group-head">
            <span class="group-name" data-testid="group-name">{{ g.name }}</span>
            @if (g.points) {
              <span class="group-points" data-testid="group-points">{{ g.points }}</span>
            }
            <span class="spacer"></span>
            @if (canUpdateRow()) {
              <button type="button" role="switch" class="sw" [class.on]="!g.off" [attr.aria-checked]="!g.off" [attr.aria-label]="groupLabel(g)" [disabled]="locked() || working()" (click)="toggleGroup(g)" data-testid="group-switch">
                <span class="sw-thumb" aria-hidden="true"></span>
              </button>
            }
            <span class="row-state" data-testid="group-state">{{ g.off ? 'Off' : 'On' }}</span>
            @if (canWriteHere()) {
              <button type="button" class="btn small" [disabled]="locked() || working()" (click)="openPicker(g.id, 'write')" data-testid="question-new">{{ newLabel }}</button>
            }
            @if (canAddHere()) {
              <button type="button" class="btn small" [disabled]="locked() || working()" (click)="openPicker(g.id)" data-testid="question-add">Add from bank</button>
            }
          </div>
          }
          @if (g.empty) {
            <p class="warn" role="note" data-testid="group-empty-warning">{{ warning() }}</p>
          }
          @if (g.rows.length === 0) {
            <p class="empty inner" data-testid="group-empty">{{ none() }}</p>
          } @else {
            <ul class="rows" cdkDropList cdkDropListLockAxis="y" [cdkDropListDisabled]="dragOff(g)" (cdkDropListDropped)="onDrop(g, $event)" data-testid="question-list">
              @for (row of shown(g); track row.id) {
                <li class="row" cdkDrag (cdkDragStarted)="cancelHold()" [cdkDragDisabled]="dragOff(g)" [class.grabbed]="grabbed()?.id === row.id" [class.dim]="row.state !== 'ok'" [attr.data-id]="row.id" data-testid="question-row">
                  @if (handles(g)) {
                    <button
                      type="button"
                      class="handle"
                      cdkDragHandle
                      [attr.aria-label]="handleName(row)"
                      [attr.aria-pressed]="grabbed()?.id === row.id"
                      [attr.aria-describedby]="'q-hint-' + kind()"
                      [attr.aria-disabled]="working() ? 'true' : null"
                      (keydown)="onHandleKey($event, g, row)"
                      (blur)="onHandleBlur(row)"
                      data-testid="question-handle"
                      [attr.data-id]="row.id"
                    >
                      <span aria-hidden="true">⋮⋮</span>
                    </button>
                  }
                  <span class="tile" aria-hidden="true" data-testid="question-tile">{{ row.tile }}</span>
                  <div class="row-text">
                    <span class="row-name" [attr.title]="row.name" data-testid="question-text">{{ row.name }}</span>
                    @if (row.meta) {
                      <span class="row-meta" data-testid="question-meta">{{ row.meta }}</span>
                    }
                    @if (row.note) {
                      <span class="row-note" data-testid="question-note">{{ row.note }}</span>
                    }
                  </div>
                  @if (isLevel() && chipOf(row); as chip) {
                    <span class="chip-wrap" [class.warn-chip]="chip.warn" data-testid="lesson-chip">
                      @if (chip.warn) {
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" style="flex-shrink: 0"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
                      }
                      <span class="chip-text" [id]="'lc-' + row.id" [attr.title]="chip.text" data-testid="lesson-chip-text">{{ chip.text }}</span>
                      <app-ws-icon name="chevronDown" [size]="14" [stroke]="2.2" />
                      <select class="chip-select" [attr.aria-label]="chip.label" [attr.aria-describedby]="chip.warn ? 'lc-' + row.id : null" [disabled]="locked() || working() || !mayReorder()" (change)="onLesson(row, $event)" data-testid="lesson-select">
                        @for (o of chip.options; track o.value) {
                          <option [value]="o.value" [selected]="o.value === chip.value">{{ o.label }}</option>
                        }
                      </select>
                    </span>
                  }
                  @if (mayToggle()) {
                    <button
                      type="button"
                      role="switch"
                      class="sw"
                      [class.on]="!row.off"
                      [attr.aria-checked]="!row.off"
                      [attr.aria-label]="row.name"
                      [attr.aria-disabled]="!row.switchEnabled ? 'true' : null"
                      [attr.aria-describedby]="row.switchReason ? 'q-why-' + row.id : null"
                      [attr.title]="row.switchReason || null"
                      [disabled]="locked() || working()"
                      (click)="toggleRow(g, row)"
                      data-testid="question-switch"
                    >
                      <span class="sw-thumb" aria-hidden="true"></span>
                    </button>
                  }
                  @if (row.switchReason) {
                    <span class="sr-only" [id]="'q-why-' + row.id" data-testid="question-why">{{ row.switchReason }}</span>
                  }
                  <span class="row-state" data-testid="question-state">{{ row.off ? 'Off' : 'On' }}</span>
                  @if (canEditQuestion() && row.editable) {
                    <a class="edit" [routerLink]="['/question/update', row.questionid, editParams()]" [attr.aria-label]="editName(row)" data-testid="question-edit">Edit</a>
                  }
                  @if (mayRemove()) {
                    <button type="button" class="x" [attr.aria-label]="removeName(row)" [attr.title]="removeName(row)" [disabled]="locked() || working()" (click)="askRemove(g, row)" data-testid="question-remove">
                      <span aria-hidden="true">×</span>
                    </button>
                  }
                </li>
              }
            </ul>
          }
        </div>
      }
      @if (isLevel()) {
        <p class="foot-note" data-testid="lesson-tie-note">{{ tieNote }}</p>
      }
      <div class="sr-only" aria-live="assertive" aria-atomic="true" data-testid="question-live">{{ announcement() }}</div>
      <span class="sr-only" [id]="'q-hint-' + kind()">Press Space to pick up, then use the arrow keys.</span>

      @if (picking()) {
        <app-curriculum-question-picker #picker [kind]="kind()" [lessonName]="ownerName()" [organisationId]="organisationId()" [existing]="held()" [busy]="adding()" [startTab]="pickTab()" [canBank]="hasBank()" [canWrite]="canWriteQuestion()" (closed)="closePicker()" (confirmed)="runAdd($event)" (written)="runWrite($event)" />
      }
      @if (removing(); as pending) {
        <div class="scrim" (mousedown)="onScrim($event)" data-testid="remove-scrim">
          <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="q-remove-title" aria-describedby="q-remove-body" cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (keydown)="onRemoveKey($event)" data-testid="question-remove-confirm">
            <h2 id="q-remove-title" data-testid="question-remove-title">{{ ask() }}</h2>
            <p id="q-remove-body" data-testid="question-remove-body">{{ stays }}</p>
            <div class="actions">
              <button type="button" class="btn" cdkFocusInitial [disabled]="removeBusy()" (click)="cancelRemove()" data-testid="question-remove-cancel">Cancel</button>
              <button type="button" class="btn danger" [disabled]="removeBusy()" (click)="confirmRemove(pending.row)" data-testid="question-remove-ok">{{ removeBusy() ? 'Removing…' : 'Remove' }}</button>
            </div>
          </div>
        </div>
      }
    </section>
  `,
  styles: [
    `
      :host { display: block; font-family: var(--font-body); color: var(--color-ink); }
      .section { background: #fff; border-radius: 24px; box-shadow: inset 0 0 0 1.5px var(--color-edge); padding: 20px 28px; display: flex; flex-direction: column; gap: 10px; }
      .sec-head { display: flex; align-items: center; gap: 12px; }
      .sec-tile { width: 36px; height: 36px; flex-shrink: 0; border-radius: 11px; display: flex; align-items: center; justify-content: center; color: #fff; }
      .sec-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      h2 { margin: 0; font: 700 17px/1.6 var(--font-body); }
      h2:focus { outline: none; }
      .count { font: 500 13px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .subline { font: 400 13px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .group { margin-left: 48px; display: flex; flex-direction: column; gap: 6px; }
      .group.flat { margin-left: 0; }
      .chip-wrap { position: relative; display: inline-flex; align-items: center; gap: 6px; min-height: 34px; box-sizing: border-box; max-width: 280px; min-width: 0; padding: 0 10px 0 12px; border-radius: 10px; background: var(--color-paper); box-shadow: inset 0 0 0 1.5px var(--color-field-edge); font: 600 12px/1.5 var(--font-body); white-space: nowrap; }
      .chip-wrap.warn-chip { background: var(--color-plan-tint); color: var(--color-plan-ink); box-shadow: inset 0 0 0 1.5px var(--color-warning-icon); }
      .chip-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .chip-select { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; font: inherit; }
      .chip-wrap:focus-within { outline: 2px solid var(--color-action); outline-offset: 2px; }
      .foot-note { margin: 0; font: 400 13px/1.7 var(--font-body); color: var(--color-text-2-dark); }
      .group-head { display: flex; align-items: center; gap: 12px; padding: 4px 0; }
      .group-name { font: 600 14px/1.7 var(--font-body); overflow-wrap: anywhere; }
      .group-points { font: 500 12px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .spacer { flex: 1; }
      .warn { margin: 0; padding: 6px 12px; border-radius: 12px; background: #fff7e6; color: #7a4b00; font: 500 13px/1.7 var(--font-body); }
      .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
      .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 6px 8px; border-radius: 14px; background: #fff; box-shadow: inset 0 0 0 1.5px #eef1f8; }
      .row.grabbed { box-shadow: inset 0 0 0 2px var(--color-action); }
      .handle { border: none; background: none; cursor: grab; min-width: 28px; min-height: 36px; font: 700 16px/1 var(--font-body); color: #64748b; border-radius: 8px; }
      .handle:focus-visible, .btn:focus-visible, .x:focus-visible, .sw:focus-visible, .edit:focus-visible { outline: 2px solid var(--color-action); outline-offset: 2px; }
      .tile { width: 36px; height: 36px; flex-shrink: 0; border-radius: 11px; background: #efeafc; color: #4b3aa8; font: 700 11px/36px var(--font-body); text-align: center; }
      .row-text { flex: 1 1 240px; min-width: 240px; display: flex; flex-direction: column; }
      .row-name { font: 500 14px/1.7 var(--font-body); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .row-meta { font: 400 12px/1.7 var(--font-body); color: var(--color-text-2-dark); overflow-wrap: anywhere; }
      .row-note { font: 600 12px/1.7 var(--font-body); color: #9a3412; }
      .row-state { font: 600 12px/1.5 var(--font-body); color: var(--color-text-2-dark); min-width: 24px; }
      .sw { position: relative; width: 40px; height: 22px; border: none; border-radius: 11px; background: #94a3b8; cursor: pointer; padding: 0; flex-shrink: 0; }
      .sw.on { background: var(--color-action); }
      .sw:disabled, .sw[aria-disabled='true'] { opacity: 0.55; cursor: not-allowed; }
      .sw-thumb { position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: left 0.15s; }
      .sw.on .sw-thumb { left: 20px; }
      .edit { font: 600 13px/1.5 var(--font-body); color: var(--color-action); text-decoration: none; padding: 4px 6px; }
      .x { width: 36px; height: 36px; border: none; background: none; border-radius: 10px; font: 400 22px/1 var(--font-body); color: #64748b; cursor: pointer; }
      .x:disabled { opacity: 0.5; cursor: not-allowed; }
      .empty { margin: 0 0 0 48px; font: 400 14px/1.7 var(--font-body); color: var(--color-text-2-dark); }
      .empty.inner { margin-left: 0; }
      .btn { display: inline-flex; align-items: center; min-height: 36px; padding: 0 14px; border: none; border-radius: 12px; background: #fff; color: var(--color-ink); font: 600 13px/1 var(--font-body); cursor: pointer; box-shadow: 0 3px 0 #cbd5e1, inset 0 0 0 1.5px var(--color-field-edge); }
      .btn:disabled { opacity: 0.6; cursor: not-allowed; }
      .btn.danger { background: #b42318; color: #fff; box-shadow: 0 3px 0 #7a1810; }
      .scrim { position: fixed; inset: 0; z-index: 1000; background: rgba(30, 41, 59, 0.45); display: flex; align-items: center; justify-content: center; padding: 16px; overflow: auto; }
      .dialog { width: 480px; max-width: 100%; box-sizing: border-box; background: #fff; border-radius: 24px; box-shadow: 0 24px 60px rgba(9, 16, 29, 0.24); padding: 24px 28px; display: flex; flex-direction: column; gap: 12px; }
      .dialog h2 { font: 700 20px/1.7 var(--font-body); overflow-wrap: anywhere; }
      .dialog p { margin: 0; font: 400 15px/1.75 var(--font-body); color: var(--color-text-2-dark); }
      .actions { display: flex; justify-content: flex-end; gap: 10px; }
      .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
    `,
  ],
})
export class CurriculumQuestionSectionComponent implements OnInit {
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly permissions = inject(NgxPermissionsService);
  private readonly notification = inject(NzNotificationService);
  private readonly lessons = inject(LessonService);
  private readonly practices = inject(LessonPracticeService);
  private readonly quizzes = inject(LessonQuizService);
  private readonly practiceLinks = inject(LessonPracticeQuestionService);
  private readonly quizLinks = inject(LessonQuizQuestionService);
  private readonly levelLinks = inject(LevelQuizQuestionService);
  private readonly questionService = inject(QuestionService);
  private readonly picker = viewChild(CurriculumQuestionPickerComponent);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  readonly kind = input.required<QuestionKind>();
  readonly section = input.required<Section>();
  /** A lesson's practice or quiz: the lesson as read. Not given for a module's own quiz. */
  readonly content = input<ApiLessonContent | null>(null);
  /** A module's own quiz (kind `level`): the page as read. Not given for a lesson. */
  readonly module = input<ApiModuleQuizContent | null>(null);
  /** The page is reading the tree again: nothing here changes meanwhile. */
  readonly locked = input(false);
  /** The organisation that owns the curriculum: the picker lists its questions only (a platform user would see every organisation's). */
  readonly organisationId = input<string | null>(null);
  /** A change went through and the lesson was read again: the new content. */
  readonly changed = output<ApiLessonContent>();
  /** The same for a module's quiz. */
  readonly moduleChanged = output<ApiModuleQuizContent>();

  readonly isLevel = computed(() => this.kind() === 'level');
  /** What owns the links: the lesson, or the module. */
  readonly ownerId = computed(() => this.module()?.levelid ?? this.content()?.lessonid ?? '');
  readonly ownerName = computed(() => this.module()?.levelname ?? this.content()?.lessonname ?? '');
  readonly tileIcon = computed(() => (this.kind() === 'practice' ? 'pencil' : 'checkSquare'));
  readonly colour = computed(() => (this.kind() === 'practice' ? '#6D5BD0' : '#E0560A'));
  readonly groups = computed<QuestionGroup[]>(() => {
    const m = this.module();
    if (this.isLevel()) return m === null ? [] : [moduleGroup(m)];
    const c = this.content();
    return c === null ? [] : groupsOf(c, this.kind());
  });
  readonly tieNote = LESSON_TIE_NOTE;
  readonly none = computed(() => (this.isLevel() ? NO_QUESTIONS : NO_QUESTIONS_YET));
  /** The matrix parameter the question form is opened with, so saving goes back to where it was opened from. */
  readonly editParams = computed(() => (this.isLevel() ? { level: this.ownerId() } : { lesson: this.ownerId() }));
  readonly several = computed(() => this.groups().length > 1);
  readonly severalText = computed(() => severalNote(this.kind(), this.groups().length));
  readonly warning = computed(() => (this.isLevel() ? NONE_ON_NOTE : emptyWarning(this.kind())));
  readonly ask = computed(() => removeAsk(this.kind()));
  readonly stays = REMOVE_STAYS;

  readonly hasLink = signal(false);
  readonly hasBank = signal(false);
  readonly canCreateRow = signal(false);
  readonly canUpdateRow = signal(false);
  readonly canEditQuestion = signal(false);
  readonly canWriteQuestion = signal(false);
  readonly newLabel = NEW_QUESTION;
  readonly pickTab = signal<PickerTab>('bank');
  readonly canLink = computed(() => this.hasLink());
  // a module's quiz has a permission for each action; a lesson's practice and quiz use the one link permission
  readonly mayToggleLevel = signal(false);
  readonly mayRemoveLevel = signal(false);
  readonly mayReorderLevel = signal(false);
  readonly mayToggle = computed(() => (this.isLevel() ? this.mayToggleLevel() : this.hasLink()));
  readonly mayRemove = computed(() => (this.isLevel() ? this.mayRemoveLevel() : this.hasLink()));
  readonly mayReorder = computed(() => (this.isLevel() ? this.mayReorderLevel() : this.hasLink()));
  /** "Add from bank" needs the link permission and the bank; a lesson with none also needs the right to make one. */
  readonly canAddHere = computed(() => this.hasLink() && this.hasBank() && (this.groups().length > 0 || this.canCreateRow()));
  /** "+ New question" needs the link permission and the right to write a question; a lesson with none also needs the right to make one. */
  readonly canWriteHere = computed(() => this.hasLink() && this.canWriteQuestion() && (this.groups().length > 0 || this.canCreateRow()));
  /** A request, or the read that follows it, is in flight: every control of the section waits. */
  readonly working = signal(false);
  readonly picking = signal(false);
  /** The group the picker adds to; null: the lesson has none yet. */
  private pickTarget: string | null = null;
  readonly adding = signal(false);
  readonly held = signal<ReadonlySet<string>>(new Set());
  readonly removing = signal<{ group: QuestionGroup; row: QuestionRow } | null>(null);
  readonly removeBusy = signal(false);
  private opener: HTMLElement | null = null;

  // ---- reorder state (one group at a time)
  private readonly orders = signal<Record<string, string[] | null>>({});
  readonly grabbed = signal<(Grab & { groupId: string }) | null>(null);
  readonly announcement = signal('');

  /** The permissions depend on the kind, which is an input: read them once the inputs are set. */
  ngOnInit(): void {
    const kind = this.kind();
    if (kind === 'level') {
      void this.permissions.hasPermission([MODULE_QUIZ_PERMISSION.add]).then((ok) => this.hasLink.set(ok));
      void this.permissions.hasPermission([MODULE_QUIZ_PERMISSION.toggle]).then((ok) => this.mayToggleLevel.set(ok));
      void this.permissions.hasPermission([MODULE_QUIZ_PERMISSION.remove]).then((ok) => this.mayRemoveLevel.set(ok));
      void this.permissions.hasPermission([MODULE_QUIZ_PERMISSION.reorder]).then((ok) => this.mayReorderLevel.set(ok));
    } else {
      void this.permissions.hasPermission([QUESTION_PERMISSION[kind].link]).then((ok) => this.hasLink.set(ok));
    }
    void this.permissions.hasPermission([BANK_PERMISSION]).then((ok) => this.hasBank.set(ok));
    void this.permissions.hasPermission([QUESTION_PERMISSION[kind].create]).then((ok) => this.canCreateRow.set(ok));
    void this.permissions.hasPermission([QUESTION_PERMISSION[kind].update]).then((ok) => this.canUpdateRow.set(ok));
    void this.permissions.hasPermission([EDIT_QUESTION_PERMISSION]).then((ok) => this.canEditQuestion.set(ok));
    void this.permissions.hasPermission([WRITE_PERMISSION]).then((ok) => this.canWriteQuestion.set(ok));
  }

  handleName = (row: QuestionRow): string => handleLabel(row.name);
  groupLabel = (g: QuestionGroup): string => groupSwitchLabel(this.kind(), g.name);
  removeName = (row: QuestionRow): string => removeLabel(row.name, this.kind());
  editName = (row: QuestionRow): string => editLabel(row.name);
  handles = (g: QuestionGroup): boolean => this.mayReorder() && g.rows.length >= 2;
  chipOf = (row: QuestionRow): Chip => chipOf(row, this.module()?.lessons ?? []);
  dragOff = (g: QuestionGroup): boolean => !this.handles(g) || this.locked() || this.working() || this.grabbed() !== null;
  shown = (g: QuestionGroup): QuestionRow[] => inOrder(g.rows, this.orders()[g.id] ?? null);
  private setOrder(groupId: string, ids: string[] | null): void {
    this.orders.update((o) => ({ ...o, [groupId]: ids }));
  }

  private say(text: string): void {
    this.announcement.set('');
    setTimeout(() => this.announcement.set(text), 30);
  }

  /** Focus goes to the control once it is drawn and enabled (the section and the page unlock a moment after the write answers). */
  private focus(selector: string): void {
    const tryFocus = (left: number): void => {
      const el = this.host.nativeElement.querySelector<HTMLElement>(selector);
      if (!el) return;
      if ((el as HTMLButtonElement).disabled && left > 0) {
        requestAnimationFrame(() => tryFocus(left - 1));
        return;
      }
      el.focus();
    };
    afterNextRender(() => tryFocus(120), { injector: this.injector });
  }

  /** Reads the lesson again after a write: the answer is handed up, and the section unlocks (a failed read says so once). */
  private async reread(): Promise<ApiLessonContent | null> {
    this.working.set(true);
    try {
      if (this.isLevel()) {
        const res = await firstValueFrom(this.levelLinks.content(this.ownerId()));
        const data = res?.data as ApiModuleQuizContent | undefined;
        this.orders.set({});
        if (data && data.levelid === this.ownerId()) {
          this.moduleChanged.emit(data);
          return null;
        }
        this.notification.create('error', 'Error', SECTION_REREAD_FAILED);
        return null;
      }
      const res = await firstValueFrom(this.lessons.content(this.ownerId()));
      const data = res?.data as ApiLessonContent | undefined;
      this.orders.set({});
      if (data && data.lessonid === this.ownerId()) {
        this.changed.emit(data);
        return data;
      }
      this.notification.create('error', 'Error', SECTION_REREAD_FAILED);
    } catch {
      this.orders.set({});
      this.notification.create('error', 'Error', SECTION_REREAD_FAILED);
    } finally {
      this.working.set(false);
    }
    return null;
  }

  private readonly addSelector = (groupId: string | null, button: 'question-add' | 'question-new' = 'question-add'): string => (groupId === null || this.isLevel() ? `[data-testid="${button}"]` : `[data-testid="group-${this.kind()}"][data-id="${groupId}"] [data-testid="${button}"]`);

  // ---- add
  openPicker(groupId: string | null, tab: PickerTab = 'bank'): void {
    if (this.locked() || this.working() || !(tab === 'write' ? this.canWriteHere() : this.canAddHere())) return;
    this.pickTab.set(tab);
    const group = groupId === null ? (this.isLevel() ? this.groups()[0] ?? null : null) : this.groups().find((g) => g.id === groupId) ?? null;
    this.pickTarget = group?.id ?? null;
    this.held.set(group === null ? new Set() : linkedIds(group.rows));
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.picking.set(true);
  }
  closePicker(): void {
    if (this.adding()) return;
    this.picking.set(false);
    const opener = this.opener;
    setTimeout(() => opener?.focus(), 0);
  }

  /**
   * The requests of an add plan: the practice (or quiz) first when the lesson has none, then one link per question in order. The
   * first refusal stops the rest. Says what happened and leaves every notice, the re-read and the focus to the caller.
   */
  private async applyPlan(plan: AddPlan, target: QuestionGroup | null): Promise<{ groupId: string; created: boolean; added: number; failure: PlanFailure | null }> {
    const lessonid = this.ownerId();
    const isPractice = this.kind() === 'practice';
    let groupId = target?.id ?? '';
    let created = false;
    if (plan.create) {
      const c = plan.create;
      try {
        const res = isPractice
          ? await firstValueFrom(this.practices.addpractice(lessonid, { lessonpracticeorder: c.order, lessonpracticename: c.name, lessonpracticedescription: c.description, points: c.points }))
          : await firstValueFrom(this.quizzes.addquiz(lessonid, { lessonquizorder: c.order, lessonquizname: c.name, lessonquizdescription: c.description, points: c.points }));
        groupId = String((res?.data as Record<string, unknown> | undefined)?.[isPractice ? 'lessonpracticeid' : 'lessonquizid'] ?? '');
        created = groupId !== '';
      } catch (e) {
        const err = e as { status?: number; error?: unknown };
        return { groupId: '', created: false, added: 0, failure: { stage: 'group', label: c.name, status: err.status, body: err.error } };
      }
      if (!created) return { groupId: '', created: false, added: 0, failure: { stage: 'noid', label: c.name, status: 500, body: null } };
    }
    let added = 0;
    for (const link of plan.links) {
      try {
        await firstValueFrom(this.isLevel() ? this.levelLinks.addquizquestion(groupId, link.questionid, link.order) : isPractice ? this.practiceLinks.addpracticequestion(groupId, link.questionid, link.order) : this.quizLinks.addquizquestion(groupId, link.questionid, link.order));
        added += 1;
      } catch (e) {
        const err = e as { status?: number; error?: unknown };
        return { groupId, created, added, failure: { stage: 'link', label: link.identifier, status: err.status, body: err.error } };
      }
    }
    return { groupId, created, added, failure: null };
  }

  /**
   * The practice (or quiz) first when the lesson has none, then one request per question in the order they were chosen. The
   * first refusal stops the rest and is said once, with the question's identifier; what was added stays, and the lesson is read again.
   */
  async runAdd(picked: BankQuestion[]): Promise<void> {
    if (this.adding()) return;
    const target = this.pickTarget === null ? null : this.groups().find((g) => g.id === this.pickTarget) ?? null;
    const plan = addPlan(this.kind(), target, this.groups(), this.ownerName(), picked);
    if (plan.links.length === 0) return;
    this.adding.set(true);
    const r = await this.applyPlan(plan, target);
    if (r.failure?.stage === 'group') {
      this.notification.create('error', 'Error', refusalLine(r.failure.label, r.failure.status, r.failure.body));
      this.adding.set(false);
      return;
    }
    if (r.failure?.stage === 'noid') {
      this.adding.set(false);
      this.notification.create('error', 'Error', refusalLine(r.failure.label, 500, null));
      await this.reread();
      return;
    }
    if (r.failure) this.notification.create('error', 'Error', refusalLine(r.failure.label, r.failure.status, r.failure.body));
    this.adding.set(false);
    if (r.added === 0 && !r.created) return;
    this.picking.set(false);
    if (r.added > 0) this.notification.create('success', 'Success', addedText(r.added));
    await this.reread();
    this.focus(this.addSelector(r.groupId === '' ? null : r.groupId));
  }

  /**
   * "Write a new one": the question is made in the bank, then added to this practice or quiz (made first when the lesson has none)
   * at the end. A taken identifier is said against the field and the form stays as typed. A question that was made but could not be
   * added is said once and the picker goes to the bank, searching for it, so it can be added from there.
   */
  async runWrite(question: Question): Promise<void> {
    if (this.adding()) return;
    const target = this.pickTarget === null ? null : this.groups().find((g) => g.id === this.pickTarget) ?? null;
    const identifier = question.questionidentifier ?? '';
    this.adding.set(true);
    let questionid: string | null = null;
    try {
      const res = await firstValueFrom(this.questionService.createQuiet(question));
      const id = ((res as { data?: Record<string, unknown> } | null)?.data)?.['questionid'];
      questionid = typeof id === 'string' && id !== '' ? id : null;
    } catch (e) {
      const err = e as { status?: number; error?: unknown };
      const out = writeOutcome({ identifier, create: { status: err.status, body: err.error }, questionid: null, link: null });
      if (out.kind === 'identifier-taken') this.picker()?.showIdentifierError(out.message);
      else if (out.kind === 'create-refused') this.notification.create('error', 'Error', out.notice);
      this.adding.set(false);
      return;
    }
    let failure: PlanFailure | null = null;
    let groupId = target?.id ?? '';
    let groupMade = false;
    if (questionid !== null) {
      const plan = writePlan(this.kind(), target, this.groups(), this.ownerName(), { questionid, identifier });
      const r = await this.applyPlan(plan, target);
      failure = r.failure;
      groupId = r.groupId;
      groupMade = r.created || r.failure?.stage === 'noid';
    }
    const out = writeOutcome({ identifier, questionid, link: failure ? { status: failure.status, body: failure.body } : null });
    this.adding.set(false);
    if (out.kind === 'created-not-added') {
      this.notification.create('error', 'Error', out.notice);
      // a practice or quiz made on the way is there now: the bank tab adds to it, not to a second one
      if (groupMade && groupId !== '') {
        this.pickTarget = groupId;
        this.held.set(new Set());
      }
      this.picker()?.switchToBank(out.search);
      if (groupMade) {
        const fresh = await this.reread();
        // central made the group but did not say its id: it is the lesson's only one now
        const made = fresh ? groupsOf(fresh, this.kind()) : [];
        if (groupId === '' && made.length > 0) {
          this.pickTarget = made[0].id;
          this.held.set(new Set());
        }
      }
      return;
    }
    this.picking.set(false);
    this.notification.create('success', 'Success', out.kind === 'done' ? out.notice : '');
    await this.reread();
    this.focus(this.addSelector(groupId === '' ? null : groupId, 'question-new'));
  }

  // ---- switches
  async toggleGroup(g: QuestionGroup): Promise<void> {
    if (this.working() || this.locked() || !this.canUpdateRow()) return;
    const direction = g.off ? 'on' : 'off';
    this.working.set(true);
    const isPractice = this.kind() === 'practice';
    const call = isPractice ? (g.off ? this.practices.activatepractice(g.id) : this.practices.deactivatepractice(g.id)) : g.off ? this.quizzes.activatequiz(g.id) : this.quizzes.deactivatequiz(g.id);
    const where = `[data-testid="group-${this.kind()}"][data-id="${g.id}"] [data-testid="group-switch"]`;
    try {
      await firstValueFrom(call);
    } catch {
      // central's refusal (a pass mark out of reach) is the interceptor's one notice; the switch never moved. The lesson is read again.
      await this.reread();
      this.focus(where);
      return;
    }
    this.notification.create('success', 'Success', switchedText(g.name, direction));
    await this.reread();
    this.focus(where);
  }

  async toggleRow(g: QuestionGroup, row: QuestionRow): Promise<void> {
    if (this.working() || this.locked() || !this.mayToggle()) return;
    // a question that is gone, off in the bank or not ours is never switched on (and one that is not ours not at all)
    if (!row.switchEnabled) return;
    const direction = row.off ? 'on' : 'off';
    this.working.set(true);
    const isPractice = this.kind() === 'practice';
    const call = this.isLevel()
      ? row.off ? this.levelLinks.activatequizquestion(row.id) : this.levelLinks.deactivatequizquestion(row.id)
      : isPractice
      ? row.off ? this.practiceLinks.activatepracticequestion(row.id) : this.practiceLinks.deactivatepracticequestion(row.id)
      : row.off ? this.quizLinks.activatequizquestion(row.id) : this.quizLinks.deactivatequizquestion(row.id);
    const where = `[data-testid="question-row"][data-id="${row.id}"] [data-testid="question-switch"]`;
    try {
      await firstValueFrom(call);
    } catch {
      await this.reread();
      this.focus(where);
      return;
    }
    this.notification.create('success', 'Success', switchedText(row.name, direction));
    await this.reread();
    this.focus(where);
  }

  // ---- the lesson a module quiz question is tied to
  /** A pick in a row's "From lesson" select: the tie is saved, or cleared with "Not set". A refusal is the interceptor's one notice and the select goes back. */
  async onLesson(row: QuestionRow, event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement;
    const before = row.lesson?.id ?? '';
    if (this.working() || this.locked() || !this.mayReorder()) {
      select.value = before;
      return;
    }
    const picked = select.value;
    if (picked === before) return;
    this.working.set(true);
    const where = `[data-testid="question-row"][data-id="${row.id}"] [data-testid="lesson-select"]`;
    try {
      await firstValueFrom(this.levelLinks.setLesson(row.id, lessonValueOf(picked)));
    } catch {
      select.value = before;
      await this.reread();
      select.value = before;
      this.focus(where);
      return;
    }
    this.notification.create('success', 'Success', picked === '' ? 'The lesson tie was cleared.' : 'The lesson tie was saved.');
    await this.reread();
    this.focus(where);
  }

  // ---- remove
  askRemove(group: QuestionGroup, row: QuestionRow): void {
    if (this.working() || this.locked() || !this.mayRemove()) return;
    this.removing.set({ group, row });
  }
  cancelRemove(): void {
    if (this.removeBusy()) return;
    const pending = this.removing();
    this.removing.set(null);
    if (pending) this.focus(`[data-testid="question-row"][data-id="${pending.row.id}"] [data-testid="question-remove"]`);
  }
  onScrim(e: MouseEvent): void {
    if (e.target === e.currentTarget) this.cancelRemove();
  }
  onRemoveKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.cancelRemove();
    }
  }
  async confirmRemove(row: QuestionRow): Promise<void> {
    if (this.removeBusy()) return;
    const pending = this.removing();
    this.removeBusy.set(true);
    const call = this.isLevel() ? this.levelLinks.deletequizquestion(row.id) : this.kind() === 'practice' ? this.practiceLinks.deletepracticequestion(row.id) : this.quizLinks.deletequizquestion(row.id);
    try {
      await firstValueFrom(call);
    } catch {
      // central's refusal is the interceptor's one notice
      this.removeBusy.set(false);
      this.cancelRemove();
      await this.reread();
      return;
    }
    this.removeBusy.set(false);
    this.removing.set(null);
    this.notification.create('success', 'Success', removedText(this.kind()));
    await this.reread();
    if (this.canAddHere()) this.focus(this.addSelector(pending?.group.id ?? null));
    else afterNextRender(() => this.heading()?.nativeElement.focus(), { injector: this.injector });
  }

  // ---- reorder: keyboard, mouse, save
  onHandleKey(event: KeyboardEvent, g: QuestionGroup, row: QuestionRow): void {
    if (!this.handles(g)) return;
    const key = event.key;
    const hold = this.grabbed();
    if (this.working() || this.locked()) {
      if (key === ' ' || key === 'Enter') event.preventDefault();
      return;
    }
    const base = this.orders()[g.id] ?? reorderIds(g.rows);
    if (hold === null) {
      if (key !== ' ' && key !== 'Enter') return;
      event.preventDefault();
      const started = grab(base, row.id);
      if (started === null) return;
      this.grabbed.set({ ...started, groupId: g.id });
      this.say(grabbedText(row.name, positionOf(started), started.current.length));
      return;
    }
    if (hold.id !== row.id) return;
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      event.preventDefault();
      const moved = moveGrab(hold, key === 'ArrowUp' ? -1 : 1);
      if (moved === hold) {
        this.say(edgeText(row.name, positionOf(hold), hold.current.length));
        return;
      }
      this.grabbed.set({ ...moved, groupId: g.id });
      this.setOrder(g.id, moved.current);
      this.say(movedText(row.name, positionOf(moved), moved.current.length));
      this.focus(`[data-testid="question-handle"][data-id="${row.id}"]`);
    } else if (key === ' ' || key === 'Enter') {
      event.preventDefault();
      const dropped = dropGrab(hold);
      this.grabbed.set(null);
      this.say(droppedText(row.name, positionOf(hold), hold.current.length));
      if (!dropped.changed) {
        this.setOrder(g.id, null);
        return;
      }
      void this.saveOrder(g, dropped.ids, row.id);
    } else if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.cancelHold(row.id);
    }
  }

  onHandleBlur(row: QuestionRow): void {
    const hold = this.grabbed();
    if (hold === null || hold.id !== row.id) return;
    // a move re-draws the row and drops focus for a moment; focus that has not come back went elsewhere
    setTimeout(() => {
      const still = this.grabbed();
      if (still === null || still.id !== row.id) return;
      const active = document.activeElement;
      if (!(active instanceof HTMLElement && active.matches('[data-testid="question-handle"]') && active.getAttribute('data-id') === row.id && this.host.nativeElement.contains(active))) this.cancelHold();
    }, 0);
  }

  /** Puts a held row back where it started and says so. */
  cancelHold(focusId?: string): void {
    const hold = this.grabbed();
    if (hold === null) return;
    const original = cancelGrab(hold);
    this.grabbed.set(null);
    this.setOrder(hold.groupId, null);
    const row = this.groups().flatMap((x) => x.rows).find((r) => r.id === hold.id);
    if (row) this.say(cancelledText(row.name, original.indexOf(hold.id) + 1, original.length));
    if (focusId) this.focus(`[data-testid="question-handle"][data-id="${focusId}"]`);
  }

  onDrop(g: QuestionGroup, event: CdkDragDrop<unknown>): void {
    if (!this.handles(g) || this.working() || this.locked()) return;
    const ids = this.orders()[g.id] ?? reorderIds(g.rows);
    const from = event.previousIndex;
    const to = Math.max(0, Math.min(ids.length - 1, event.currentIndex));
    if (from === to || from < 0 || from >= ids.length) return;
    const row = g.rows.find((r) => r.id === ids[from]);
    const next = moveId(ids, from, to);
    if (row) this.say(droppedText(row.name, to + 1, ids.length));
    void this.saveOrder(g, next, row?.id ?? '');
  }

  /** Shows the new order at once and sends the whole list of the group's links; the section waits for the request and the re-read. */
  private async saveOrder(g: QuestionGroup, ids: string[], focusId: string): Promise<void> {
    if (sameOrder(ids, reorderIds(g.rows))) {
      this.setOrder(g.id, null);
      return;
    }
    this.setOrder(g.id, ids);
    this.working.set(true);
    try {
      await firstValueFrom(this.isLevel() ? this.levelLinks.reorder(g.id, ids) : this.kind() === 'practice' ? this.practiceLinks.reorder(g.id, ids) : this.quizLinks.reorder(g.id, ids));
    } catch {
      // the old order comes back, and the lesson is read again (the list may have been stale); the interceptor said why
      this.setOrder(g.id, null);
      await this.reread();
      if (focusId) this.focus(`[data-testid="question-handle"][data-id="${focusId}"]`);
      return;
    }
    this.notification.create('success', 'Success', ORDER_SAVED);
    await this.reread();
    if (focusId) this.focus(`[data-testid="question-handle"][data-id="${focusId}"]`);
  }
}
