import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import { ReactiveFormsModule, UntypedFormControl, UntypedFormGroup } from '@angular/forms';
import { NgxPermissionsService } from 'ngx-permissions';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { CurriculumService } from 'src/app/services/curriculum.service';
import { TranslationsPanelComponent } from 'src/app/shared/translations/translations-panel.component';
import { CurriculumRecognitionSectionComponent } from '../curriculum-recognition-section.component';
import { storedRecognition } from '../curriculum-recognition';
import { CountriesFieldComponent } from './countries-field.component';
import { SettingsErrors, SettingsValues, changedFields, conflictNotice, validateSettings } from './curriculum-settings-logic';
import { SubjectPickerComponent } from './subject-picker.component';

/**
 * The curriculum node's settings (design w4): name, subject, description, countries, recognition and translations, with one
 * "Save changes". A save sends only what changed (PATCH). A refusal is the interceptor's one notice with the API's reason; a
 * success is one notice. The card reads the curriculum itself (`GET curriculum/:id` carries the countries, subject and
 * recognition that the tree does not).
 */
@Component({
  selector: 'app-curriculum-settings-card',
  standalone: true,
  imports: [ReactiveFormsModule, NzFormModule, SubjectPickerComponent, CountriesFieldComponent, CurriculumRecognitionSectionComponent, TranslationsPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './curriculum-settings-card.component.html',
  styleUrl: './curriculum-settings-card.component.less',
})
export class CurriculumSettingsCardComponent {
  private readonly service = inject(CurriculumService);
  private readonly notification = inject(NzNotificationService);
  private readonly permissions = inject(NgxPermissionsService);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  readonly curriculumid = input.required<string>();
  /** A save went through: the page reads the tree and the overview again. */
  readonly saved = output<void>();

  readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  readonly row = signal<Record<string, any> | null>(null);
  readonly canEdit = signal(false);
  readonly saving = signal(false);
  readonly attempted = signal(false);
  readonly nameTouched = signal(false);

  readonly name = signal('');
  readonly description = signal('');
  readonly countries = signal<string[]>([]);
  readonly subject = signal<string | null>(null);
  readonly recognitionForm = new UntypedFormGroup({
    levelrecognition: new UntypedFormControl(null),
    graderecognition: new UntypedFormControl(null),
    curriculumrecognition: new UntypedFormControl(null),
  });
  private readonly recognitionValue = toSignal(this.recognitionForm.valueChanges.pipe(map(() => this.recognitionForm.getRawValue())), { initialValue: this.recognitionForm.getRawValue() });

  private readonly original = signal<SettingsValues | null>(null);
  readonly current = computed<SettingsValues>(() => {
    const r = this.recognitionValue();
    return {
      curriculumname: this.name(),
      curriculumdescription: this.description(),
      countryid: this.countries(),
      subjectid: this.subject(),
      levelrecognition: r['levelrecognition'] ?? null,
      graderecognition: r['graderecognition'] ?? null,
      curriculumrecognition: r['curriculumrecognition'] ?? null,
    };
  });
  readonly changed = computed(() => {
    const o = this.original();
    return o !== null && Object.keys(changedFields(o, this.current())).length > 0;
  });
  readonly errors = computed<SettingsErrors>(() => validateSettings(this.current(), true));
  readonly shownErrors = computed<SettingsErrors>(() => {
    const e = this.errors();
    const all = this.attempted();
    return {
      name: all || this.nameTouched() ? e.name : undefined,
      description: e.description,
      countries: all ? e.countries : undefined,
      // always said, not only after a try: a curriculum with no subject cannot be saved until one is chosen
      subject: e.subject,
    };
  });
  /** No subject chosen: Save stays disabled (central refuses a curriculum with none). */
  readonly noSubject = computed(() => this.subject() === null);
  readonly heldCountries = computed(() => this.original()?.countryid ?? []);

  constructor() {
    void this.permissions.hasPermission(['update_curriculum']).then((ok) => this.canEdit.set(ok));
    // Without update_curriculum the card is read-only, the recognition selects included.
    effect(() => {
      if (this.canEdit()) this.recognitionForm.enable({ emitEvent: false });
      else this.recognitionForm.disable({ emitEvent: false });
    });
    effect(() => {
      const id = this.curriculumid();
      this.load(id);
    });
  }

  /** `quiet`: after a save, read again without putting the card back into its loading state, and put focus on the heading. */
  private load(id: string, quiet = false): void {
    if (!quiet) this.state.set('loading');
    this.service.get(id, new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true)).subscribe({
      next: (res: any) => {
        const row = res?.data;
        if (!row || row.curriculumid !== id) {
          this.state.set('failed');
          return;
        }
        this.row.set(row);
        const stored = storedRecognition(row);
        this.original.set({
          curriculumname: row.curriculumname ?? '',
          curriculumdescription: row.curriculumdescription ?? '',
          countryid: Array.isArray(row.countryid) ? [...row.countryid] : [],
          subjectid: row.subjectid ?? null,
          ...stored,
        });
        this.reset();
        this.state.set('ready');
        if (quiet) this.heading().nativeElement.focus({ preventScroll: true });
      },
      error: () => {
        if (!quiet) this.state.set('failed');
      },
    });
  }

  retry(): void {
    this.load(this.curriculumid());
  }

  /** Puts the fields back to what was loaded. */
  reset(): void {
    const o = this.original();
    if (!o) return;
    this.name.set(o.curriculumname);
    this.description.set(o.curriculumdescription);
    this.countries.set([...o.countryid]);
    this.subject.set(o.subjectid);
    this.recognitionForm.setValue({ levelrecognition: o.levelrecognition, graderecognition: o.graderecognition, curriculumrecognition: o.curriculumrecognition });
    this.attempted.set(false);
    this.nameTouched.set(false);
  }

  save(): void {
    const o = this.original();
    if (!o || this.saving()) return;
    this.attempted.set(true);
    const errors = this.errors();
    if (Object.keys(errors).length > 0) return;
    const body = changedFields(o, this.current());
    if (Object.keys(body).length === 0) return;
    this.saving.set(true);
    this.service.patch(this.curriculumid(), body).subscribe({
      next: () => {
        this.saving.set(false);
        this.notification.create('success', 'Success', 'Changes saved');
        this.attempted.set(false);
        this.load(this.curriculumid(), true);
        this.saved.emit();
      },
      // The interceptor says the API's reason once (a 400, a 403); a 409 (a taken name) it has no words for, so it is said here.
      error: (e: HttpErrorResponse) => {
        this.saving.set(false);
        const said = conflictNotice(e.status, e.error);
        if (said) this.notification.create('error', 'Error', said);
      },
    });
  }

  /** Moves focus to the card (the empty state's "Curriculum settings" button). */
  focusCard(): void {
    const el = this.heading().nativeElement;
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    el.focus();
  }
}
