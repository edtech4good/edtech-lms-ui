import { A11yModule } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgxPermissionsService } from 'ngx-permissions';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { Subject, debounceTime, switchMap, catchError, of } from 'rxjs';
import { IPaging } from 'src/app/models/IPaging';
import { VIDEO_DOCUMENT_TYPE_ID } from 'src/app/models/media-library';
import { DocumentService, StoredDocument } from '../../document/services/document.service';
import { SharedComponentsModule } from '../../shared-modules/shared-components.module';
import {
  ALREADY_IN,
  MediaKind,
  NOT_A_VIDEO,
  PICKER_PAGE_SIZE,
  PickerDoc,
  REPLACE_LABEL,
  TYPE_FILTER_OPTIONS,
  UPLOAD_RUNNING,
  addButtonText,
  docLabel,
  pageCount,
  pickerFilter,
  pickerTitle,
  replaceTitle,
  tileOf,
  toggled,
  holdsText,
} from './curriculum-media-logic';

/**
 * The picker that adds media to a lesson's Learning or Teacher plan: a dialog with two tabs, "Pick from the library" (search by
 * name or title, a type filter for the plan, a page of cards, those already in the section disabled) and "Upload new" (the upload
 * form; what it stores is selected). The footer adds what is selected, in the order it was picked. It only chooses: the page
 * makes the requests and closes it.
 */
@Component({
  selector: 'app-curriculum-media-picker',
  standalone: true,
  imports: [A11yModule, SharedComponentsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="scrim" (mousedown)="onScrim($event)" data-testid="picker-scrim">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="picker-title" cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (keydown)="onKey($event)" data-testid="media-picker">
        <h2 id="picker-title" data-testid="picker-title">{{ title() }}</h2>
        <div class="tabs" role="tablist" aria-label="Where the media comes from">
          <button type="button" role="tab" id="picker-tab-library" class="tab" [attr.aria-selected]="tab() === 'library'" [attr.tabindex]="tab() === 'library' ? 0 : -1" aria-controls="picker-panel-library" (click)="tab.set('library')" (keydown)="onTabKey($event)" data-testid="picker-tab-library">Pick from the library</button>
          @if (canUpload()) {
            <button type="button" role="tab" id="picker-tab-upload" class="tab" [attr.aria-selected]="tab() === 'upload'" [attr.tabindex]="tab() === 'upload' ? 0 : -1" aria-controls="picker-panel-upload" (click)="tab.set('upload')" (keydown)="onTabKey($event)" data-testid="picker-tab-upload">Upload new</button>
          }
        </div>

        @if (tab() === 'library') {
          <div class="panel" role="tabpanel" id="picker-panel-library" aria-labelledby="picker-tab-library" data-testid="picker-library">
            <div class="filters">
              <label class="field">
                <span class="lbl">Search by file name</span>
                <input type="search" class="input" autocomplete="off" [value]="search()" (input)="onSearch($any($event.target).value)" data-testid="picker-search" />
              </label>
              @if (kind() === 'plan') {
                <label class="field">
                  <span class="lbl">Type</span>
                  <select class="input" [value]="typeId()" (change)="onType($any($event.target).value)" (mousedown)="typeOpen = true" (keydown)="onTypeKey($event)" (blur)="typeOpen = false" data-testid="picker-type">
                    @for (o of typeOptions; track o.value) {
                      <option [value]="o.value" [selected]="o.value === typeId()">{{ o.label }}</option>
                    }
                  </select>
                </label>
              } @else {
                <span class="note" data-testid="picker-videos-only">Learning takes video files.</span>
              }
            </div>
            @if (loading()) {
              <p class="note" role="status" data-testid="picker-loading">Loading the library…</p>
            } @else if (failed()) {
              <p class="note" role="alert" data-testid="picker-failed">The library could not be loaded. Try again.</p>
            } @else if (docs().length === 0) {
              <p class="note" data-testid="picker-empty">Nothing in the library matches.</p>
            } @else {
              <ul class="grid" data-testid="picker-grid">
                @for (d of docs(); track d.documentid) {
                  <li>
                    <label class="card" [class.disabled]="held().has(d.documentid)" [class.on]="isSelected(d.documentid)" data-testid="picker-card" [attr.data-id]="d.documentid">
                      <input type="checkbox" class="check" [checked]="isSelected(d.documentid) || held().has(d.documentid)" [disabled]="held().has(d.documentid)" [attr.aria-disabled]="busy() ? 'true' : null" (change)="toggle(d, $event)" data-testid="picker-check" />
                      <span class="tile" aria-hidden="true">{{ tile(d) }}</span>
                      <span class="text">
                        <span class="name" data-testid="picker-card-title">{{ label(d) }}</span>
                        <span class="meta" data-testid="picker-card-meta">{{ holds(d) }}</span>
                        @if (held().has(d.documentid)) {
                          <span class="held" data-testid="picker-card-held">{{ alreadyIn }}</span>
                        }
                      </span>
                    </label>
                  </li>
                }
              </ul>
              <div class="pages" data-testid="picker-pages">
                <button type="button" class="btn small" [attr.aria-disabled]="pageIndex() <= 1 || loading() ? 'true' : null" (click)="go(pageIndex() - 1)" data-testid="picker-prev">Previous</button>
                <span data-testid="picker-page">Page {{ pageIndex() }} of {{ pages() }}</span>
                <button type="button" class="btn small" [attr.aria-disabled]="pageIndex() >= pages() || loading() ? 'true' : null" (click)="go(pageIndex() + 1)" data-testid="picker-next">Next</button>
              </div>
            }
          </div>
        } @else {
          <div class="panel" role="tabpanel" id="picker-panel-upload" aria-labelledby="picker-tab-upload" data-testid="picker-upload">
            <app-document-upload-modal [inline]="true" [compact]="true" idPrefix="picker-upload" (storedDocuments)="onStored($event)" (busyChange)="uploading.set($event)"></app-document-upload-modal>
          </div>
        }

        <div class="footer">
          <span class="count" role="status" data-testid="picker-count">{{ uploading() ? uploadRunning : selected().length === 0 ? '' : selected().length + ' selected' }}</span>
          <button type="button" class="btn" [attr.aria-disabled]="locked() ? 'true' : null" (click)="close()" data-testid="picker-cancel">Cancel</button>
          <button type="button" class="btn primary" [attr.aria-disabled]="selected().length === 0 || busy() || uploading() ? 'true' : null" (click)="confirm()" data-testid="picker-add">{{ busy() ? (single() ? 'Replacing…' : 'Adding…') : addText() }}</button>
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      :host { font-family: var(--font-body); color: var(--color-ink); }
      .scrim { position: fixed; inset: 0; z-index: 1000; background: rgba(30, 41, 59, 0.45); display: flex; align-items: center; justify-content: center; padding: 16px; overflow: auto; }
      .dialog { width: 760px; max-width: 100%; max-height: 100%; overflow: auto; box-sizing: border-box; background: #fff; border-radius: 24px; box-shadow: 0 24px 60px rgba(9, 16, 29, 0.24); padding: 24px 28px; display: flex; flex-direction: column; gap: 14px; }
      h2 { margin: 0; font: 700 20px/1.7 var(--font-body); }
      .tabs { display: flex; gap: 6px; border-bottom: 1.5px solid var(--color-edge); }
      .tab { border: none; background: none; padding: 8px 14px; font: 600 14px/1.6 var(--font-body); color: var(--color-text-2-dark); cursor: pointer; border-radius: 10px 10px 0 0; }
      .tab[aria-selected='true'] { color: var(--color-ink); box-shadow: inset 0 -3px 0 var(--color-action); }
      .tab:focus-visible, .btn:focus-visible, .input:focus-visible, .check:focus-visible { outline: 2px solid var(--color-action); outline-offset: 2px; }
      .panel { display: flex; flex-direction: column; gap: 12px; min-height: 260px; }
      .filters { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; }
      .field { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 200px; }
      .lbl { font: 600 13px/1.5 var(--font-body); }
      .input { min-height: 40px; padding: 0 12px; border: none; border-radius: 12px; font: 400 14px/1.7 var(--font-body); box-shadow: inset 0 0 0 1.5px var(--color-field-edge); background: #fff; }
      .note { margin: 0; font: 400 14px/1.7 var(--font-body); color: var(--color-text-2-dark); }
      .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
      .card { display: flex; gap: 10px; align-items: flex-start; padding: 10px; border-radius: 16px; cursor: pointer; box-shadow: inset 0 0 0 1.5px #eef1f8; position: relative; height: 100%; box-sizing: border-box; }
      .card.on { box-shadow: inset 0 0 0 2px var(--color-action); }
      .card.disabled { cursor: not-allowed; background: #f1f5f9; }
      .card.disabled .name, .card.disabled .meta { color: #475569; }
      .check { margin-top: 4px; flex-shrink: 0; }
      .tile { width: 36px; height: 36px; flex-shrink: 0; border-radius: 11px; background: #e6f4f5; color: #0e6b73; font: 700 11px/36px var(--font-body); text-align: center; }
      .text { display: flex; flex-direction: column; min-width: 0; }
      .name { font: 500 14px/1.7 var(--font-body); overflow-wrap: anywhere; }
      .meta { font: 400 12px/1.7 var(--font-body); color: var(--color-text-2-dark); overflow-wrap: anywhere; }
      .held { font: 600 12px/1.7 var(--font-body); color: #334155; }
      .pages { display: flex; align-items: center; justify-content: center; gap: 12px; font: 500 13px/1.5 var(--font-body); }
      .footer { display: flex; align-items: center; justify-content: flex-end; gap: 10px; }
      .count { margin-right: auto; font: 500 13px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .btn { display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border: none; border-radius: 12px; background: #fff; color: var(--color-ink); font: 600 13px/1 var(--font-body); cursor: pointer; box-shadow: 0 3px 0 #cbd5e1, inset 0 0 0 1.5px var(--color-field-edge); }
      .btn.small { min-height: 34px; padding: 0 12px; }
      .btn.primary { background: var(--color-action); color: #fff; box-shadow: 0 3px 0 #1e40af; }
      .btn:disabled, .btn[aria-disabled='true'] { opacity: 0.6; cursor: not-allowed; }
    `,
  ],
})
export class CurriculumMediaPickerComponent {
  private readonly documents = inject(DocumentService);
  private readonly permissions = inject(NgxPermissionsService);
  private readonly notification = inject(NzNotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly kind = input.required<MediaKind>();
  /** The documents the section already holds: shown, disabled. */
  readonly existing = input<ReadonlySet<string>>(new Set());
  /** The page is making the requests: nothing can be changed. */
  readonly busy = input(false);
  /** One file only, for a row whose file is being replaced: choosing another file lets the first go. */
  readonly single = input(false);
  /** Only this organisation's documents are listed (null: no narrowing). */
  readonly organisationId = input<string | null>(null);
  readonly closed = output<void>();
  readonly confirmed = output<PickerDoc[]>();

  readonly title = computed(() => (this.single() ? replaceTitle(this.kind()) : pickerTitle(this.kind())));
  readonly held = computed(() => this.existing() as ReadonlySet<string>);
  readonly tab = signal<'library' | 'upload'>('library');
  /** An upload is in flight: the dialog cannot be closed until it ends (its note says so). */
  readonly uploading = signal(false);
  readonly uploadRunning = UPLOAD_RUNNING;
  /** The type select's list is open: Escape then closes only the list. */
  typeOpen = false;
  readonly canUpload = signal(false);
  readonly search = signal('');
  readonly typeId = signal('');
  readonly pageIndex = signal(1);
  readonly total = signal(0);
  readonly docs = signal<PickerDoc[]>([]);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly selected = signal<string[]>([]);
  /** Every document seen so far, so a selection survives a change of page or filter. */
  private readonly known = new Map<string, PickerDoc>();
  readonly pages = computed(() => pageCount(this.total()));
  readonly addText = computed(() => (this.single() ? REPLACE_LABEL : addButtonText(this.selected().length)));
  readonly typeOptions = TYPE_FILTER_OPTIONS;
  readonly alreadyIn = ALREADY_IN;
  readonly locked = computed(() => this.busy() || this.uploading());

  private readonly requests = new Subject<void>();
  private readonly typed = new Subject<string>();

  constructor() {
    void this.permissions.hasPermission(['create_document']).then((ok) => this.canUpload.set(ok));
    this.requests
      .pipe(
        switchMap(() => {
          this.loading.set(true);
          this.failed.set(false);
          const paging: IPaging = { pageindex: this.pageIndex(), pagesize: PICKER_PAGE_SIZE, filter: pickerFilter(this.kind(), this.search(), this.typeId(), this.organisationId()) };
          return this.documents.getall(paging).pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        this.loading.set(false);
        const data = (res as { data?: { data?: PickerDoc[]; total?: number } } | null)?.data;
        if (!data || !Array.isArray(data.data)) {
          this.failed.set(true);
          this.docs.set([]);
          return;
        }
        data.data.forEach((d) => this.known.set(d.documentid, d));
        this.docs.set(data.data);
        this.total.set(typeof data.total === 'number' ? data.total : data.data.length);
      });
    this.typed.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef)).subscribe((text) => {
      this.search.set(text);
      this.pageIndex.set(1);
      this.requests.next();
    });
    queueMicrotask(() => this.requests.next());
  }

  label = docLabel;
  tile = (d: PickerDoc): string => tileOf(d.documenttypeid);
  holds = (d: PickerDoc): string => holdsText(d.documenttypeid, d.documenttitle, d.documentname);
  isSelected = (id: string): boolean => this.selected().includes(id);

  onSearch(text: string): void {
    this.typed.next(text);
  }
  onType(value: string): void {
    this.typeOpen = false;
    this.typeId.set(value);
    this.pageIndex.set(1);
    this.requests.next();
  }
  go(page: number): void {
    const to = Math.max(1, Math.min(this.pages(), page));
    if (to === this.pageIndex() || this.loading()) return;
    this.pageIndex.set(to);
    this.requests.next();
  }
  toggle(d: PickerDoc, event?: Event): void {
    if (this.held().has(d.documentid)) return;
    if (this.busy()) {
      // the adds are running: the box goes back to what it was (the control stays enabled so focus is not lost)
      if (event?.target instanceof HTMLInputElement) event.target.checked = this.isSelected(d.documentid);
      return;
    }
    this.known.set(d.documentid, d);
    this.selected.update((s) => (this.single() ? (s.includes(d.documentid) ? [] : [d.documentid]) : toggled(s, d.documentid)));
  }

  /** What the upload tab stored: selected, and the library read again from the start so they show. */
  onStored(rows: StoredDocument[]): void {
    const fit = this.kind() === 'learning' ? rows.filter((r) => r.documenttypeid === VIDEO_DOCUMENT_TYPE_ID) : rows;
    if (fit.length < rows.length) this.notification.create('warning', 'Warning', NOT_A_VIDEO);
    for (const r of fit) {
      this.known.set(r.documentid, r);
      this.selected.update((s) => (this.held().has(r.documentid) ? s : this.single() ? [r.documentid] : s.includes(r.documentid) ? s : [...s, r.documentid]));
    }
    this.search.set('');
    this.typeId.set('');
    this.pageIndex.set(1);
    this.tab.set('library');
    this.requests.next();
    // the upload form is gone: focus goes to the library tab, inside the dialog
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('#picker-tab-library')?.focus(), { injector: this.injector });
  }

  /** Cancel: nothing while the adds or an upload are running. */
  close(): void {
    if (!this.locked()) this.closed.emit();
  }

  confirm(): void {
    if (this.busy() || this.uploading()) return;
    const docs = this.selected()
      .map((id) => this.known.get(id))
      .filter((d): d is PickerDoc => d !== undefined);
    if (docs.length > 0) this.confirmed.emit(docs);
  }

  onScrim(e: MouseEvent): void {
    if (e.target !== e.currentTarget) return;
    // a press on the dimmed area must not move focus to the page behind (Escape would stop working)
    e.preventDefault();
    this.close();
  }
  onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  }
  /** Escape in the type select: while its list is open it closes only the list. */
  onTypeKey(e: KeyboardEvent): void {
    if (e.key === 'Escape' && this.typeOpen) {
      this.typeOpen = false;
      e.stopPropagation();
      return;
    }
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') this.typeOpen = true;
  }
  onTabKey(e: KeyboardEvent): void {
    if (!this.canUpload() || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const next = this.tab() === 'library' ? 'upload' : 'library';
    this.tab.set(next);
    queueMicrotask(() => document.getElementById(`picker-tab-${next}`)?.focus());
  }
}
