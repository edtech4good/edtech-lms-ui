import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { first } from 'rxjs/operators';
import { Question } from 'src/app/models/question.model';
import { QuestionService } from '../services/question.service';

/** The new-question page: the shared question form, then create, a notice, and the question list. */
@Component({
    selector: 'app-question-create',
    templateUrl: './question-create.component.html',
    styleUrls: ['./question-create.component.less'],
    standalone: false
})
export class QuestionCreateComponent {
  constructor(
    private questionService: QuestionService,
    private router: Router,
    private readonly notification: NzNotificationService
  ) {}

  questioncreateonSubmit = async (tempquestion: Question) => {
    await this.questionService.create(tempquestion).pipe(first()).toPromise();
    this.notification.create(
      'success',
      'Success',
      'Question created successfully'
    );
    this.router.navigate(['question/index']);
  };
}
