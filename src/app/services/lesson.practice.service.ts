import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { CoreService } from 'src/app/services/core.service';

/**
 * The lesson's practices as the lesson page edits them: one is made when the first question is added to a lesson that has none,
 * and one is switched on and off. Adding says every failure itself (the caller words it with the question's name), so the
 * interceptor stays quiet for it; the switch's refusal is the interceptor's one notice.
 */
@Injectable({
  providedIn: 'root'
})
export class LessonPracticeService {

  constructor(
    private readonly http: HttpClient,
    private readonly coreService: CoreService,
  ) { }

  activatepractice(lessonpracticeid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/practice/activate/${lessonpracticeid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  deactivatepractice(lessonpracticeid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/practice/deactivate/${lessonpracticeid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  /** Makes the lesson's practice; the answer's `data` is the created row, with its id. */
  addpractice(lessonid: string, lessonpractice: {
    "lessonpracticeorder": number;
    "lessonpracticename": string;
    "lessonpracticedescription": string;
    "points": number;
  }) {
    return this.http.post<{ data?: Record<string, unknown> }>(
      `${this.coreService.CORE_API()}lesson/practice/${lessonid}`,
      {
        ...lessonpractice
      },
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) }
    );
  }

}
