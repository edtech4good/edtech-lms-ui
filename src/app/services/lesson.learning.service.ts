import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { CoreService } from 'src/app/services/core.service';

@Injectable({
  providedIn: 'root'
})
export class LessonLearningService {

  constructor(
    private readonly http: HttpClient,
    private readonly coreService: CoreService,
  ) { }

  activatelearning(lessonlearningid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/learning/activate/${lessonlearningid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  deactivatelearning(lessonlearningid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/learning/deactivate/${lessonlearningid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  deletelearning(lessonlearningid: string) {
    return this.http.delete(
      `${this.coreService.CORE_API()}lesson/learning/${lessonlearningid}`,
      this.coreService.jsonhttpOptions
    );
  }

  /** Saves the lesson's learning rows in this order: the list holds every row of the lesson once (switched-off ones too). A refusal is the interceptor's one notice. */
  reorder(lessonid: string, lessonlearningids: string[]) {
    return this.http.put(`${this.coreService.CORE_API()}lesson/learning/reorder/${lessonid}`, { lessonlearningids }, this.coreService.jsonhttpOptions);
  }

  /** Adds a video to the lesson. The caller shows every failure (a refusal, a connection error), so the interceptor says nothing. */
  addlearning(lessonid: string, lessonlearning: {
    "documentid": string;
    "lessonlearningorder": number;
    "lessonlearningname": string;
    "lessonlearningdescription": string;
    "lessonlearningtype": string;
  }) {
    return this.http.post<{ data?: unknown }>(
      `${this.coreService.CORE_API()}lesson/learning/${lessonid}`,
      {
        ...lessonlearning
      },
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) }
    );
  }


}
