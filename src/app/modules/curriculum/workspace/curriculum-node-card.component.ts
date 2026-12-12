import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, afterNextRender, afterRenderEffect, ElementRef, computed, effect, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgxPermissionsService } from 'ngx-permissions';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSwitchModule } from 'ng-zorro-antd/switch';
import { firstValueFrom } from 'rxjs';
import { CurriculumDeleteDialogComponent } from './curriculum-delete-dialog.component';
import { CurriculumModuleImageComponent } from './curriculum-module-image.component';
import { GradeService } from 'src/app/services/grade.service';
import { TranslationsService } from 'src/app/shared/translations/translations.service';
import { TranslationsPanelComponent } from 'src/app/shared/translations/translations-panel.component';
import { LevelService } from 'src/app/services/level.service';
import {
  ModuleRow,
  PUBLISH_REMINDER,
  confirmText,
  directionOf,
  failureText,
  formatPoints,
  successText,
  wouldBeWorthZero,
  zeroPointsReason,
} from 'src/app/shared/curriculum/module-switch';
import { deletedText } from './curriculum-add-logic';
import { conflictNotice } from './curriculum-settings-logic';
import {
  NodeErrors,
  NodeTier,
  NodeValues,
  changedNodeFields,
  gradeConfirmText,
  gradeSuccessText,
  effectivePoints,
  pointsOf,
  validateNode,
  valuesOf,
  visibilityLabel,
} from './curriculum-node-logic';
import { noteAfterSave } from './curriculum-translation-note';
import { modulePointsChanged, modulePointsWarning, textFieldsIn, withNote } from './curriculum-release-logic';
import { TierLabels, TreeNode } from './curriculum-tree-logic';

/**
 * The card of a selected grade or module (the w4 curriculum card's look): name, description, points and pass mark, and the
 * Visibility switch with its confirmation. One Save sends a PATCH with only what changed and stays locked until the page has
 * read the tree again. A refusal is the interceptor's one notice (a 409 is worded here); a module's switch-off that would leave
 * its grade worth 0 points is refused here before anything is sent.
 */
@Component({
  selector: 'app-curriculum-node-card',
  standalone: true,
  imports: [FormsModule, NzSwitchModule, CurriculumDeleteDialogComponent, CurriculumModuleImageComponent, TranslationsPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './curriculum-node-card.component.html',
  styleUrl: './curriculum-node-card.component.less',
})
export class CurriculumNodeCardComponent {
  private readonly injector = inject(Injector);
  private readonly grades = inject(GradeService);
  private readonly levels = inject(LevelService);
  private readonly translationsService = inject(TranslationsService);
  private readonly notification = inject(NzNotificationService);
  private readonly permissions = inject(NgxPermissionsService);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly saveButton = viewChild<ElementRef<HTMLButtonElement>>('saveButton');
  private readonly confirmButton = viewChild<ElementRef<HTMLButtonElement>>('confirmButton');
  private readonly saveConfirmButton = viewChild<ElementRef<HTMLButtonElement>>('saveConfirmButton');
  private readonly switchHost = viewChild<ElementRef<HTMLElement>>('switchHost');
  private readonly deleteButton = viewChild<ElementRef<HTMLButtonElement>>('deleteButton');

  readonly node = input.required<TreeNode>();
  readonly labels = input.required<TierLabels>();
  /** The page is reading the tree again after a change: the card stays read-only until it has. */
  readonly locked = input(false);
  /** A change went through: the page reads the tree again. */
  readonly changed = output<void>();
  /** The node was deleted: the key of its parent, which the page selects. */
  readonly deleted = output<string>();
  /** A link in the blocked-delete dialog was pressed: the page selects that node or opens its screen. */
  readonly openChild = output<TreeNode>();

  readonly tier = computed<NodeTier>(() => (this.node().tier === 'level' ? 'level' : 'grade'));
  readonly tierWord = computed(() => this.labels()[this.tier()].one);
  /** The stored text of the node, under the column names the Translations panel reads (it translates what is saved, not what is typed). */
  readonly translationRow = computed(() => {
    const n = this.node();
    const p = n.tier === 'level' ? 'level' : 'grade';
    return { [`${p}id`]: n.id, [`${p}name`]: n.name, [`${p}description`]: n.description ?? '' };
  });
  readonly canEdit = signal(false);
  readonly canDelete = signal(false);
  /** Which delete dialog is open: it reads the node's children when it opens, so a module with lessons never sends a call. */
  readonly deleting = signal(false);
  readonly deleteBusy = signal(false);
  readonly saving = signal(false);
  readonly switching = signal(false);
  readonly confirming = signal(false);
  /** A save that changes the points asks first: what the points are worked out of changes for learners who already finished. */
  readonly confirmingSave = signal(false);
  readonly saveWarning = computed(() => modulePointsWarning(this.tierWord()));
  readonly attempted = signal(false);

  readonly values = signal<NodeValues>({ name: '', description: '', quiz: '', pass: '' });
  private readonly original = signal<NodeValues>({ name: '', description: '', quiz: '', pass: '' });
  readonly busy = computed(() => this.saving() || this.switching() || this.locked());
  readonly dirty = computed(() => Object.keys(changedNodeFields(this.tier(), this.original(), this.values())).length > 0);
  readonly errors = computed<NodeErrors>(() => validateNode(this.tier(), this.original(), this.values(), pointsOf(this.node()), this.tierWord()));
  readonly touched = signal<Record<string, boolean>>({});
  readonly shown = computed<NodeErrors>(() => {
    const e = this.errors();
    const all = this.attempted();
    const t = this.touched();
    const pick = (k: keyof NodeErrors) => (all || t[k] ? e[k] : undefined);
    return { name: pick('name'), description: e.description, quiz: pick('quiz'), pass: pick('pass') };
  });
  /** What the node is worth: a module's moves with the quiz points being typed while its quiz has an active question. */
  readonly pointsText = computed(() => {
    const p = effectivePoints(this.tier(), pointsOf(this.node()), this.values());
    return p === null ? null : `Worth ${formatPoints(p)} points`;
  });

  // ---- the switch
  readonly visible = computed(() => !this.node().off);
  readonly direction = computed(() => (this.visible() ? 'off' : 'on'));
  private readonly moduleRow = computed<ModuleRow>(() => {
    const n = this.node();
    return { levelid: n.id, levelname: n.name, levelstatus: !n.off, gradeid: n.gradeId ?? '', gradename: n.gradeName ?? '', points: n.points, gradepoints: n.gradePoints };
  });
  /** A module that is on and the only one with points: switching it off would leave its grade worth 0. */
  readonly blocked = computed(() => this.node().tier === 'level' && wouldBeWorthZero(this.moduleRow()));
  readonly blockedText = computed(() => zeroPointsReason(this.node().gradeName ?? this.labels().grade.one));
  readonly confirmQuestion = computed(() =>
    this.node().tier === 'level' ? confirmText(this.moduleRow(), directionOf(this.moduleRow())) : gradeConfirmText(this.node().name, this.direction(), this.tierWord()),
  );
  readonly switchName = computed(() => visibilityLabel(this.node().name, this.node().off));
  /** Unsaved edits: the switch waits for them to be saved or discarded (a re-read would otherwise be unclear about them). */
  readonly switchBlockedByEdits = computed(() => this.dirty());
  readonly confirmOk = computed(() => (this.direction() === 'off' ? 'Switch off' : 'Switch on'));

  constructor() {
    // The library's inner button carries no name of its own: give it the one that says which node it switches.
    afterRenderEffect(() => {
      const name = this.switchName();
      const reasons = [this.blocked() && this.canEdit() ? 'node-vis-reason' : '', this.canEdit() && this.dirty() ? 'node-vis-dirty' : ''].filter(Boolean);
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
        const sameNode = this.shownKey === n.key;
        this.shownKey = n.key;
        this.canEdit.set(false);
        void this.permissions.hasPermission([n.tier === 'level' ? 'update_level' : 'update_grade']).then((ok) => this.canEdit.set(ok));
        this.canDelete.set(false);
        void this.permissions.hasPermission([n.tier === 'level' ? 'delete_level' : 'delete_grade']).then((ok) => this.canDelete.set(ok));
        this.deleting.set(false);
        // A re-read of the same node (after a publish, say) must not wipe what is being typed: the fields keep the person's
        // values and are compared with what is now stored. A different node, or a form with nothing typed, starts from the store.
        const stored = valuesOf(n);
        if (sameNode && this.dirty()) {
          // Only what the person typed is kept; every other field takes what is stored now (the server may have changed it), so
          // Save sends only the typed fields and never puts an older value back.
          const before = this.original();
          const typed = this.values();
          const pick = (k: keyof NodeValues): string => (typed[k].trim() !== before[k].trim() ? typed[k] : stored[k]);
          this.original.set(stored);
          this.values.set({ name: pick('name'), description: pick('description'), quiz: pick('quiz'), pass: pick('pass') });
        } else {
          this.original.set(stored);
          this.reset();
        }
        this.confirming.set(false);
        this.confirmingSave.set(false);
      });
    });
    // Focus goes back to the switch once it can take it again (after the re-read that follows a switch).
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

  private shownKey = '';
  private focusSwitchWhenFree = false;
  /** A switch went through and the page has not yet started its re-read: wait for it to start and end before focusing. */
  private awaitingRead = false;

  /** Moves focus to the card's heading (after "Open" on a child row selected this node). */
  focusHeading(): void {
    this.heading().nativeElement.focus();
  }

  reset(): void {
    this.values.set({ ...this.original() });
    this.attempted.set(false);
    this.touched.set({});
  }

  set(field: keyof NodeValues, value: string): void {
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
    const body = changedNodeFields(this.tier(), this.original(), this.values());
    if (Object.keys(body).length === 0) return;
    if (this.tier() === 'level' && modulePointsChanged(body) && !this.confirmingSave()) {
      this.confirmingSave.set(true);
      afterNextRender(() => this.saveConfirmButton()?.nativeElement.focus(), { injector: this.injector });
      return;
    }
    this.confirmingSave.set(false);
    this.saving.set(true);
    this.heading().nativeElement.focus({ preventScroll: true });
    const id = this.node().id;
    const call = this.tier() === 'level' ? this.levels.patch(id, body) : this.grades.patch(id, body);
    call.subscribe({
      next: () => {
        // What was saved is what is stored: a second press has nothing to send. The fields stay read-only (the page's `locked`)
        // until the read after it has answered.
        this.original.set({ ...this.values(), name: this.values().name.trim(), description: this.values().description.trim() });
        this.saving.set(false);
        this.attempted.set(false);
        // A changed name or description that has a translation: the notice says the translation needs updating too.
        const table = this.tier() === 'level' ? 'levels' : 'grades';
        noteAfterSave(this.translationsService, table, id, textFieldsIn(table, body)).subscribe((note) => this.notification.create('success', 'Success', withNote('Changes saved', note)));
        this.changed.emit();
      },
      // The interceptor says a 400 or 403 once; a 409 (a taken name) it has no words for.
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
  readonly deleteBlockedByEdits = computed(() => this.dirty());
  readonly deleteName = computed(() => `Delete ${this.tierWord().toLowerCase()}`);

  askDelete(): void {
    if (!this.canDelete() || this.busy() || this.deleteBlockedByEdits()) return;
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
    const call = n.tier === 'level' ? this.levels.delete(n.id) : this.grades.delete(n.id);
    call.subscribe({
      next: () => {
        this.deleteBusy.set(false);
        this.deleting.set(false);
        this.notification.create('success', 'Success', deletedText(n.name));
        this.deleted.emit(parent);
      },
      // a refusal (a 400 from central, such as the grade-points rule) is the interceptor's one notice; nothing changed
      error: () => {
        this.deleteBusy.set(false);
        this.closeDelete();
      },
    });
  }

  // ---- visibility
  askSwitch(): void {
    if (!this.canEdit() || this.busy() || this.blocked()) return;
    this.confirming.set(true);
    afterNextRender(() => this.confirmButton()?.nativeElement.focus(), { injector: this.injector });
  }

  cancelSwitch(): void {
    this.confirming.set(false);
    this.focusSwitch();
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
      if (n.tier === 'level') {
        await firstValueFrom(direction === 'off' ? this.levels.deactivate(n.id) : this.levels.activate(n.id));
      } else {
        await firstValueFrom(direction === 'off' ? this.grades.deactivate(n.id) : this.grades.activate(n.id));
      }
    } catch (error) {
      // A module's calls opt out of the interceptor, so its refusal is said here once; a grade's refusal is the interceptor's.
      if (n.tier === 'level') this.notification.create('error', 'Error', failureText(error), { nzDuration: 0 });
      this.focusSwitchWhenFree = true;
      this.switching.set(false);
      return;
    }
    this.notification.create('success', 'Success', n.tier === 'level' ? successText(this.moduleRow(), direction) : gradeSuccessText(n.name, direction, PUBLISH_REMINDER));
    this.focusSwitchWhenFree = true;
    this.awaitingRead = true;
    this.switching.set(false);
    this.changed.emit();
  }

  /** The library's button is enabled a moment after the card is: try on the next frames until it takes focus. */
  private focusSwitchWhenEnabled(triesLeft: number): void {
    const button = this.switchHost()?.nativeElement.querySelector<HTMLButtonElement>('button');
    if (!button) return;
    if (button.disabled && triesLeft > 0) {
      requestAnimationFrame(() => this.focusSwitchWhenEnabled(triesLeft - 1));
      return;
    }
    button.focus();
  }

  private focusSwitch(): void {
    setTimeout(() => this.switchHost()?.nativeElement.querySelector<HTMLElement>('button')?.focus(), 0);
  }
}
