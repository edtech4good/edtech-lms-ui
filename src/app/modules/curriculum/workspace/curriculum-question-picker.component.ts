import { A11yModule } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, of, switchMap } from 'rxjs';
import { IPaging } from 'src/app/models/IPaging';
import { QuestionTagService } from 'src/app/services/question-tag.service';
import { Question } from 'src/app/models/question.model';
import { QuestionFormComponent } from '../../question/question-form/question-form.component';
import { QuestionService } from '../../question/services/question.service';
import { UPLOAD_RUNNING } from './curriculum-media-logic';
import {
  ALREADY_ADDED,
  BANK_FAILED,
  BANK_TAB,
  PickerTab,
  WRITE_SUBMIT,
  WRITE_TAB,
  startTabOf,
  tabsOf,
  BANK_PAGE_SIZE,
  BankQuestion,
  QuestionKind,
  TAG_FILTER_ENABLED,
  TYPE_OPTIONS,
  addButtonText,
  bankFilter,
  emptyText,
  hasNextPage,
  isNarrowed,
  pageLabel,
  offered,
  pageCount,
  pickerSubtitle,
  pickerTitle,
  selectedText,
  tileOf,
  toggled,
  typeWord,
} from './curriculum-question-logic';

/**
 * The picker that adds bank questions to a lesson's practice or quiz: a dialog with a search by identifier, a type filter, a tag
 * filter (when the bank has tags), a page of questions with a check each (those already in the practice or quiz are disabled), and
 * a footer that adds what is checked, in the order it was checked. It only chooses: the page makes the requests and closes it.
 */
@Component({
  selector: 'app-curriculum-question-picker',
  standalone: true,
  imports: [A11yModule, QuestionFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="scrim" (mousedown)="onScrim($event)" data-testid="qpicker-scrim">
      <div class="dialog" [class.wide]="tab() === 'write'" role="dialog" aria-modal="true" aria-labelledby="qpicker-title" aria-describedby="qpicker-sub" cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (keydown)="onKey($event)" data-testid="question-picker">
        <h2 id="qpicker-title" data-testid="qpicker-title">{{ title() }}</h2>
        <p id="qpicker-sub" class="sub" data-testid="qpicker-sub">{{ subtitle() }}</p>
        @if (tabs().length > 1) {
          <div class="tabs" role="tablist" aria-label="How to add a question">
            @for (t of tabs(); track t) {
              <button type="button" role="tab" [id]="'qpicker-tab-' + t" class="tab" [attr.aria-selected]="tab() === t" [attr.tabindex]="tab() === t ? 0 : -1" [attr.aria-controls]="'qpicker-panel-' + t" [attr.aria-disabled]="locked() ? 'true' : null" (click)="selectTab(t)" (keydown)="onTabKey($event)" [attr.data-testid]="'qpicker-tab-' + t">{{ t === 'bank' ? bankTab : writeTab }}</button>
            }
          </div>
        }
        @if (tab() === 'write') {
          <div class="panel" role="tabpanel" id="qpicker-panel-write" aria-labelledby="qpicker-tab-write" data-testid="qpicker-write">
            @if (uploading()) {
              <p class="note-line" role="status" data-testid="qpicker-upload-note">{{ uploadRunning }}</p>
            }
            <app-question-form mode="create" [embedded]="true" [busy]="busy()" [locked]="uploading()" [submitLabel]="writeSubmit" (submitted)="onWritten($event)" (cancelled)="close()" (uploading)="uploading.set($event)"></app-question-form>
          </div>
        } @else {
        <div role="tabpanel" id="qpicker-panel-bank" aria-labelledby="qpicker-tab-bank" class="panel" data-testid="qpicker-bank">
        <div class="filters">
          <label class="field">
            <span class="lbl">Search by identifier</span>
            <input type="search" class="input" autocomplete="off" [value]="search()" (input)="onSearch($any($event.target).value)" data-testid="qpicker-search" />
          </label>
          <label class="field">
            <span class="lbl">Type</span>
            <select class="input" [value]="typeId()" (change)="onType($any($event.target).value)" (mousedown)="typeOpen = true" (keydown)="onSelectKey($event)" (blur)="typeOpen = false" data-testid="qpicker-type">
              @for (o of typeOptions; track o.value) {
                <option [value]="o.value" [selected]="o.value === typeId()">{{ o.label }}</option>
              }
            </select>
          </label>
          @if (tags().length > 0) {
            <label class="field">
              <span class="lbl">Tag</span>
              <select class="input" [value]="tag()" (change)="onTag($any($event.target).value)" (mousedown)="typeOpen = true" (keydown)="onSelectKey($event)" (blur)="typeOpen = false" data-testid="qpicker-tag">
                <option value="" [selected]="tag() === ''">All tags</option>
                @for (t of tags(); track t) {
                  <option [value]="t" [selected]="t === tag()">{{ t }}</option>
                }
              </select>
            </label>
          }
        </div>
        @if (loading()) {
          <p class="note" role="status" data-testid="qpicker-loading">Loading the question bank…</p>
        } @else if (failed()) {
          <p class="note" role="alert" data-testid="qpicker-failed">{{ failedText }}</p>
        } @else if (rows().length === 0) {
          <p class="note" data-testid="qpicker-empty">{{ emptyMessage() }}</p>
        } @else {
          <ul class="list" data-testid="qpicker-list">
            @for (q of rows(); track q.questionid) {
              <li>
                <label class="row" [class.disabled]="isHeld(q)" [class.on]="isSelected(q.questionid)" data-testid="qpicker-row" [attr.data-id]="q.questionid">
                  <input type="checkbox" class="check" [checked]="isSelected(q.questionid) || isHeld(q)" [disabled]="isHeld(q)" [attr.aria-disabled]="busy() ? 'true' : null" (change)="toggle(q, $event)" data-testid="qpicker-check" />
                  <span class="tile" aria-hidden="true">{{ tile(q) }}</span>
                  <span class="text">
                    <span class="name" [attr.title]="q.questiontext || q.questionidentifier" data-testid="qpicker-text">{{ q.questiontext || q.questionidentifier }}</span>
                    <span class="meta" data-testid="qpicker-meta">{{ meta(q) }}</span>
                    @if (isHeld(q)) {
                      <span class="held" data-testid="qpicker-held">{{ already }}</span>
                    }
                  </span>
                </label>
              </li>
            }
          </ul>
        }
        <div class="pages" data-testid="qpicker-pages">
          <button type="button" class="btn small" [attr.aria-disabled]="pageIndex() <= 1 || loading() ? 'true' : null" (click)="go(pageIndex() - 1)" data-testid="qpicker-prev">Previous</button>
          <span data-testid="qpicker-page">{{ pageText() }}</span>
          <button type="button" class="btn small" [attr.aria-disabled]="!nextAllowed() || loading() ? 'true' : null" (click)="go(pageIndex() + 1)" data-testid="qpicker-next">Next</button>
        </div>
        <div class="footer">
          <span class="count" role="status" data-testid="qpicker-count">{{ countText() }}</span>
          <button type="button" class="btn" [attr.aria-disabled]="busy() ? 'true' : null" (click)="close()" data-testid="qpicker-cancel">Cancel</button>
          <button type="button" class="btn primary" [attr.aria-disabled]="selected().length === 0 || busy() ? 'true' : null" (click)="confirm()" data-testid="qpicker-add">{{ busy() ? 'Adding…' : addText() }}</button>
        </div>
        </div>
        }
      </div>
    </div>
  `,
  styles: [
    `
      :host { font-family: var(--font-body); color: var(--color-ink); }
      .scrim { position: fixed; inset: 0; z-index: 1000; background: rgba(30, 41, 59, 0.45); display: flex; align-items: center; justify-content: center; padding: 16px; overflow: auto; }
      .dialog { width: 720px; max-width: 100%; max-height: 100%; overflow: auto; box-sizing: border-box; background: #fff; border-radius: 24px; box-shadow: 0 24px 60px rgba(9, 16, 29, 0.24); padding: 24px 28px; display: flex; flex-direction: column; gap: 12px; }
      .panel { display: flex; flex-direction: column; gap: 12px; }
      .dialog.wide { width: 1100px; }
      .tabs { display: flex; gap: 6px; border-bottom: 1.5px solid var(--color-edge); }
      .tab { border: none; background: none; padding: 8px 14px; font: 600 14px/1.6 var(--font-body); color: var(--color-text-2-dark); cursor: pointer; border-radius: 10px 10px 0 0; }
      .tab[aria-selected='true'] { color: var(--color-ink); box-shadow: inset 0 -3px 0 var(--color-action); }
      .tab[aria-disabled='true'] { opacity: 0.6; cursor: not-allowed; }
      .tab:focus-visible { outline: 2px solid var(--color-action); outline-offset: 2px; }
      .note-line { margin: 0 0 8px; font: 500 13px/1.7 var(--font-body); color: var(--color-text-2-dark); }
      h2 { margin: 0; font: 700 20px/1.7 var(--font-body); }
      .sub { margin: -6px 0 0; font: 400 13px/1.7 var(--font-body); color: var(--color-text-2-dark); overflow-wrap: anywhere; }
      .btn:focus-visible, .input:focus-visible, .check:focus-visible { outline: 2px solid var(--color-action); outline-offset: 2px; }
      .filters { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; }
      .field { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 180px; }
      .lbl { font: 600 13px/1.5 var(--font-body); }
      .input { min-height: 40px; padding: 0 12px; border: none; border-radius: 12px; font: 400 14px/1.7 var(--font-body); box-shadow: inset 0 0 0 1.5px var(--color-field-edge); background: #fff; }
      .note { margin: 0; min-height: 120px; font: 400 14px/1.7 var(--font-body); color: var(--color-text-2-dark); }
      .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
      .row { display: flex; gap: 10px; align-items: flex-start; padding: 8px 10px; border-radius: 14px; cursor: pointer; box-shadow: inset 0 0 0 1.5px #eef1f8; }
      .row.on { box-shadow: inset 0 0 0 2px var(--color-action); }
      .row.disabled { cursor: not-allowed; background: #f1f5f9; }
      .row.disabled .name, .row.disabled .meta { color: #475569; }
      .check { margin-top: 8px; flex-shrink: 0; }
      .tile { width: 36px; height: 36px; flex-shrink: 0; border-radius: 11px; background: #efeafc; color: #4b3aa8; font: 700 11px/36px var(--font-body); text-align: center; }
      .text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
      .name { font: 500 14px/1.7 var(--font-body); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .meta { font: 400 12px/1.7 var(--font-body); color: var(--color-text-2-dark); overflow-wrap: anywhere; }
      .held { font: 600 12px/1.7 var(--font-body); color: #334155; }
      .pages { display: flex; align-items: center; justify-content: center; gap: 12px; font: 500 13px/1.5 var(--font-body); }
      .footer { display: flex; align-items: center; justify-content: flex-end; gap: 10px; }
      .count { margin-right: auto; font: 500 13px/1.5 var(--font-body); color: var(--color-text-2-dark); }
      .btn { display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border: none; border-radius: 12px; background: #fff; color: var(--color-ink); font: 600 13px/1 var(--font-body); cursor: pointer; box-shadow: 0 3px 0 #cbd5e1, inset 0 0 0 1.5px var(--color-field-edge); }
      .btn.small { min-height: 34px; padding: 0 12px; }
      .btn.primary { background: var(--color-action); color: #fff; box-shadow: 0 3px 0 #1e40af; }
      .btn[aria-disabled='true'] { opacity: 0.6; cursor: not-allowed; }
    `,
  ],
})
export class CurriculumQuestionPickerComponent implements OnInit {
  private readonly questions = inject(QuestionService);
  private readonly tagService = inject(QuestionTagService);
  private readonly destroyRef = inject(DestroyRef);

  readonly kind = input.required<QuestionKind>();
  readonly lessonName = input.required<string>();
  /** The ids of the questions the practice or quiz already holds: shown, disabled. */
  readonly existing = input<ReadonlySet<string>>(new Set());
  /** The page is making the requests: nothing can be changed. */
  readonly busy = input(false);
  /** Only this organisation's questions are listed (null: no narrowing). */
  readonly organisationId = input<string | null>(null);
  /** The tab to open on, when the person's rights allow it. */
  readonly startTab = input<PickerTab>('bank');
  /** May read the bank (the first tab). */
  readonly canBank = input(true);
  /** May write a question into the bank (the second tab). */
  readonly canWrite = input(false);
  readonly closed = output<void>();
  readonly confirmed = output<BankQuestion[]>();
  /** The question form's finished question: the page creates it, adds it, and says how it went. */
  readonly written = output<Question>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly form = viewChild(QuestionFormComponent);

  readonly bankTab = BANK_TAB;
  readonly writeTab = WRITE_TAB;
  readonly writeSubmit = WRITE_SUBMIT;
  readonly uploadRunning = UPLOAD_RUNNING;
  readonly tabs = computed(() => tabsOf(this.canBank(), this.canWrite()));
  readonly tab = signal<PickerTab>('bank');
  /** An upload started from the form is running: the dialog cannot be closed until it ends (its note says so). */
  readonly uploading = signal(false);
  readonly locked = computed(() => this.busy() || this.uploading());
  /** Escape was pressed inside an open select: it closes the list, not the dialog. */
  private escapeInSelect = false;

  readonly title = computed(() => pickerTitle(this.kind()));
  readonly subtitle = computed(() => pickerSubtitle(this.lessonName(), this.kind()));
  readonly typeOptions = TYPE_OPTIONS;
  readonly already = ALREADY_ADDED;
  readonly failedText = BANK_FAILED;
  /** A select's list is open: Escape then closes only the list. */
  typeOpen = false;
  readonly search = signal('');
  readonly typeId = signal('');
  readonly tag = signal('');
  readonly tags = signal<string[]>([]);
  readonly pageIndex = signal(1);
  readonly total = signal(0);
  readonly rows = signal<BankQuestion[]>([]);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly selected = signal<string[]>([]);
  /** Every question seen so far, so a selection survives a change of page or filter. */
  private readonly known = new Map<string, BankQuestion>();
  /** How many rows central sent for the page shown, before the exact type and tag were applied. */
  private readonly rawCount = signal(0);
  readonly pages = computed(() => pageCount(this.total()));
  readonly narrowed = computed(() => isNarrowed(this.typeId(), this.tag()));
  readonly pageText = computed(() => pageLabel(this.pageIndex(), this.pages(), this.narrowed()));
  readonly nextAllowed = computed(() => hasNextPage(this.pageIndex(), this.pages(), this.narrowed(), this.rawCount()));
  readonly emptyMessage = computed(() => emptyText(this.typeId(), this.tag(), this.rawCount()));
  readonly addText = computed(() => addButtonText(this.selected().length));
  readonly countText = computed(() => selectedText(this.selected().length));

  private readonly requests = new Subject<void>();
  private readonly typed = new Subject<string>();

  constructor() {
    // an Escape that closes a select's list is not the dialog's: noted on the way down, before the select has closed itself
    this.host.nativeElement.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape') return;
        this.escapeInSelect = e.target instanceof Element && e.target.closest('.ant-select-open') !== null;
        // the note lasts for this key press only (the select may stop the event before the dialog hears it)
        setTimeout(() => (this.escapeInSelect = false), 0);
      },
      true,
    );
    this.requests
      .pipe(
        switchMap(() => {
          this.loading.set(true);
          this.failed.set(false);
          const paging: IPaging = { pageindex: this.pageIndex(), pagesize: BANK_PAGE_SIZE, filter: bankFilter(this.search(), this.typeId(), this.tag(), this.organisationId()) };
          return this.questions.bank(paging).pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        this.loading.set(false);
        const data = (res as { data?: { data?: BankQuestion[]; total?: number } } | null)?.data;
        if (!data || !Array.isArray(data.data)) {
          this.failed.set(true);
          this.rawCount.set(0);
          this.rows.set([]);
          return;
        }
        this.rawCount.set(data.data.length);
        const shown = offered(data.data, this.typeId(), this.tag());
        shown.forEach((q) => this.known.set(q.questionid, q));
        this.rows.set(shown);
        this.total.set(typeof data.total === 'number' ? data.total : data.data.length);
      });
    this.typed.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef)).subscribe((text) => {
      this.search.set(text);
      this.pageIndex.set(1);
      this.requests.next();
    });
    // the tag filter (and the read of the tags) is off while TAG_FILTER_ENABLED is false
    if (TAG_FILTER_ENABLED)
      this.tagService
      .options({ pageindex: 1, pagesize: 200, filter: [] })
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        const list = (res as { data?: { data?: Array<{ questiontagname?: string }> } } | null)?.data?.data;
        if (Array.isArray(list)) this.tags.set(list.map((t) => (t.questiontagname ?? '').trim()).filter((t) => t !== ''));
      });
  }

  /** The first tab shown is the one asked for (when the rights allow it); the bank is read only when it can be shown. */
  ngOnInit(): void {
    this.tab.set(startTabOf(this.startTab(), this.tabs()));
    if (this.canBank()) this.requests.next();
  }

  tile = (q: BankQuestion): string => tileOf(q.templatetypeid);
  meta = (q: BankQuestion): string => `${typeWord(q.templatetypeid)} · ${q.questionidentifier}`;
  isHeld = (q: BankQuestion): boolean => this.existing().has(q.questionid);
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
  onTag(value: string): void {
    this.typeOpen = false;
    this.tag.set(value);
    this.pageIndex.set(1);
    this.requests.next();
  }
  go(page: number): void {
    // with a type or tag on, no total is claimed: Next goes on while central's page was full
    const to = Math.max(1, this.narrowed() ? page : Math.min(this.pages(), page));
    if (to === this.pageIndex() || this.loading() || (to > this.pageIndex() && !this.nextAllowed())) return;
    this.pageIndex.set(to);
    this.requests.next();
  }
  toggle(q: BankQuestion, event?: Event): void {
    if (this.isHeld(q)) return;
    if (this.busy()) {
      // the adds are running: the box goes back to what it was (the control stays enabled so focus is not lost)
      if (event?.target instanceof HTMLInputElement) event.target.checked = this.isSelected(q.questionid);
      return;
    }
    this.known.set(q.questionid, q);
    this.selected.update((s) => toggled(s, q.questionid));
  }

  close(): void {
    if (!this.locked()) this.closed.emit();
  }
  confirm(): void {
    if (this.busy()) return;
    const picked = this.selected()
      .map((id) => this.known.get(id))
      .filter((q): q is BankQuestion => q !== undefined);
    if (picked.length > 0) this.confirmed.emit(picked);
  }
  onScrim(e: MouseEvent): void {
    if (e.target !== e.currentTarget) return;
    // a press on the dimmed area must not move focus to the page behind (Escape would stop working)
    e.preventDefault();
    this.close();
  }
  onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      if (this.escapeInSelect) {
        this.escapeInSelect = false;
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  }
  /** Escape in a select: while its list is open it closes only the list. */
  onSelectKey(e: KeyboardEvent): void {
    if (e.key === 'Escape' && this.typeOpen) {
      this.typeOpen = false;
      e.stopPropagation();
      return;
    }
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') this.typeOpen = true;
  }
  selectTab(t: PickerTab): void {
    if (this.locked() || this.tab() === t) return;
    this.tab.set(t);
  }
  onTabKey(e: KeyboardEvent): void {
    const tabs = this.tabs();
    if (tabs.length < 2 || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    if (this.locked()) return;
    const next = tabs[(tabs.indexOf(this.tab()) + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    this.tab.set(next);
    queueMicrotask(() => document.getElementById(`qpicker-tab-${next}`)?.focus());
  }
  onWritten(question: Question): void {
    if (!this.locked()) this.written.emit(question);
  }
  /** Central refused the identifier: say so against the field and keep the form as typed. */
  showIdentifierError(message: string): void {
    this.form()?.setIdentifierError(message);
  }
  /** The question was made but not added: go to the bank, searching for it, so it can be added from there. */
  switchToBank(search: string): void {
    if (!this.tabs().includes('bank')) return;
    this.tab.set('bank');
    this.search.set(search);
    this.pageIndex.set(1);
    this.requests.next();
    queueMicrotask(() => document.getElementById('qpicker-tab-bank')?.focus());
  }

}
