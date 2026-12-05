import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FAILURES_SHOWN_BY_CALLER, FIELD_ERRORS_INLINE } from 'src/app/interceptors/error-context';
import { CoreService } from 'src/app/services/core.service';

/**
 * The create and update of a learning say why they refuse (a video item needs a video file) in the 400's field
 * messages. The lesson-learning page shows them itself, so these requests opt out of the interceptor's notice and a
 * refusal is one message, never two.
 */
const REFUSAL_SHOWN_BY_CALLER = { context: new HttpContext().set(FIELD_ERRORS_INLINE, true) };

@Injectable({
  providedIn: 'root'
})
export class LessonLearningService {

  constructor(
    private readonly http: HttpClient,
    private readonly coreService: CoreService,
  ) { }

  getlearnings(lessonid: string) {
    return this.http.get(
      `${this.coreService.CORE_API()}lesson/learning/${lessonid}`,
      this.coreService.jsonhttpOptions
    );
  }

  getlearning(lessonid: string, lessonlearningid: string) {
    return this.http.get(
      `${this.coreService.CORE_API()}lesson/learning/${lessonid}/${lessonlearningid}`,
      this.coreService.jsonhttpOptions
    );
  }

  reorderlearning(lessonlearningid: string, lessonlearningorder: number) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/learning/order/${lessonlearningid}/${lessonlearningorder}`,
      this.coreService.jsonhttpOptions
    );
  }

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
    "lessonlearningtype"?: string;
  }) {
    return this.http.post<{ data?: unknown }>(
      `${this.coreService.CORE_API()}lesson/learning/${lessonid}`,
      {
        ...lessonlearning
      },
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) }
    );
  }


  updatelearning(lessonlearningid: string, lessonlearning: {
    "documentid": string;
    "lessonlearningname": string;
    "lessonlearningdescription": string;
    "lessonid": string;
  }) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/learning/${lessonlearningid}`,
      {
        "lessonid": lessonlearning.lessonid,
        "documentid": lessonlearning.documentid,
        "lessonlearningname": lessonlearning.lessonlearningname,
        "lessonlearningdescription": lessonlearning.lessonlearningdescription
      },
      { ...this.coreService.jsonhttpOptions, ...REFUSAL_SHOWN_BY_CALLER }
    );
  }

}
