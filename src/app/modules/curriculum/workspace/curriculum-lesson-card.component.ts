import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, afterRenderEffect, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgxPermissionsService } from 'ngx-permissions';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSwitchModule } from 'ng-zorro-antd/switch';
import { Subscription, firstValueFrom } from 'rxjs';
import { LessonService } from 'src/app/services/lesson.service';
import { PUBLISH_REMINDER } from 'src/app/shared/curriculum/module-switch';
import { TranslationsService } from 'src/app/shared/translations/translations.service';
import { TranslationsPanelComponent } from 'src/app/shared/translations/translations-panel.component';
import { deletedText } from './curriculum-add-logic';
import { CurriculumDeleteDialogComponent } from './curriculum-delete-dialog.component';
import {
  ApiLessonContent,
  LessonErrors,
  LessonValues,
  SPLIT_NOTE,
  SplitPart,
  changedLessonFields,
  lessonConfirmText,
  lessonIsEmpty,
  lessonDeleteConsequence,
  lessonSuccessText,
  lessonValuesOf,
  parseTotal,
  passMarkHint,
  splitOf,
  splitShares,
  splitText,
  validateLesson,
} from './curriculum-lesson-logic';
import { visibilityLabel, parsePoints } from './curriculum-node-logic';
import { conflictNotice } from './curriculum-settings-logic';
import { noteAfterSave } from './curriculum-translation-note';
import { EMPTY_LESSON_ON, lessonPointsChanged, lessonPointsWarning, textFieldsIn, withNote } from './curriculum-release-logic';
import { TierLabels, TreeNode } from './curriculum-tree-logic';

const EMPTY: LessonValues = { name: '', description: '', total: '', pass: '' };

/**
 * The card of a selected lesson: title, description, the points card (total and pass mark editable, the split read-only), the
 * translations panel, the Visibility switch with its confirmation, and Delete. One Save sends a PATCH with only what changed and
 * stays locked until the page has read the tree and this card has read the lesson again. Central's refusals (a taken title is
 * worded here; a pass mark out of reach, a switch refused, a delete refused) are the interceptor's one notice.
 */
@Component({
  selector: 'app-curriculum-lesson-card',
  standalone: true,
  imports: [FormsModule, NzSwitchModule, CurriculumDeleteDialogComponent, TranslationsPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './curriculum-lesson-card.component.html',
  styleUrl: './curriculum-lesson-card.component.less',
})
export class CurriculumLessonCardComponent {
  private readonly injector = inject(Injector);
  private readonly lessons = inject(LessonService);
  private readonly translationsService = inject(TranslationsService);
  private readonly notification = inject(NzNotificationService);
  private readonly permissions = inject(NgxPermissionsService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly saveButton = viewChild<ElementRef<HTMLButtonElement>>('saveButton');
  private readonly confirmButton = viewChild<ElementRef<HTMLButtonElement>>('confirmButton');
  private readonly saveConfirmButton = viewChild<ElementRef<HTMLButtonElement>>('saveConfirmButton');
  private readonly switchHost = viewChild<ElementRef<HTMLElement>>('switchHost');
  private readonly deleteButton = viewChild<ElementRef<HTMLButtonElement>>('deleteButton');

  readonly node = input.required<TreeNode>();
  readonly labels = input.required<TierLabels>();
  /** The page is reading the tree again after a change: the card stays read-only until it has. */
  readonly locked = input(false);
  /** A change went through: the page reads the tree again (and this card then reads the lesson again). */
  readonly changed = output<void>();
  /** The lesson was deleted: the key of its module, which the page selects. */
  readonly deleted = output<string>();
  /** The lesson as read, for the sections overview next to the card. */
  readonly loaded = output<ApiLessonContent | null>();

  readonly tierWord = computed(() => this.labels().lesson.one);
  readonly canEdit = signal(false);
  readonly canDelete = signal(false);
  readonly content = signal<ApiLessonContent | null>(null);
  readonly readState = signal<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  /** The lesson is being read (first time or again): the fields wait for the answer. */
  readonly reading = signal(false);
  readonly saving = signal(false);
  readonly switching = signal(false);
  readonly confirming = signal(false);
  /** A save that changes the total or the pass mark asks first: what the percentages are worked out of changes for learners who already finished. */
  readonly confirmingSave = signal(false);
  /** What the points question says, by what the person changed (read while the question is open, and it closes on any edit). */
  readonly saveWarning = computed(() => lessonPointsWarning(changedLessonFields(this.original(), this.values())));
  readonly emptyWarning = EMPTY_LESSON_ON;
  /** The lesson is on and holds nothing a learner would open: the next publish gives them an empty lesson. */
  readonly emptyAndOn = computed(() => {
    const c = this.content();
    return c !== null && this.visible() && lessonIsEmpty(c);
  });
  readonly deleting = signal(false);
  readonly deleteBusy = signal(false);
  readonly attempted = signal(false);
  readonly touched = signal<Record<string, boolean>>({});

  readonly values = signal<LessonValues>({ ...EMPTY });
  private readonly original = signal<LessonValues>({ ...EMPTY });
  readonly busy = computed(() => this.saving() || this.switching() || this.locked() || this.reading() || this.deleteBusy());
  readonly dirty = computed(() => Object.keys(changedLessonFields(this.original(), this.values())).length > 0);
  readonly errors = computed<LessonErrors>(() => validateLesson(this.original(), this.values(), this.tierWord()));
  readonly shown = computed<LessonErrors>(() => {
    const e = this.errors();
    const all = this.attempted();
    const t = this.touched();
    const pick = (k: keyof LessonErrors) => (all || t[k] ? e[k] : undefined);
    return { name: pick('name'), description: e.description, total: pick('total'), pass: pick('pass') };
  });

  // ---- the points card
  readonly splitNote = SPLIT_NOTE;
  readonly colours: Record<SplitPart['key'], string> = { learning: '#0E8A94', practice: '#6D5BD0', quiz: '#E0560A' };
  readonly split = computed<SplitPart[]>(() => splitOf(this.content() ?? { lessonid: '', lessonname: '' }));
  readonly shares = computed(() => splitShares(this.split(), parseTotal(this.original().total)));
  /** Where the pass mark sits on the bar, measured against the total as typed (the stored one while that is not a number); a mark of 0 sits at 80%, as it counts. */
  readonly passShare = computed(() => {
    const total = parseTotal(this.values().total) ?? parseTotal(this.original().total);
    const pass = parsePoints(this.values().pass);
    if (total === null || pass === null) return null;
    return pass === 0 ? 80 : Math.min(100, (pass / total) * 100);
  });
  /** What the bar's label says: the typed mark, or 80% of the total for 0. */
  readonly passLabel = computed(() => (parsePoints(this.values().pass) === 0 ? 'Pass 80%' : `Pass ${this.values().pass}`));
  readonly passHint = computed(() => passMarkHint(this.values().pass));
  splitValue = splitText;

  // ---- the switch
  readonly visible = computed(() => !this.node().off);
  readonly direction = computed(() => (this.visible() ? 'off' : 'on'));
  readonly confirmQuestion = computed(() => lessonConfirmText(this.node().name, this.direction(), this.tierWord()));
  readonly confirmOk = computed(() => (this.direction() === 'off' ? 'Switch off' : 'Switch on'));
  readonly switchName = computed(() => visibilityLabel(this.node().name, this.node().off));

  readonly deleteName = computed(() => `Delete ${this.tierWord().toLowerCase()}`);
  readonly deleteConsequence = lessonDeleteConsequence();

  private read: Subscription | null = null;
  private shownId = '';
  private focusSwitchWhenFree = false;
  private awaitingRead = false;

  constructor() {
    afterRenderEffect(() => {
      const name = this.switchName();
      const reasons = this.canEdit() && this.dirty() ? ['lesson-vis-dirty'] : [];
      const button = this.switchHost()?.nativeElement.querySelector('button');
      button?.setAttribute('aria-label', name);
      button?.setAttribute('role', 'switch');
      button?.setAttribute('aria-checked', String(this.visible()));
      if (reasons.length > 0) button?.setAttribute('aria-describedby', reasons.join(' '));
      else button?.removeAttribute('aria-describedby');
    });
    effect(() => {
      const n = this.node();
      untracked(() => {
        const same = this.shownId === n.id;
        this.shownId = n.id;
        this.canEdit.set(false);
        void this.permissions.hasPermission(['update_lesson']).then((ok) => this.canEdit.set(ok));
        this.canDelete.set(false);
        void this.permissions.hasPermission(['delete_lesson']).then((ok) => this.canDelete.set(ok));
        if (!same) {
          this.content.set(null);
          this.readState.set('loading');
          this.deleting.set(false);
          this.confirming.set(false);
          this.confirmingSave.set(false);
          this.original.set({ ...EMPTY });
          this.reset();
        }
        this.readContent(n.id);
      });
    });
    effect(() => {
      const locked = this.locked();
      const busy = this.busy();
      untracked(() => {
        if (locked) this.awaitingRead = false;
        if (!busy && this.focusSwitchWhenFree && !this.awaitingRead) {
          this.focusSwitchWhenFree = false;
          afterNextRender(() => this.focusSwitchWhenEnabled(30), { injector: this.injector });
        }
      });
    });
  }

  private readContent(id: string): void {
    this.read?.unsubscribe();
    this.reading.set(true);
    this.read = this.lessons.content(id).subscribe({
      next: (res) => {
        const data = res?.data as ApiLessonContent | undefined;
        if (!data || data.lessonid !== id) {
          this.failRead(404);
          return;
        }
        this.content.set(data);
        this.loaded.emit(data);
        const stored = lessonValuesOf(data);
        if (this.readState() === 'ready' && this.dirty()) {
          // What is being typed is kept; every other field takes what is stored now, so Save sends only the typed fields.
          const before = this.original();
          const typed = this.values();
          const pick = (k: keyof LessonValues): string => (typed[k].trim() !== before[k].trim() ? typed[k] : stored[k]);
          this.original.set(stored);
          this.values.set({ name: pick('name'), description: pick('description'), total: pick('total'), pass: pick('pass') });
        } else {
          this.original.set(stored);
          this.reset();
        }
        this.readState.set('ready');
        this.reading.set(false);
      },
      error: (e: HttpErrorResponse) => this.failRead(e.status),
    });
  }

  private failRead(status: number): void {
    this.reading.set(false);
    if (this.content() === null) {
      this.readState.set(status === 400 || status === 404 ? 'missing' : 'failed');
      this.loaded.emit(null);
      return;
    }
    this.notification.create('error', 'Error', `The ${this.tierWord().toLowerCase()} could not be read again. Reload the page.`);
  }

  retry(): void {
    this.readState.set('loading');
    this.readContent(this.node().id);
  }

  focusHeading(): void {
    this.heading()?.nativeElement.focus();
  }

  reset(): void {
    this.confirmingSave.set(false);
    this.values.set({ ...this.original() });
    this.attempted.set(false);
    this.touched.set({});
  }
  set(field: keyof LessonValues, value: string): void {
    this.confirmingSave.set(false);
    this.values.update((v) => ({ ...v, [field]: value }));
  }
  touch(field: string): void {
    this.touched.update((t) => ({ ...t, [field]: true }));
  }

  save(): void {
    if (this.busy()) return;
    this.attempted.set(true);
    if (Object.keys(this.errors()).length > 0) return;
    const body = changedLessonFields(this.original(), this.values());
    if (Object.keys(body).length === 0) return;
    if (lessonPointsChanged(body) && !this.confirmingSave()) {
      this.confirmingSave.set(true);
      afterNextRender(() => this.saveConfirmButton()?.nativeElement.focus(), { injector: this.injector });
      return;
    }
    this.confirmingSave.set(false);
    this.saving.set(true);
    this.heading()?.nativeElement.focus({ preventScroll: true });
    this.lessons.patch(this.node().id, body).subscribe({
      next: () => {
        const v = this.values();
        this.original.set({ ...v, name: v.name.trim(), description: v.description.trim() });
        this.saving.set(false);
        this.attempted.set(false);
        noteAfterSave(this.translationsService, 'lessons', this.node().id, textFieldsIn('lessons', body)).subscribe((note) => this.notification.create('success', 'Success', withNote('Changes saved', note)));
        this.changed.emit();
      },
      error: (e: HttpErrorResponse) => {
        this.saving.set(false);
        queueMicrotask(() => this.saveButton()?.nativeElement.focus({ preventScroll: true }));
        const said = conflictNotice(e.status, e.error, `That ${this.tierWord().toLowerCase()} already exists.`);
        if (said) this.notification.create('error', 'Error', said);
      },
    });
  }

  /** The person read the warning and still wants the save. */
  confirmSave(): void {
    this.save();
  }
  cancelSave(): void {
    this.confirmingSave.set(false);
    queueMicrotask(() => this.saveButton()?.nativeElement.focus({ preventScroll: true }));
  }
  onSaveConfirmKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.cancelSave();
    }
  }

  // ---- delete
  askDelete(): void {
    if (!this.canDelete() || this.busy() || this.dirty()) return;
    this.deleting.set(true);
  }
  closeDelete(): void {
    if (this.deleteBusy()) return;
    this.deleting.set(false);
    setTimeout(() => this.deleteButton()?.nativeElement.focus(), 0);
  }
  confirmDelete(): void {
    if (this.deleteBusy()) return;
    const n = this.node();
    const parent = n.parentKey ?? '';
    this.deleteBusy.set(true);
    this.lessons.delete(n.id).subscribe({
      next: () => {
        this.deleteBusy.set(false);
        this.deleting.set(false);
        this.notification.create('success', 'Success', deletedText(n.name));
        this.deleted.emit(parent);
      },
      // a refusal from central is the interceptor's one notice; nothing changed
      error: () => {
        this.deleteBusy.set(false);
        this.closeDelete();
      },
    });
  }

  // ---- visibility
  askSwitch(): void {
    if (!this.canEdit() || this.busy() || this.dirty()) return;
    this.confirming.set(true);
    afterNextRender(() => this.confirmButton()?.nativeElement.focus(), { injector: this.injector });
  }
  cancelSwitch(): void {
    this.confirming.set(false);
    setTimeout(() => this.switchHost()?.nativeElement.querySelector<HTMLElement>('button')?.focus(), 0);
  }
  onConfirmKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.cancelSwitch();
    }
  }
  async confirmSwitch(): Promise<void> {
    if (this.switching()) return;
    const n = this.node();
    const direction = this.direction();
    this.switching.set(true);
    this.confirming.set(false);
    try {
      await firstValueFrom(direction === 'off' ? this.lessons.deactivate(n.id) : this.lessons.activate(n.id));
    } catch {
      // central's refusal is the interceptor's one notice
      this.focusSwitchWhenFree = true;
      this.switching.set(false);
      return;
    }
    this.notification.create('success', 'Success', lessonSuccessText(n.name, direction, PUBLISH_REMINDER));
    this.focusSwitchWhenFree = true;
    this.awaitingRead = true;
    this.switching.set(false);
    this.changed.emit();
  }

  private focusSwitchWhenEnabled(triesLeft: number): void {
    const button = this.switchHost()?.nativeElement.querySelector<HTMLButtonElement>('button');
    if (!button) return;
    if (button.disabled && triesLeft > 0) {
      requestAnimationFrame(() => this.focusSwitchWhenEnabled(triesLeft - 1));
      return;
    }
    button.focus();
  }
}
