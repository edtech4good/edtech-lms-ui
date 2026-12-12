import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { firstValueFrom } from 'rxjs';
import { first } from 'rxjs/operators';
import { Question } from 'src/app/models/question.model';
import { QuestionService } from '../services/question.service';
import { TranslationsService } from 'src/app/shared/translations/translations.service';
import { noteAfterSave } from '../../curriculum/workspace/curriculum-translation-note';
import { changedQuestionTexts, withNote } from '../../curriculum/workspace/curriculum-release-logic';
import { BACK_TO_LESSON, LESSON_NOTE, returnTarget } from './question-return-logic';

/** The edit-question page: it reads the question, hands it to the shared question form, saves what the form says, and goes back to where it was opened from. */
@Component({
    selector: 'app-question-update',
    templateUrl: './question-update.component.html',
    styleUrls: ['./question-update.component.less'],
    standalone: false
})
export class QuestionUpdateComponent implements OnInit {
  dataloading = false;
  link: any;
  lesson: any;
  readonly lessonNote = LESSON_NOTE;
  readonly backToLesson = BACK_TO_LESSON;
  level:any;
  practice: any;
  question?: Question;

  constructor(
    private questionService: QuestionService,
    private route: ActivatedRoute,
    private readonly notification: NzNotificationService,
    private readonly translations: TranslationsService,
    private router: Router
  ) {}

  ngOnInit() {
    this.dataloading = true;
    const questionid = this.route.snapshot.paramMap.get('questionid') ?? '';
    // opened from a lesson's page: it says so and offers the way back
    this.lesson = this.route.snapshot.paramMap.get('lesson') ?? undefined;
    if ((questionid || '')?.trim().length <= 0) {
      this.notification.create('error', 'error', 'Invalid link');
      this.router.navigate(['question/index']);
      return;
    }
    this.questionService
      .get(questionid)
      .pipe(first())
      .subscribe((tempdata: any) => {
        if (tempdata.error) {
          this.notification.create('error', 'error', 'Invalid link');
          this.router.navigate(['question/index']);
        }
        this.question = tempdata.data;
      },
      (error) => {
        if(error) {
          this.dataloading = false;
        }
      },
      () => {
        setTimeout(() => {
          this.dataloading = false;
        }, 400);
      });
  }

  questionupdateonSubmit = async (formQuestion: Question) => {
    this.route.params.subscribe((params) => {
      this.link = params.link;
      this.lesson = params.lesson;
      this.practice = params.practice;
      this.level = params.level;
    });

    const tempquestion: Question = { ...this.question, ...formQuestion };
    //form valid proceed
    await this.questionService.update(tempquestion).pipe(first()).toPromise();
    // A changed text that has a translation: the notice says the translation needs updating too.
    const changed = changedQuestionTexts(this.question, tempquestion);
    const note = await firstValueFrom(noteAfterSave(this.translations, 'questions', tempquestion.questionid, changed));
    this.notification.create(
      'success',
      'Success',
      withNote('Question updated sucessfully', note)
    );
    this.router.navigate(returnTarget({ lesson: this.lesson, link: this.link, practice: this.practice, level: this.level }));
  };
}
