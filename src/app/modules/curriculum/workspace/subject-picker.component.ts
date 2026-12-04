import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, model, signal, viewChild } from '@angular/core';
import { NgxPermissionsService } from 'ngx-permissions';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { SubjectService } from 'src/app/services/subject.service';
import { SubjectOption, conflictNotice, filterSubjects, offersAddSubject } from './curriculum-settings-logic';

let nextId = 0;

/**
 * A searchable select of the organisation's subjects (the ARIA combobox pattern). When the typed text names no existing subject
 * and the person may create subjects it offers `+ Add "<text>" as a new subject`, which creates it and selects it. Used by the
 * settings card and the new-curriculum form.
 */
@Component({
  selector: 'app-subject-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="picker">
      <input
        #box
        type="text"
        role="combobox"
        autocomplete="off"
        [id]="inputId()"
        [value]="text()"
        [disabled]="disabled()"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="listId"
        [attr.aria-activedescendant]="activeId()"
        [attr.aria-invalid]="invalid() ? 'true' : null"
        [attr.aria-describedby]="describedBy() || null"
        aria-autocomplete="list"
        placeholder="Choose a subject"
        data-testid="subject-input"
        (input)="onType($any($event.target).value)"
        (focus)="open.set(true)"
        (blur)="onBlur()"
        (keydown)="onKey($event)"
      />
      @if (open()) {
        <div class="list" data-testid="subject-pop" (mousedown)="$event.preventDefault()">
          <div role="listbox" class="options" [id]="listId" aria-label="Subjects" data-testid="subject-list">
            @for (s of shown(); track s.id; let i = $index) {
              <div
                role="option"
                class="opt"
                [id]="listId + '-' + i"
                [class.active]="active() === i"
                [attr.aria-selected]="s.id === value()"
                data-testid="subject-option"
                (click)="choose(s)"
              >
                {{ s.name }}
              </div>
            }
            @if (offerAdd()) {
              <div
                role="option"
                class="opt add"
                [id]="listId + '-add'"
                [class.active]="active() === shown().length"
                aria-selected="false"
                data-testid="subject-add"
                (click)="add()"
              >
                + Add "{{ text().trim() }}" as a new subject
              </div>
            }
          </div>
          @if (shown().length === 0 && !offerAdd()) {
            <div class="none" data-testid="subject-none">No subject matches.</div>
          }
          <p class="help" data-testid="subject-help">Learners see subjects at the top of their catalogue. Manage the full list in Administration › Subjects.</p>
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host { display: block; }
      .picker { position: relative; }
      input {
        width: 100%; min-height: 48px; box-sizing: border-box; border: 0; border-radius: 14px; background: var(--color-paper);
        box-shadow: inset 0 0 0 1.5px var(--color-field-edge); padding: 8px 16px; font: 500 15px/1.75 var(--font-body); color: var(--color-ink);
      }
      input:focus-visible { outline: none; background: #fff; box-shadow: inset 0 0 0 2px var(--color-action), 0 0 0 4px rgba(11, 95, 255, 0.14); }
      input[aria-invalid='true'] { box-shadow: inset 0 0 0 2px var(--color-danger); }
      input:disabled { opacity: 0.7; }
      .list {
        position: absolute; z-index: 20; top: calc(100% + 6px); left: 0; right: 0; background: #fff; border-radius: 20px; padding: 8px;
        box-shadow: inset 0 0 0 1.5px var(--color-field-edge), 0 16px 40px rgba(9, 16, 29, 0.12); max-height: 320px; overflow: auto;
      }
      .options { display: flex; flex-direction: column; gap: 2px; }
      .opt { padding: 9px 10px; border-radius: 12px; font: 500 14px/1.7 var(--font-body); cursor: pointer; overflow-wrap: anywhere; }
      .opt:hover, .opt.active { background: var(--color-paper); }
      .opt[aria-selected='true'] { font-weight: 700; }
      .add { color: var(--color-action); font-weight: 600; }
      .none, .help { margin: 0; padding: 6px 10px; font: 400 12px/1.6 var(--font-body); color: var(--color-text-2-dark); }
    `,
  ],
})
export class SubjectPickerComponent {
  private readonly subjectsApi = inject(SubjectService);
  private readonly permissions = inject(NgxPermissionsService);
  private readonly notification = inject(NzNotificationService);
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

  readonly value = model<string | null>(null);
  readonly inputId = input('subject-input');
  readonly invalid = input(false);
  readonly describedBy = input('');
  readonly disabled = input(false);

  readonly listId = `subject-list-${nextId++}`;
  readonly subjects = signal<SubjectOption[]>([]);
  readonly canCreate = signal(false);
  readonly open = signal(false);
  readonly active = signal(0);
  /** The text in the box: the chosen subject's name until the person types. */
  private readonly typed = signal<string | null>(null);
  readonly text = computed(() => this.typed() ?? this.subjects().find((s) => s.id === this.value())?.name ?? '');
  readonly shown = computed(() => (this.typed() === null ? this.subjects() : filterSubjects(this.subjects(), this.typed() ?? '')));
  readonly offerAdd = computed(() => offersAddSubject(this.subjects(), this.text(), this.canCreate()) && this.typed() !== null);
  readonly activeId = computed(() => (this.open() && this.shown().length + (this.offerAdd() ? 1 : 0) > 0 ? (this.active() === this.shown().length && this.offerAdd() ? `${this.listId}-add` : `${this.listId}-${this.active()}`) : null));

  constructor() {
    this.subjectsApi.getall({ pageindex: 1, pagesize: 200 }).subscribe({
      next: (res: any) => {
        const rows: any[] = res?.data?.data ?? [];
        this.subjects.set(rows.map((r) => ({ id: r.subjectid, name: r.subjectname })));
      },
      error: () => this.subjects.set([]),
    });
    void this.permissions.hasPermission(['create_subject']).then((ok) => this.canCreate.set(ok));
  }

  onType(text: string): void {
    this.typed.set(text);
    this.open.set(true);
    this.active.set(0);
  }

  onBlur(): void {
    this.open.set(false);
    this.typed.set(null);
  }

  choose(s: SubjectOption): void {
    this.value.set(s.id);
    this.typed.set(null);
    this.open.set(false);
  }

  add(): void {
    const name = this.text().trim();
    this.subjectsApi.create(name, undefined as unknown as string) /* no description: the key is left out */.subscribe({
      next: (res: any) => {
        const id: string | undefined = res?.data?.subjectid;
        if (!id) return;
        this.subjects.update((list) => [...list, { id, name: res.data.subjectname ?? name }]);
        this.choose({ id, name });
      },
      // A 400 or 403 is the interceptor's notice; a duplicate subject is a 409, which it has no words for. The typed text stays.
      error: (e: HttpErrorResponse) => {
        const said = conflictNotice(e.status, e.error, 'That subject already exists.');
        if (said) this.notification.create('error', 'Error', said);
      },
    });
  }

  onKey(e: KeyboardEvent): void {
    const count = this.shown().length + (this.offerAdd() ? 1 : 0);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.open.set(true);
      this.active.set(count === 0 ? 0 : (this.active() + 1) % count);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.active.set(count === 0 ? 0 : (this.active() + count - 1) % count);
    } else if (e.key === 'Enter' && this.open()) {
      e.preventDefault();
      const i = this.active();
      if (i < this.shown().length) this.choose(this.shown()[i]);
      else if (this.offerAdd()) this.add();
    } else if (e.key === 'Escape' && this.open()) {
      e.preventDefault();
      e.stopPropagation();
      this.open.set(false);
      this.typed.set(null);
    }
  }

  focus(): void {
    this.box().nativeElement.focus();
  }
}
