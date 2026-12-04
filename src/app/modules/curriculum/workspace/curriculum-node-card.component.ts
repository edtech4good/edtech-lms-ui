import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, afterNextRender, afterRenderEffect, ElementRef, computed, effect, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgxPermissionsService } from 'ngx-permissions';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSwitchModule } from 'ng-zorro-antd/switch';
import { firstValueFrom } from 'rxjs';
import { GradeService } from 'src/app/services/grade.service';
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
import { conflictNotice } from './curriculum-settings-logic';
import {
  NodeErrors,
  NodeTier,
  NodeValues,
  changedNodeFields,
  gradeConfirmText,
  gradeSuccessText,
  validateNode,
  valuesOf,
  visibilityLabel,
} from './curriculum-node-logic';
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
  imports: [FormsModule, NzSwitchModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './curriculum-node-card.component.html',
  styleUrl: './curriculum-node-card.component.less',
})
export class CurriculumNodeCardComponent {
  private readonly injector = inject(Injector);
  private readonly grades = inject(GradeService);
  private readonly levels = inject(LevelService);
  private readonly notification = inject(NzNotificationService);
  private readonly permissions = inject(NgxPermissionsService);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly saveButton = viewChild<ElementRef<HTMLButtonElement>>('saveButton');
  private readonly confirmButton = viewChild<ElementRef<HTMLButtonElement>>('confirmButton');
  private readonly switchHost = viewChild<ElementRef<HTMLElement>>('switchHost');

  readonly node = input.required<TreeNode>();
  readonly labels = input.required<TierLabels>();
  /** The page is reading the tree again after a change: the card stays read-only until it has. */
  readonly locked = input(false);
  /** A change went through: the page reads the tree again. */
  readonly changed = output<void>();

  readonly tier = computed<NodeTier>(() => (this.node().tier === 'level' ? 'level' : 'grade'));
  readonly tierWord = computed(() => this.labels()[this.tier()].one);
  readonly canEdit = signal(false);
  readonly saving = signal(false);
  readonly switching = signal(false);
  readonly confirming = signal(false);
  readonly attempted = signal(false);

  readonly values = signal<NodeValues>({ name: '', description: '', quiz: '', pass: '' });
  private readonly original = signal<NodeValues>({ name: '', description: '', quiz: '', pass: '' });
  readonly busy = computed(() => this.saving() || this.switching() || this.locked());
  readonly dirty = computed(() => Object.keys(changedNodeFields(this.tier(), this.original(), this.values())).length > 0);
  readonly errors = computed<NodeErrors>(() => validateNode(this.tier(), this.values(), this.node().points, this.tierWord()));
  readonly touched = signal<Record<string, boolean>>({});
  readonly shown = computed<NodeErrors>(() => {
    const e = this.errors();
    const all = this.attempted();
    const t = this.touched();
    const pick = (k: keyof NodeErrors) => (all || t[k] ? e[k] : undefined);
    return { name: pick('name'), description: e.description, quiz: pick('quiz'), pass: pick('pass') };
  });
  readonly pointsText = computed(() => {
    const p = this.node().points;
    return typeof p === 'number' ? `Worth ${formatPoints(p)} points` : null;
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
  readonly confirmOk = computed(() => (this.direction() === 'off' ? 'Switch off' : 'Switch on'));

  constructor() {
    // The library's inner button carries no name of its own: give it the one that says which node it switches.
    afterRenderEffect(() => {
      const name = this.switchName();
      const reason = this.blocked() && this.canEdit();
      const button = this.switchHost()?.nativeElement.querySelector('button');
      button?.setAttribute('aria-label', name);
      if (reason) button?.setAttribute('aria-describedby', 'node-vis-reason');
      else button?.removeAttribute('aria-describedby');
    });
    effect(() => {
      const n = this.node();
      untracked(() => {
        this.canEdit.set(false);
        void this.permissions.hasPermission([n.tier === 'level' ? 'update_level' : 'update_grade']).then((ok) => this.canEdit.set(ok));
        this.original.set(valuesOf(n));
        this.reset();
        this.confirming.set(false);
      });
    });
  }

  reset(): void {
    this.values.set({ ...this.original() });
    this.attempted.set(false);
    this.touched.set({});
  }

  set(field: keyof NodeValues, value: string): void {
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
        this.notification.create('success', 'Success', 'Changes saved');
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
      this.switching.set(false);
      this.focusSwitch();
      return;
    }
    this.notification.create('success', 'Success', n.tier === 'level' ? successText(this.moduleRow(), direction) : gradeSuccessText(n.name, direction, PUBLISH_REMINDER));
    this.switching.set(false);
    this.changed.emit();
    this.focusSwitch();
  }

  private focusSwitch(): void {
    setTimeout(() => this.switchHost()?.nativeElement.querySelector<HTMLElement>('button')?.focus(), 0);
  }
}
