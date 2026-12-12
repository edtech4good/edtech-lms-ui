import { A11yModule } from '@angular/cdk/a11y';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { NgxPermissionsService } from 'ngx-permissions';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { firstValueFrom } from 'rxjs';
import { LessonLearningService } from 'src/app/services/lesson.learning.service';
import { LessonPlanService } from 'src/app/services/lesson.plan.service';
import { LessonService } from 'src/app/services/lesson.service';
import { escapeHtml } from 'src/app/models/media-library';
import { ApiLessonContent, Section } from './curriculum-lesson-logic';
import {
  MEDIA_PERMISSION,
  MediaCreate,
  MediaKind,
  MediaRow,
  PickerDoc,
  REMOVE_KEEPS,
  REPLACE_LABEL,
  replaceBody,
  replaceName,
  replaceNeedsDescription,
  replacedText,
  storedItemOf,
  SECTION_REREAD_FAILED,
  addPlan,
  addedText,
  documentsIn,
  inOrder,
  mediaRowsOf,
  refusalLine,
  removeConsequence,
  removeLabel,
  removeQuestion,
  removedText,
  reorderIds,
  switchLabel,
  switchedText,
} from './curriculum-media-logic';
import { CurriculumMediaPickerComponent } from './curriculum-media-picker.component';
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

/**
 * One editable section of the lesson page, Learning or Teacher plan: its rows (drag handle, type tile, title and what it holds,
 * an on/off switch, remove), "+ Add media" with the picker, and the one-call reorder by mouse and keyboard. Every change is one
 * request, and the section stays locked until the request and the re-read of the lesson have both answered; a refusal puts the
 * old state back. Without the permissions the rows are read-only.
 */
@Component({
  selector: 'app-curriculum-media-section',
  standalone: true,
  imports: [A11yModule, DragDropModule, CurriculumMediaPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="section" [attr.aria-labelledby]="'media-h-' + kind()" [attr.data-testid]="'section-' + sectionKey()">
      <div class="sec-head">
        <span class="sec-tile" aria-hidden="true" [style.background]="colour()"></span>
        <div class="sec-text">
          <h2 [id]="'media-h-' + kind()" #heading tabindex="-1" data-testid="section-title">{{ section().title }} <span class="count" data-testid="section-count">· {{ section().count }}</span></h2>
          <span class="subline" data-testid="section-subline">{{ section().subline }}</span>
        </div>
        @if (canCreate()) {
          <button type="button" class="btn small" #addButton [disabled]="locked() || working()" (click)="openPicker()" data-testid="media-add">+ Add media</button>
        }
      </div>
      @if (rows().length === 0) {
        <p class="empty" data-testid="section-empty">Nothing here yet.</p>
      } @else {
        <ul class="rows" cdkDropList cdkDropListLockAxis="y" [cdkDropListDisabled]="dragOff()" (cdkDropListDropped)="onDrop($event)" data-testid="media-list">
          @for (row of shown(); track row.id) {
            <li class="row" cdkDrag (cdkDragStarted)="cancelHold()" [cdkDragDisabled]="dragOff()" [class.grabbed]="grabbed()?.id === row.id" [attr.data-id]="row.id" data-testid="section-row">
              @if (handles()) {
                <button
                  type="button"
                  class="handle"
                  cdkDragHandle
                  [attr.aria-label]="handleName(row)"
                  [attr.aria-pressed]="grabbed()?.id === row.id"
                  [attr.aria-describedby]="'media-hint-' + kind()"
                  [attr.aria-disabled]="working() ? 'true' : null"
                  (keydown)="onHandleKey($event, row)"
                  (blur)="onHandleBlur(row)"
                  data-testid="media-handle"
                  [attr.data-id]="row.id"
                >
                  <span aria-hidden="true">⋮⋮</span>
                </button>
              }
              <span class="tile" aria-hidden="true" data-testid="media-tile">{{ row.tile }}</span>
              <div class="row-text">
                <span class="row-name" data-testid="section-row-name">{{ row.name }}</span>
                @if (row.meta) {
                  <span class="row-meta" data-testid="section-row-meta">{{ row.meta }}</span>
                }
              </div>
              @if (canUpdate()) {
                <button type="button" role="switch" class="sw" [class.on]="!row.off" [attr.aria-checked]="!row.off" [attr.aria-label]="switchName(row)" [disabled]="locked() || working()" (click)="toggleRow(row)" data-testid="media-switch">
                  <span class="sw-thumb" aria-hidden="true"></span>
                </button>
              }
              <span class="row-state" data-testid="section-row-state">{{ row.off ? 'Off' : 'On' }}</span>
              @if (canUpdate()) {
                <button type="button" class="btn small" [attr.aria-label]="replaceAs(row)" [disabled]="locked() || working()" (click)="askReplace(row)" data-testid="media-replace">{{ replaceLabel }}</button>
              }
              @if (canDelete()) {
                <button type="button" class="x" [attr.aria-label]="removeName(row)" title="Remove from lesson" [disabled]="locked() || working()" (click)="askRemove(row)" data-testid="media-remove">
                  <span aria-hidden="true">×</span>
                </button>
              }
            </li>
          }
        </ul>
      }
      <div class="sr-only" aria-live="assertive" aria-atomic="true" data-testid="media-live">{{ announcement() }}</div>
      <span class="sr-only" [id]="'media-hint-' + kind()">Press Space to pick up, then use the arrow keys.</span>

      @if (picking()) {
        <app-curriculum-media-picker [kind]="kind()" [organisationId]="organisationId()" [existing]="held()" [busy]="adding()" (closed)="closePicker()" (confirmed)="runAdd($event)" />
      }
      @if (replacing(); as row) {
        <app-curriculum-media-picker [kind]="kind()" [single]="true" [organisationId]="organisationId()" [existing]="held()" [busy]="replaceBusy()" (closed)="closeReplace()" (confirmed)="runReplace(row, $event)" />
      }
      @if (removing(); as row) {
        <div class="scrim" (mousedown)="onScrim($event)" data-testid="remove-scrim">
          <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="media-remove-title" aria-describedby="media-remove-body" cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (keydown)="onRemoveKey($event)" data-testid="media-remove-confirm">
            <h2 id="media-remove-title" data-testid="media-remove-title">{{ removeAsk(row) }}</h2>
            <p id="media-remove-body" data-testid="media-remove-body">{{ consequence() }} {{ keeps }}</p>
            <div class="actions">
              <button type="button" class="btn" cdkFocusInitial [disabled]="removeBusy()" (click)="cancelRemove()" data-testid="media-remove-cancel">Cancel</button>
              <button type="button" class="btn danger" [disabled]="removeBusy()" (click)="confirmRemove(row)" data-testid="media-remove-ok">{{ removeBusy() ? 'Removing…' : 'Remove' }}</button>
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
      .sec-tile { width: 36px; height: 36px; flex-shrink: 0; border-radius: 11px; }
      .sec-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      h2 { margin: 0; font: 700 17px/1.6 var(--font-body); }
      h2:focus { outline: none; }
      .count { font: 500 13px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .subline { font: 400 13px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .rows { list-style: none; margin: 0; padding: 0 0 0 48px; display: flex; flex-direction: column; gap: 4px; }
      .row { display: flex; align-items: center; gap: 12px; padding: 6px 8px; border-radius: 14px; background: #fff; box-shadow: inset 0 0 0 1.5px #eef1f8; }
      .row.grabbed { box-shadow: inset 0 0 0 2px var(--color-action); }
      .handle { border: none; background: none; cursor: grab; min-width: 28px; min-height: 36px; font: 700 16px/1 var(--font-body); color: #64748b; border-radius: 8px; }
      .handle:focus-visible, .btn:focus-visible, .x:focus-visible, .sw:focus-visible { outline: 2px solid var(--color-action); outline-offset: 2px; }
      .tile { width: 36px; height: 36px; flex-shrink: 0; border-radius: 11px; background: #e6f4f5; color: #0e6b73; font: 700 11px/36px var(--font-body); text-align: center; }
      .row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      .row-name { font: 500 14px/1.7 var(--font-body); overflow-wrap: anywhere; }
      .row-meta { font: 400 12px/1.7 var(--font-body); color: var(--color-text-2-dark); overflow-wrap: anywhere; }
      .row-state { font: 600 12px/1.5 var(--font-body); color: var(--color-text-2-dark); min-width: 24px; }
      .sw { position: relative; width: 40px; height: 22px; border: none; border-radius: 11px; background: #94a3b8; cursor: pointer; padding: 0; flex-shrink: 0; }
      .sw.on { background: var(--color-action); }
      .sw:disabled { opacity: 0.6; cursor: not-allowed; }
      .sw-thumb { position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: left 0.15s; }
      .sw.on .sw-thumb { left: 20px; }
      .x { width: 36px; height: 36px; border: none; background: none; border-radius: 10px; font: 400 22px/1 var(--font-body); color: #64748b; cursor: pointer; }
      .x:disabled { opacity: 0.5; cursor: not-allowed; }
      .empty { margin: 0 0 0 48px; font: 400 14px/1.7 var(--font-body); color: var(--color-text-2-dark); }
      .btn { display: inline-flex; align-items: center; min-height: 36px; padding: 0 14px; border: none; border-radius: 12px; background: #fff; color: var(--color-ink); font: 600 13px/1 var(--font-body); cursor: pointer; box-shadow: 0 3px 0 #cbd5e1, inset 0 0 0 1.5px var(--color-field-edge); }
      .btn:disabled { opacity: 0.6; cursor: not-allowed; }
      .btn.danger { background: #b42318; color: #fff; box-shadow: 0 3px 0 #7a1810; }
      .scrim { position: fixed; inset: 0; z-index: 1000; background: rgba(30, 41, 59, 0.45); display: flex; align-items: center; justify-content: center; padding: 16px; overflow: auto; }
      .dialog { width: 480px; max-width: 100%; box-sizing: border-box; background: #fff; border-radius: 24px; box-shadow: 0 24px 60px rgba(9, 16, 29, 0.24); padding: 24px 28px; display: flex; flex-direction: column; gap: 12px; }
      .dialog h2 { font: 700 20px/1.7 var(--font-body); overflow-wrap: anywhere; }
      .dialog p { margin: 0; font: 400 15px/1.75 var(--font-body); color: var(--color-text-2-dark); overflow-wrap: anywhere; }
      .actions { display: flex; justify-content: flex-end; gap: 10px; }
      .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
    `,
  ],
})
export class CurriculumMediaSectionComponent {
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly permissions = inject(NgxPermissionsService);
  private readonly notification = inject(NzNotificationService);
  private readonly lessons = inject(LessonService);
  private readonly learnings = inject(LessonLearningService);
  private readonly plans = inject(LessonPlanService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');

  readonly kind = input.required<MediaKind>();
  readonly section = input.required<Section>();
  readonly content = input.required<ApiLessonContent>();
  /** The page is reading the tree again: nothing here changes meanwhile. */
  readonly locked = input(false);
  /** The organisation that owns the curriculum: the picker lists its media only (a platform user would see every organisation's). */
  readonly organisationId = input<string | null>(null);
  /** A change went through and the lesson was read again: the new content. */
  readonly changed = output<ApiLessonContent>();

  readonly sectionKey = computed(() => (this.kind() === 'learning' ? 'learning' : 'plan'));
  readonly colour = computed(() => (this.kind() === 'learning' ? '#0E8A94' : '#C98F00'));
  readonly rows = computed<MediaRow[]>(() => mediaRowsOf(this.content(), this.kind()));
  readonly held = computed(() => documentsIn(this.rows()));
  readonly keeps = REMOVE_KEEPS;
  readonly consequence = computed(() => removeConsequence(this.kind()));

  readonly canCreate = signal(false);
  readonly canUpdate = signal(false);
  readonly canDelete = signal(false);
  /** A request, or the read that follows it, is in flight: every control of the section waits. */
  readonly working = signal(false);
  readonly picking = signal(false);
  readonly adding = signal(false);
  readonly removing = signal<MediaRow | null>(null);
  readonly removeBusy = signal(false);
  /** The row whose file is being replaced: the picker is open for it. */
  readonly replacing = signal<MediaRow | null>(null);
  readonly replaceBusy = signal(false);
  readonly replaceLabel = REPLACE_LABEL;

  // ---- reorder state
  private readonly order = signal<string[] | null>(null);
  readonly grabbed = signal<Grab | null>(null);
  readonly announcement = signal('');
  readonly handles = computed(() => this.canUpdate() && this.rows().length >= 2);
  readonly dragOff = computed(() => !this.handles() || this.locked() || this.working() || this.grabbed() !== null);
  readonly shown = computed(() => inOrder(this.rows(), this.order()));

  constructor() {
    void this.permissions.hasPermission([MEDIA_PERMISSION.create]).then((ok) => this.canCreate.set(ok));
    void this.permissions.hasPermission([MEDIA_PERMISSION.update]).then((ok) => this.canUpdate.set(ok));
    void this.permissions.hasPermission([MEDIA_PERMISSION.delete]).then((ok) => this.canDelete.set(ok));
  }

  handleName = (row: MediaRow): string => handleLabel(row.name);
  switchName = (row: MediaRow): string => switchLabel(row.name);
  removeName = (row: MediaRow): string => removeLabel(row.name);
  removeAsk = (row: MediaRow): string => removeQuestion(row.name);
  replaceAs = (row: MediaRow): string => replaceName(row.name);

  private say(text: string): void {
    this.announcement.set('');
    setTimeout(() => this.announcement.set(text), 30);
  }

  /** Focus goes to the control once it is drawn and enabled (the section and the page unlock a moment after the write answers). */
  private focus(selector: string): void {
    const tryFocus = (left: number): void => {
      const el = this.host.nativeElement.querySelector<HTMLButtonElement>(selector);
      if (!el) return;
      if (el.disabled && left > 0) {
        requestAnimationFrame(() => tryFocus(left - 1));
        return;
      }
      el.focus();
    };
    afterNextRender(() => tryFocus(120), { injector: this.injector });
  }

  /** Reads the lesson again after a write: the answer is handed up, and the section unlocks (a failed read says so once). */
  private async reread(): Promise<void> {
    this.working.set(true);
    try {
      const res = await firstValueFrom(this.lessons.content(this.content().lessonid));
      const data = res?.data as ApiLessonContent | undefined;
      if (data && data.lessonid === this.content().lessonid) {
        this.order.set(null);
        this.changed.emit(data);
      } else {
        this.order.set(null);
        this.notification.create('error', 'Error', SECTION_REREAD_FAILED);
      }
    } catch {
      this.order.set(null);
      this.notification.create('error', 'Error', SECTION_REREAD_FAILED);
    } finally {
      this.working.set(false);
    }
  }

  // ---- add
  openPicker(): void {
    if (this.locked() || this.working() || !this.canCreate()) return;
    this.picking.set(true);
  }
  closePicker(): void {
    if (this.adding()) return;
    this.picking.set(false);
    setTimeout(() => this.addButton()?.nativeElement.focus(), 0);
  }

  private create(lessonid: string, p: MediaCreate) {
    return this.kind() === 'learning'
      ? this.learnings.addlearning(lessonid, { documentid: p.documentid, lessonlearningorder: p.order, lessonlearningname: p.name, lessonlearningdescription: p.description, lessonlearningtype: 'video' })
      : this.plans.addplan(lessonid, { documentid: p.documentid, lessonplanorder: p.order, lessonplanname: p.name, lessonplandescription: p.description });
  }

  /** One request per file, in the order they were chosen; the first refusal stops the rest and is said once, and what was added stays. */
  async runAdd(docs: PickerDoc[]): Promise<void> {
    if (this.adding()) return;
    const plan = addPlan(docs, this.rows());
    if (plan.length === 0) return;
    this.adding.set(true);
    const lessonid = this.content().lessonid;
    let added = 0;
    for (const p of plan) {
      try {
        await firstValueFrom(this.create(lessonid, p));
        added += 1;
      } catch (e) {
        const err = e as { status?: number; error?: unknown };
        this.notification.create('error', 'Error', refusalLine(p.name, err.status, err.error));
        break;
      }
    }
    this.adding.set(false);
    if (added === 0) return;
    this.picking.set(false);
    this.notification.create('success', 'Success', addedText(added));
    await this.reread();
    this.focus('[data-testid="media-add"]');
  }

  // ---- replace the file of a row
  askReplace(row: MediaRow): void {
    if (this.working() || this.locked() || !this.canUpdate()) return;
    this.replacing.set(row);
  }
  closeReplace(): void {
    if (this.replaceBusy()) return;
    const row = this.replacing();
    this.replacing.set(null);
    if (row) this.focus(`[data-testid="section-row"][data-id="${row.id}"] [data-testid="media-replace"]`);
  }

  /**
   * Reads the item as stored, then sends its own lesson, name and description back with the new file: the one route that takes a
   * file also takes the name and description, so they are sent as stored, and nothing else is (the row keeps its id, order, status,
   * points and translations). An item with no description is left alone, with a notice.
   */
  async runReplace(row: MediaRow, docs: PickerDoc[]): Promise<void> {
    const doc = docs[0];
    if (this.replaceBusy() || !doc) return;
    this.replaceBusy.set(true);
    const lessonid = this.content().lessonid;
    try {
      const read = await firstValueFrom(this.kind() === 'learning' ? this.learnings.getlearning(lessonid, row.id) : this.plans.getplan(lessonid, row.id));
      const stored = storedItemOf(this.kind(), read?.data);
      if (stored === null) throw { status: 404, error: null };
      if (stored.description.trim() === '') {
        this.notification.create('error', 'Error', replaceNeedsDescription(escapeHtml(row.name)));
        this.replaceBusy.set(false);
        this.replacing.set(null);
        return;
      }
      const body = replaceBody(this.kind(), stored, doc.documentid);
      await firstValueFrom(
        this.kind() === 'learning'
          ? this.learnings.replacefile(row.id, body as never)
          : this.plans.replacefile(row.id, body as never),
      );
    } catch (e) {
      const err = e as { status?: number; error?: unknown };
      this.notification.create('error', 'Error', refusalLine(row.name, err.status, err.error));
      this.replaceBusy.set(false);
      return;
    }
    this.replaceBusy.set(false);
    this.replacing.set(null);
    this.notification.create('success', 'Success', replacedText(row.name));
    await this.reread();
    this.focus(`[data-testid="section-row"][data-id="${row.id}"] [data-testid="media-replace"]`);
  }

  // ---- switch
  async toggleRow(row: MediaRow): Promise<void> {
    if (this.working() || this.locked() || !this.canUpdate()) return;
    const direction = row.off ? 'on' : 'off';
    this.working.set(true);
    const call =
      this.kind() === 'learning' ? (row.off ? this.learnings.activatelearning(row.id) : this.learnings.deactivatelearning(row.id)) : row.off ? this.plans.activateplan(row.id) : this.plans.deactivateplan(row.id);
    try {
      await firstValueFrom(call);
    } catch {
      // central's refusal is the interceptor's one notice; the switch was never moved. The lesson is read again: the refusal may mean it changed elsewhere.
      await this.reread();
      this.focus(`[data-testid="section-row"][data-id="${row.id}"] [data-testid="media-switch"]`);
      return;
    }
    this.notification.create('success', 'Success', switchedText(row.name, direction));
    await this.reread();
    this.focus(`[data-testid="section-row"][data-id="${row.id}"] [data-testid="media-switch"]`);
  }

  // ---- remove
  askRemove(row: MediaRow): void {
    if (this.working() || this.locked() || !this.canDelete()) return;
    this.removing.set(row);
  }
  cancelRemove(): void {
    if (this.removeBusy()) return;
    const row = this.removing();
    this.removing.set(null);
    if (row) this.focus(`[data-testid="section-row"][data-id="${row.id}"] [data-testid="media-remove"]`);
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
  async confirmRemove(row: MediaRow): Promise<void> {
    if (this.removeBusy()) return;
    this.removeBusy.set(true);
    const call = this.kind() === 'learning' ? this.learnings.deletelearning(row.id) : this.plans.deleteplan(row.id);
    try {
      await firstValueFrom(call);
    } catch {
      // central's refusal (the last switched-on row while the pass mark is above 0, say) is the interceptor's one notice
      this.removeBusy.set(false);
      this.cancelRemove();
      await this.reread();
      return;
    }
    this.removeBusy.set(false);
    this.removing.set(null);
    this.notification.create('success', 'Success', removedText(row.name));
    await this.reread();
    if (this.canCreate()) this.focus('[data-testid="media-add"]');
    else afterNextRender(() => this.heading()?.nativeElement.focus(), { injector: this.injector });
  }

  // ---- reorder: keyboard, mouse, save
  onHandleKey(event: KeyboardEvent, row: MediaRow): void {
    if (!this.handles()) return;
    const key = event.key;
    const hold = this.grabbed();
    if (this.working() || this.locked()) {
      if (key === ' ' || key === 'Enter') event.preventDefault();
      return;
    }
    const base = this.order() ?? reorderIds(this.rows());
    if (hold === null) {
      if (key !== ' ' && key !== 'Enter') return;
      event.preventDefault();
      const g = grab(base, row.id);
      if (g === null) return;
      this.grabbed.set(g);
      this.say(grabbedText(row.name, positionOf(g), g.current.length));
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
      this.grabbed.set(moved);
      this.order.set(moved.current);
      this.say(movedText(row.name, positionOf(moved), moved.current.length));
      this.focus(`[data-testid="media-handle"][data-id="${row.id}"]`);
    } else if (key === ' ' || key === 'Enter') {
      event.preventDefault();
      const dropped = dropGrab(hold);
      this.grabbed.set(null);
      this.say(droppedText(row.name, positionOf(hold), hold.current.length));
      if (!dropped.changed) {
        this.order.set(null);
        return;
      }
      void this.saveOrder(dropped.ids, row.id);
    } else if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.cancelHold(row.id);
    }
  }

  onHandleBlur(row: MediaRow): void {
    const hold = this.grabbed();
    if (hold === null || hold.id !== row.id) return;
    // a move re-draws the row and drops focus for a moment; focus that has not come back went elsewhere
    setTimeout(() => {
      const still = this.grabbed();
      if (still === null || still.id !== row.id) return;
      const active = document.activeElement;
      if (!(active instanceof HTMLElement && active.matches('[data-testid="media-handle"]') && active.getAttribute('data-id') === row.id && this.host.nativeElement.contains(active))) this.cancelHold();
    }, 0);
  }

  /** Puts a held row back where it started and says so. */
  cancelHold(focusId?: string): void {
    const hold = this.grabbed();
    if (hold === null) return;
    const original = cancelGrab(hold);
    this.grabbed.set(null);
    this.order.set(null);
    const row = this.rows().find((r) => r.id === hold.id);
    if (row) this.say(cancelledText(row.name, original.indexOf(hold.id) + 1, original.length));
    if (focusId) this.focus(`[data-testid="media-handle"][data-id="${focusId}"]`);
  }

  onDrop(event: CdkDragDrop<unknown>): void {
    if (!this.handles() || this.working() || this.locked()) return;
    const ids = this.order() ?? reorderIds(this.rows());
    const from = event.previousIndex;
    const to = Math.max(0, Math.min(ids.length - 1, event.currentIndex));
    if (from === to || from < 0 || from >= ids.length) return;
    const row = this.rows().find((r) => r.id === ids[from]);
    const next = moveId(ids, from, to);
    if (row) this.say(droppedText(row.name, to + 1, ids.length));
    void this.saveOrder(next, row?.id ?? '');
  }

  /** Shows the new order at once and sends the whole list, switched-off rows included; the section waits for the request and the re-read. */
  private async saveOrder(ids: string[], focusId: string): Promise<void> {
    if (sameOrder(ids, reorderIds(this.rows()))) {
      this.order.set(null);
      return;
    }
    this.order.set(ids);
    this.working.set(true);
    const lessonid = this.content().lessonid;
    try {
      await firstValueFrom(this.kind() === 'learning' ? this.learnings.reorder(lessonid, ids) : this.plans.reorder(lessonid, ids));
    } catch {
      // the old order comes back, and the lesson is read again (the list may have been stale); the interceptor said why
      this.order.set(null);
      await this.reread();
      if (focusId) this.focus(`[data-testid="media-handle"][data-id="${focusId}"]`);
      return;
    }
    this.notification.create('success', 'Success', ORDER_SAVED);
    await this.reread();
    if (focusId) this.focus(`[data-testid="media-handle"][data-id="${focusId}"]`);
  }
}
