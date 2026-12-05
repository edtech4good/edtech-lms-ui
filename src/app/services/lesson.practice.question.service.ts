import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { CoreService } from 'src/app/services/core.service';

/**
 * The question links of a lesson's practice as the lesson page edits them: add a bank question, switch a link on or off, take one
 * out, and save the whole order in one call. Adding and the read that finds a practice's lesson say every failure through their
 * caller; the others are the interceptor's one notice.
 */
@Injectable({
  providedIn: 'root'
})
export class LessonPracticeQuestionService {

  constructor(
    private readonly http: HttpClient,
    private readonly coreService: CoreService,
  ) { }

  /** A practice's question links, each with the lesson it is in: the old practice address reads it to find the lesson. The caller says every failure. */
  getpracticequestion(lessonpracticeid: string) {
    return this.http.get<{ data?: Array<{ lessonid?: string }> }>(
      `${this.coreService.CORE_API()}lesson/practice/question/${lessonpracticeid}`,
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) }
    );
  }

  activatepracticequestion(lessonpracticequestionid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/practice/question/activate/${lessonpracticequestionid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  deactivatepracticequestion(lessonpracticequestionid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/practice/question/deactivate/${lessonpracticequestionid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  deletepracticequestion(lessonpracticequestionid: string) {
    return this.http.delete(
      `${this.coreService.CORE_API()}lesson/practice/question/${lessonpracticequestionid}`,
      this.coreService.jsonhttpOptions
    );
  }

  /** Saves the practice's links in this order: the list holds every link of the practice once. A refusal is the interceptor's one notice. */
  reorder(lessonpracticeid: string, lessonpracticequestionids: string[]) {
    return this.http.put(`${this.coreService.CORE_API()}lesson/practice/question/reorder/${lessonpracticeid}`, { lessonpracticequestionids }, this.coreService.jsonhttpOptions);
  }

  /** Links a bank question to the practice at this place. The caller says every failure (it names the question). */
  addpracticequestion(lessonpracticeid: string, questionid: string, order: number) {
    return this.http.post(
      `${this.coreService.CORE_API()}lesson/practice/question/${lessonpracticeid}/${questionid}/${order}`,
      {},
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) }
    );
  }

}
