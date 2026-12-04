import { A11yModule } from '@angular/cdk/a11y';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { first } from 'rxjs/operators';
import { CurriculumService } from 'src/app/services/curriculum.service';
import { OrganisationService } from '../../organisation/organisation.service';
import { recognitionDefaultsFor, recognitionToCreate } from '../curriculum-recognition';
import { CountriesFieldComponent } from './countries-field.component';
import { SettingsErrors, conflictNotice, validateSettings } from './curriculum-settings-logic';
import { SubjectPickerComponent } from './subject-picker.component';

/**
 * The new-curriculum form (design w9): a modal over the curriculum list. Name, subject (with add), description and countries;
 * recognition is not asked and takes the organisation's defaults, as the old form did. It starts as a draft. On success the person
 * lands in the workspace of the new curriculum. Focus is trapped inside, Escape closes, and focus goes back to what opened it.
 * A refusal is the interceptor's one notice with the API's reason.
 */
@Component({
  selector: 'app-new-curriculum-modal',
  standalone: true,
  imports: [A11yModule, SubjectPickerComponent, CountriesFieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './new-curriculum-modal.component.html',
  styleUrl: './new-curriculum-modal.component.less',
})
export class NewCurriculumModalComponent {
  private readonly service = inject(CurriculumService);
  private readonly organisations = inject(OrganisationService);
  private readonly router = inject(Router);
  private readonly notification = inject(NzNotificationService);

  readonly closed = output<void>();

  readonly name = signal('');
  readonly description = signal('');
  readonly countries = signal<string[]>([]);
  readonly subject = signal<string | null>(null);
  readonly attempted = signal(false);
  readonly nameTouched = signal(false);
  readonly saving = signal(false);
  /** The organisation's preset was read, so its recognition defaults are sent; otherwise central fills them in. */
  private readonly preset = signal<string | null | undefined>(undefined);

  readonly errors = computed<SettingsErrors>(() =>
    validateSettings({ curriculumname: this.name(), curriculumdescription: this.description(), countryid: this.countries(), subjectid: this.subject() }, true),
  );
  readonly shown = computed<SettingsErrors>(() => {
    const e = this.errors();
    const all = this.attempted();
    return { name: all || this.nameTouched() ? e.name : undefined, description: e.description, countries: all ? e.countries : undefined, subject: all ? e.subject : undefined };
  });

  constructor() {
    this.organisations
      .mine()
      .pipe(first())
      .subscribe({ next: (org) => this.preset.set(org ? org.organisationpreset : undefined), error: () => this.preset.set(undefined) });
  }

  create(): void {
    if (this.saving()) return;
    this.attempted.set(true);
    if (Object.keys(this.errors()).length > 0) return;
    const preset = this.preset();
    const recognition = recognitionToCreate(preset === undefined ? { levelrecognition: null, graderecognition: null, curriculumrecognition: null } : recognitionDefaultsFor(preset), preset !== undefined);
    this.saving.set(true);
    this.service
      .create(this.name().trim(), this.description().trim(), this.countries() as [string], this.subject() as string, recognition)
      .subscribe({
        next: (res: any) => {
          const id: string | undefined = res?.data?.curriculumid;
          this.saving.set(false);
          this.closed.emit();
          if (id) void this.router.navigate(['/curriculum', 'workspace', id]);
        },
        // a 400 or 403 is the interceptor's notice; a 409 (a taken name) it has no words for, so it is said here
        error: (e: HttpErrorResponse) => {
          this.saving.set(false);
          const said = conflictNotice(e.status, e.error);
          if (said) this.notification.create('error', 'Error', said);
        },
      });
  }

  close(): void {
    if (!this.saving()) this.closed.emit();
  }

  /** A press on the dimmed area (not on the dialog) closes the form. A method, not an inline `&&`: a handler that returns false cancels the press, and the fields would never take focus. */
  onScrim(e: MouseEvent): void {
    if (e.target === e.currentTarget) this.close();
  }

  onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
    }
  }
}
