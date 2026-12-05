import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject, input, output, signal, viewChild, Injector } from '@angular/core';
import { newNameError } from './curriculum-add-logic';

/**
 * The inline row that adds one grade, module or lesson: one name field, "Add" and "Cancel". Enter adds, Escape cancels. The
 * name is checked here with the cards' rules; the parent makes the call and, when it is refused, leaves this row open with the
 * typed name kept. Keys stay inside the row so the tree's arrow keys do not move focus while typing.
 */
@Component({
  selector: 'app-curriculum-add-row',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="add-row" (keydown)="onKey($event)" data-testid="add-row">
      <label class="lbl" [for]="inputId()">{{ label() }}</label>
      <div class="line">
        <input
          #field
          [id]="inputId()"
          type="text"
          class="input"
          autocomplete="off"
          [value]="name()"
          [disabled]="busy()"
          [attr.aria-invalid]="error() ? 'true' : null"
          [attr.aria-describedby]="error() ? inputId() + '-error' : null"
          data-testid="add-name"
          (input)="name.set($any($event.target).value); error.set(null)"
        />
        <button type="button" class="btn small primary" [disabled]="busy() || locked()" (click)="submit()" data-testid="add-submit">{{ busy() ? 'Adding…' : 'Add' }}</button>
        <button type="button" class="btn small" [disabled]="busy()" (click)="cancelled.emit()" data-testid="add-cancel">Cancel</button>
      </div>
      @if (error()) {
        <p class="error" [id]="inputId() + '-error'" role="alert" data-testid="add-error">{{ error() }}</p>
      }
    </div>
  `,
  styles: [
    `
      :host { display: block; font-family: var(--font-body); color: var(--color-ink); }
      .add-row { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border-radius: 12px; background: var(--color-paper); box-shadow: inset 0 0 0 1.5px var(--color-field-edge); }
      .lbl { font: 600 12px/1.6 var(--font-body); color: #334155; }
      .line { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .input { flex: 1 1 140px; min-width: 0; min-height: 36px; padding: 0 10px; border: none; border-radius: 10px; background: #fff; font: 500 14px/1.7 var(--font-body); color: var(--color-ink); box-shadow: inset 0 0 0 1.5px var(--color-field-edge); }
      .input:focus-visible { outline: 2px solid var(--color-action); outline-offset: 1px; }
      .btn { display: inline-flex; align-items: center; min-height: 32px; padding: 0 12px; border: none; border-radius: 10px; background: #fff; color: var(--color-ink); font: 600 13px/1 var(--font-body); cursor: pointer; box-shadow: 0 3px 0 #cbd5e1, inset 0 0 0 1.5px var(--color-field-edge); }
      .btn.primary { background: var(--color-action); color: #fff; box-shadow: 0 3px 0 var(--color-action-press); }
      .btn:disabled { opacity: 0.6; cursor: not-allowed; }
      .btn:focus-visible { outline: 2px solid var(--color-action); outline-offset: 2px; }
      .error { margin: 0; font: 500 12px/1.6 var(--font-body); color: #b42318; }
    `,
  ],
})
export class CurriculumAddRowComponent {
  private readonly injector = inject(Injector);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  /** "Module name". */
  readonly label = input.required<string>();
  /** Makes the ids unique when two rows could exist. */
  readonly idSuffix = input('add');
  /** A call is in flight. */
  readonly busy = input(false);
  /** The page is reading the tree again: nothing is sent until it has answered (the new row's order comes from it). */
  readonly locked = input(false);
  readonly submitted = output<string>();
  readonly cancelled = output<void>();

  readonly name = signal('');
  readonly error = signal<string | null>(null);
  readonly inputId = () => `add-name-${this.idSuffix()}`;

  constructor() {
    afterNextRender(() => this.field().nativeElement.focus(), { injector: this.injector });
  }

  submit(): void {
    if (this.busy() || this.locked()) return;
    const problem = newNameError(this.name());
    this.error.set(problem);
    if (problem === null) this.submitted.emit(this.name().trim());
  }

  focusField(): void {
    this.field().nativeElement.focus();
  }

  onKey(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') {
      event.preventDefault();
      this.submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (!this.busy()) this.cancelled.emit();
    }
  }
}
