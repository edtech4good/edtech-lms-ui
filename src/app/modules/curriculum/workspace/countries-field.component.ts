import { ChangeDetectionStrategy, Component, computed, inject, input, model, signal } from '@angular/core';
import { CountryService } from 'src/app/services/country.service';
import { CountryOption, mergeCountries } from './curriculum-settings-logic';

let nextId = 0;

/**
 * The countries of a curriculum as a checkbox list (design w9). The list is what `POST country` answers: central limits it to the
 * countries the caller's organisation is linked to (every country for the platform). A country the curriculum already holds that
 * the list lacks stays shown, and kept.
 */
@Component({
  selector: 'app-countries-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset [attr.aria-describedby]="describedBy() || null" [attr.aria-invalid]="invalid() ? 'true' : null" [disabled]="disabled()" data-testid="countries">
      <legend>Countries <span class="req" aria-hidden="true">*</span></legend>
      @if (options().length > 8) {
        <input type="search" class="find" placeholder="Filter countries" aria-label="Filter countries" [value]="find()" (input)="find.set($any($event.target).value)" data-testid="countries-filter" />
      }
      <div class="rows">
        @for (c of shown(); track c.id) {
          <label class="row" [class.on]="value().includes(c.id)" [attr.title]="c.outside ? c.id : null" data-testid="country-option">
            <input type="checkbox" [name]="group" [checked]="value().includes(c.id)" (change)="toggle(c.id, $any($event.target).checked)" />
            <span class="name">{{ c.name }}</span>
          </label>
        }
        @if (loaded() && shown().length === 0) {
          <p class="none">No countries to show.</p>
        }
      </div>
      <p class="help">Learners in these countries can be given this curriculum.</p>
    </fieldset>
  `,
  styles: [
    `
      :host { display: block; }
      fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
      legend { padding: 0; margin-bottom: 8px; font: 600 14px/1.5 var(--font-body); color: #334155; float: left; width: 100%; }
      legend + * { clear: both; }
      .req { color: #c24a05; }
      .find { min-height: 40px; border: 0; border-radius: 12px; padding: 0 12px; background: var(--color-paper); box-shadow: inset 0 0 0 1.5px var(--color-field-edge); font: 400 14px/1.7 var(--font-body); }
      .rows { display: flex; flex-direction: column; gap: 6px; max-height: 232px; overflow: auto; padding: 2px; }
      .row { display: flex; align-items: center; gap: 12px; padding: 9px 14px; border-radius: 14px; background: #fff; box-shadow: inset 0 0 0 1.5px var(--color-field-edge); cursor: pointer; }
      .row.on { background: var(--color-action-tint); box-shadow: inset 0 0 0 2px var(--color-action); }
      .row:focus-within { outline: 2px solid var(--color-action); outline-offset: 2px; }
      .row input { width: 20px; height: 20px; accent-color: var(--color-action); flex-shrink: 0; }
      .name { font: 600 15px/1.7 var(--font-body); overflow-wrap: anywhere; }
      .help, .none { margin: 0; font: 400 13px/1.6 var(--font-body); color: var(--color-text-2-dark); }
    `,
  ],
})
export class CountriesFieldComponent {
  private readonly api = inject(CountryService);
  readonly value = model<string[]>([]);
  /** Countries the curriculum already holds (they stay offered even when the API's list lacks them). */
  readonly held = input<string[]>([]);
  readonly invalid = input(false);
  readonly describedBy = input('');
  readonly disabled = input(false);

  readonly group = `countries-${nextId++}`;
  readonly loaded = signal(false);
  private readonly listed = signal<CountryOption[]>([]);
  readonly find = signal('');
  readonly options = computed(() => mergeCountries(this.listed(), this.held()));
  readonly shown = computed(() => {
    const needle = this.find().trim().normalize('NFC').toLowerCase();
    return needle === '' ? this.options() : this.options().filter((c) => c.name.normalize('NFC').toLowerCase().includes(needle) || this.value().includes(c.id));
  });

  constructor() {
    this.api.getall({ pageindex: 1, pagesize: 200 }).subscribe({
      next: (res: any) => {
        const rows: any[] = res?.data?.data ?? [];
        this.listed.set(rows.map((r) => ({ id: r.countryid, name: r.countryname })));
        this.loaded.set(true);
      },
      error: () => this.loaded.set(true),
    });
  }

  toggle(id: string, on: boolean): void {
    const now = this.value();
    this.value.set(on ? (now.includes(id) ? now : [...now, id]) : now.filter((x) => x !== id));
  }
}
