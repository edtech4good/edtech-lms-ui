import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  OnInit,
  Output,
  ViewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { NgxPermissionsService } from 'ngx-permissions';
import { BehaviorSubject, Observable } from 'rxjs';
import { catchError, debounceTime, map, switchMap } from 'rxjs/operators';
import { IPaging } from 'src/app/models/IPaging';
import { Question } from 'src/app/models/question.model';
import { QuestionDistractor } from 'src/app/models/questiondistractor.model';
import { DropDownService } from 'src/app/services/dropdown.service';
import { QuestionTagService } from 'src/app/services/question-tag.service';
import { UtilService } from 'src/app/services/util.service';
import { DocumentLabelPipe } from 'src/app/shared/document-label.pipe';
import { SHARED_ZORRO_MODULES } from 'src/app/shared/shared-zorro.module';
import { v4 } from 'uuid';
import voca from 'voca';
import { DocumentService } from '../../document/services/document.service';
import { SharedComponentsModule } from '../../shared-modules/shared-components.module';
import { QuestionDistractorComponent } from '../question-distractor/question-distractor.component';
import { QuestionHeadingComponent } from '../question-heading/question-heading.component';
import { QuestionOptionHolderComponent } from '../question-option-holder/question-option-holder.component';
import { QuestionPartsModule } from '../question-parts.module';

export type QuestionFormMode = 'create' | 'edit';

/** The message under the identifier field until central says otherwise. */
export const IDENTIFIER_REQUIRED = 'Please enter identifier!';

/**
 * The question form, once: the template type, identifier, heading, text, feedback, file, tags, options and distractors, with their
 * checks and the shape of the body the create and update calls take. It never calls the API and never navigates: it says
 * `submitted` with the finished question (or does nothing and shows what is wrong), and `cancelled` when asked to. The create and
 * update screens put it in a page; the Curricula workspace puts it in the picker's "Write a new one" tab (`embedded`).
 */
@Component({
  selector: 'app-question-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, ...SHARED_ZORRO_MODULES, DocumentLabelPipe, SharedComponentsModule, QuestionPartsModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './question-form.component.html',
  styles: [':host { display: block; } .embedded-upload { margin: 0 0 16px; } .embedded-upload .link { margin: 0 0 8px; }'],
})
export class QuestionFormComponent implements OnInit, AfterViewInit {
  @ViewChild('questionHeading', { static: true })
  public questionHeading?: QuestionHeadingComponent;
  @ViewChild('questionDistractors')
  public questionDistractors?: QuestionDistractorComponent;
  @ViewChild('questionOptionHolder')
  public questionOptionHolder?: QuestionOptionHolderComponent;

  /** `create` is a new question (tags, a fresh id); `edit` fills the form from `question`. */
  @Input() mode: QuestionFormMode = 'create';
  /** In a dialog: no card heading, no page uploader, an inline upload instead, and a Cancel button. */
  @Input() embedded = false;
  /** The page is still reading the question (edit). */
  @Input() loading = false;
  /** A request made from this form's answer is running: the submit button says so and does nothing. */
  @Input() busy = false;
  /** Something else in the dialog is running (an upload): submit and Cancel say so and do nothing. */
  @Input() locked = false;
  @Input() submitLabel = 'Submit';
  @Input() set question(value: Question | undefined) {
    this.initial = value;
    if (this.viewReady) this.applyInitial();
  }
  get question(): Question | undefined {
    return this.initial;
  }

  @Output() submitted = new EventEmitter<Question>();
  @Output() cancelled = new EventEmitter<void>();
  /** True while an upload started from this form is running. */
  @Output() uploading = new EventEmitter<boolean>();

  private initial?: Question;
  private viewReady = false;

  dataloading = false;
  identifierMessage = IDENTIFIER_REQUIRED;
  errorMessages = {
    questiontext: 'Please enter question text!',
    questionfile: 'Please select question file!',
  };
  questionForm: UntypedFormGroup = this.fb.group({});
  onlyMP3 = false;
  templatetypes: Array<any> = [];
  private filesearchChange$ = new BehaviorSubject('');
  fileOptionList: any[] = [];
  fileIsLoading = false;
  defaultOption: Array<any> = [];
  selectedtemplatetype = -1;
  questiontags: Array<any> = [];
  canUpload = false;
  showInlineUpload = false;

  get isCreate(): boolean {
    return this.mode === 'create';
  }

  fileOnSearch(value: string): void {
    this.fileIsLoading = true;
    if ((value || '').trim().length <= 2) {
      return;
    }
    this.filesearchChange$.next(value);
  }

  constructor(
    private fb: UntypedFormBuilder,
    private dropdownService: DropDownService,
    private ut: UtilService,
    private documentService: DocumentService,
    private dts: QuestionTagService,
    private permissions: NgxPermissionsService,
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>,
    zone: NgZone,
    destroyRef: DestroyRef
  ) {
    // Inside a dialog whose own change detection waits for its signals, an answer that arrives later (the types, the tags, a file
    // search, a heading search) would not be drawn: the form checks itself after each turn of the zone, then.
    zone.onMicrotaskEmpty.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => {
      if (this.embedded && this.viewReady) this.cdr.detectChanges();
    });
  }

  async ngOnInit() {
    this.dataloading = this.isCreate;
    this.questionForm = this.fb.group({
      ...(this.isCreate ? {} : { questionid: [this.initial?.questionid ?? '', [Validators.required]] }),
      templatetypeid: [null, [Validators.required]],
      questiontext: [null, [Validators.minLength(1)]],
      questionfile: [null, [Validators.minLength(1)]],
      ...(this.isCreate ? { questiontags: [null, [Validators.minLength(1)]] } : {}),
      questionidentifier: [null, [Validators.required, Validators.minLength(1), Validators.maxLength(100)]],
      questioncorrectvalue: [0, [Validators.required, Validators.min(0)]],
      questionfeedbackcorrect: [null, [Validators.maxLength(500)]],
      questionfeedbackincorrect: [null, [Validators.maxLength(500)]],
    });
    this.questionForm.controls['questionidentifier'].valueChanges.subscribe(() => {
      this.identifierMessage = IDENTIFIER_REQUIRED;
    });
    void this.permissions.hasPermission(['create_document']).then((ok) => (this.canUpload = ok));
    const getquestionfile = (filename: string) => {
      const temp = new IPaging();
      temp.pagesize = 20;
      temp.filter = [
        {
          key: 'documentname',
          value: filename || '----',
        },
      ];
      return this.documentService.getall(temp).pipe(
        catchError(async () => ({ data: { data: [] } })),
        map((res: any) => res.data.data)
      );
    };
    const optionList$: Observable<any[]> = this.filesearchChange$.asObservable().pipe(debounceTime(500)).pipe(switchMap(getquestionfile));
    optionList$.subscribe((data) => {
      if (this.isCreate) {
        const ftd = data.filter((e: any) => e.documentname.includes('.mp3'));
        this.fileOptionList = this.onlyMP3 ? ftd : data;
      } else {
        this.defaultOption = [];
        this.fileOptionList = data;
      }
      this.fileIsLoading = false;
    });
    if (this.isCreate) {
      this.dts
        .getall(new IPaging())
        .pipe(catchError(async () => ({ data: { data: [] } })))
        .subscribe(
          (res: any) => {
            this.questiontags = res.data.data;
          },
          (error) => {
            if (error) {
              this.dataloading = false;
            }
          },
          () => {
            setTimeout(() => {
              this.dataloading = false;
            }, 400);
          }
        );
    }
    this.templatetypes = await this.dropdownService
      .gettemplatetype()
      .pipe(
        catchError(async () => ({ data: [] })),
        map((res: any) => res.data)
      )
      .toPromise();
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    if (this.initial) this.applyInitial();
  }

  /** Edit: fill every field from the question that was read. */
  private applyInitial(): void {
    const question = this.initial;
    if (!question || this.isCreate) return;
    this.questionForm.get('questionid')?.setValue(question.questionid);
    this.questionForm.get('templatetypeid')?.setValue(question.templatetypeid);
    this.questionForm.get('questiontext')?.setValue(question.questiontext);
    if (question.questionfile) {
      this.defaultOption = [{ documentname: question.questionfile.filename }];
      this.fileOptionList = [{ documentname: question.questionfile.filename }];
      this.questionForm.get('questionfile')?.setValue(question.questionfile.filename);
    }
    this.questionForm.get('questionidentifier')?.setValue(question.questionidentifier);
    if (question.questionheading) {
      this.questionHeading?.setForm(question.questionheading);
    }
    if (question.questiondistractors) {
      setTimeout(() => {
        this.questionDistractors?.setForm(question.questiondistractors || []);
      }, 500);
    }
    if (question.questionoptions) {
      this.questionOptionHolder?.setForm(question.questionoptions);
    }
    this.selectedtemplatetype = question.templatetypeid;
    this.questionForm.get('questioncorrectvalue')?.setValue(question.questioncorrectvalue);
    this.questionForm.get('questionfeedbackcorrect')?.setValue(question.questionfeedback?.correctmessage ?? null);
    this.questionForm.get('questionfeedbackincorrect')?.setValue(question.questionfeedback?.incorrectmessage ?? null);
  }

  /** Central refused the identifier (it is taken): say so against the field and keep everything typed. */
  setIdentifierError(message: string): void {
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('[data-testid="question-form-identifier"]')?.focus(), 0);
    this.identifierMessage = message;
    const control = this.questionForm.controls['questionidentifier'];
    control.markAsDirty();
    control.setErrors({ taken: true });
  }

  modelvalueCheck = ($event: number) => {
    this.selectedtemplatetype = $event;
    if (this.isCreate) {
      if ($event === 8) {
        this.questionForm.controls['questiontext'].setValidators([Validators.minLength(1), Validators.required]);
        this.questionForm.controls['questionfile'].enable();
      } else if ($event == 2) {
        this.onlyMP3 = false;
      } else if ($event == 4) {
        this.onlyMP3 = false;
      } else if ($event == 6) {
        this.onlyMP3 = false;
        this.questionForm.controls['questionfile'].disable();
      } else if ($event == 7) {
        this.onlyMP3 = false;
        this.questionForm.controls['questionfile'].disable();
      } else {
        this.questionForm.controls['questiontext'].setValidators([Validators.minLength(1)]);
        this.questionForm.controls['questionfile'].enable();
      }
    } else if ($event === 8) {
      this.questionForm.controls['questiontext'].setValidators([Validators.minLength(1), Validators.required]);
      this.questionForm.controls['questionfile'].enable();
    } else {
      this.questionForm.controls['questiontext'].setValidators([Validators.minLength(1)]);
      this.questionForm.controls['questionfile'].enable();
    }
  };

  /** The submit button: say `submitted` with the finished question, or show what is wrong and say nothing. */
  submit = (): void => {
    if (this.busy || this.locked) return;
    const question = this.getFormValue();
    if (question) {
      this.submitted.emit(question);
    }
  };

  validateForm = (): boolean => {
    let valid = true;
    this.ut.checkFormDirty(this.questionForm);
    if (this.questionForm.valid) {
      if (this.selectedtemplatetype === 8) {
        const componentvalue: string = this.questionForm.controls['questiontext']?.value || '';
        if (componentvalue.indexOf('-----') < 0) {
          this.questionForm.controls['questiontext'].setErrors({
            required: true,
          });
          this.errorMessages = {
            ...this.errorMessages,
            questiontext: 'Question text must contain atleast one fill in the blank template(-----)!',
          };
          valid = false;
        } else {
          this.questionForm.controls['questiontext'].setErrors(null);
          this.errorMessages = {
            questiontext: 'Please enter question text!',
            questionfile: 'Please select question file!',
          };
        }
      }
    }
    return valid;
  };

  getFormValue = (): Question | null => {
    let tempquestion: Question | null = null;
    if (this.validateForm()) {
      const tempquestionForm: any = { ...this.questionForm.value };
      if (tempquestionForm.questionfile) {
        tempquestionForm.questionfile = this.ut.filemetaextractor(tempquestionForm.questionfile);
      }
      tempquestion = new Question();
      if (this.isCreate) {
        tempquestion.questiontags = this.questionForm.controls['questiontags'].value;
        tempquestion = {
          ...tempquestion,
          questionid: v4(),
          ...tempquestionForm,
          questioncorrectvalue: this.questionForm.controls['questioncorrectvalue']?.value,
        };
      } else {
        tempquestion = {
          ...tempquestion,
          ...tempquestionForm,
        };
      }
      const fbCorrect = this.questionForm.controls['questionfeedbackcorrect']?.value?.trim() || null;
      const fbIncorrect = this.questionForm.controls['questionfeedbackincorrect']?.value?.trim() || null;
      tempquestion!.questionfeedback = fbCorrect || fbIncorrect ? { correctmessage: fbCorrect, incorrectmessage: fbIncorrect } : null;
      delete (tempquestion as any).questionfeedbackcorrect;
      delete (tempquestion as any).questionfeedbackincorrect;
      if (tempquestion) {
        if (this.questionHeading) {
          const tempquestionHeading = this.questionHeading.getFormValue();
          if (this.isCreate) {
            if (!tempquestionHeading || this.questionHeading.questionHeadingForm.controls['headingtext'].value === null) {
              this.questionHeading.questionHeadingForm.controls['headingtext'].setErrors({
                require: true,
              });
              return null;
            } else {
              tempquestion = {
                ...tempquestion,
                questionheading: { ...tempquestionHeading },
              };
            }
          } else if (!tempquestionHeading) {
            return null;
          } else {
            tempquestion = {
              ...tempquestion,
              questionheading: { ...tempquestionHeading },
              questioncorrectvalue: this.questionForm.controls['questioncorrectvalue']?.value || 0,
            };
          }
        }

        if (this.selectedtemplatetype === 8) {
          let tempDistractors: Array<QuestionDistractor> | null = null;
          tempDistractors = this.questionDistractors?.getFormValue() || null;
          if (!tempDistractors) {
            return null;
          } else {
            tempquestion = {
              ...tempquestion,
              questiondistractors: [...tempDistractors],
            };
          }
        }
        const tempOptions = this.questionOptionHolder?.getFormValue();
        if (!tempOptions) {
          return null;
        } else {
          //check for fill in the blanks
          if (this.selectedtemplatetype === 8) {
            if (voca.countSubstrings(tempquestion.questiontext, '-----') !== tempOptions.length) {
              this.questionForm.controls['questiontext'].setErrors({
                required: true,
              });
              this.errorMessages = {
                ...this.errorMessages,
                questiontext: 'fill in the blank templates and options count must match !',
              };
              return null;
            } else {
              this.questionForm.controls['questiontext'].setErrors(null);
              this.errorMessages = {
                questiontext: 'Please enter question text!',
                questionfile: 'Please select question file!',
              };
            }
          }

          //form valid proceed
          tempquestion = {
            ...tempquestion,
            questionoptions: [...tempOptions],
          };
        }
      }
    }
    return tempquestion;
  };
}
