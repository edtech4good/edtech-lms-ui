import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { CoreService } from 'src/app/services/core.service';

/**
 * The question links of a module's quiz as the workspace's quiz page edits them: the page's one read, add a bank question,
 * switch a link on or off, take one out, save the whole order in one call, and tie a link to one of the module's lessons.
 * The read and the add say every failure through their caller; the others are the interceptor's one notice.
 */
@Injectable({
  providedIn: 'root'
})
export class LevelQuizQuestionService {

  constructor(
    private readonly http: HttpClient,
    private readonly coreService: CoreService,
  ) { }

  /** The module, its quiz questions in order and the lessons a question can be tied to, in one read. The caller says every failure. */
  content(levelid: string) {
    return this.http.get<{ data?: unknown }>(
      `${this.coreService.CORE_API()}level/quiz/content/${levelid}`,
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) }
    );
  }

  activatequizquestion(levelquizquestionid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}level/quiz/question/activate/${levelquizquestionid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  deactivatequizquestion(levelquizquestionid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}level/quiz/question/deactivate/${levelquizquestionid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  deletequizquestion(levelquizquestionid: string) {
    return this.http.delete(
      `${this.coreService.CORE_API()}level/quiz/question/${levelquizquestionid}`,
      this.coreService.jsonhttpOptions
    );
  }

  /** Saves the quiz's links in this order: the list holds every link of the module's quiz once, switched-off ones included. */
  reorder(levelid: string, levelquizquestionids: string[]) {
    return this.http.put(
      `${this.coreService.CORE_API()}level/quiz/question/reorder/${levelid}`,
      { levelquizquestionids },
      this.coreService.jsonhttpOptions
    );
  }

  /** Ties a link to a lesson of the module, or clears the tie with null. A lesson of another module is refused (the interceptor's one notice). */
  setLesson(levelquizquestionid: string, lessonid: string | null) {
    return this.http.put(
      `${this.coreService.CORE_API()}level/quiz/question/setlesson/${levelquizquestionid}`,
      { lessonid },
      this.coreService.jsonhttpOptions
    );
  }

  /** Links a bank question to the module's quiz at this place. The caller says every failure (it names the question). */
  addquizquestion(levelid: string, questionid: string, order: number) {
    return this.http.post(
      `${this.coreService.CORE_API()}level/quiz/question/${levelid}/${questionid}/${order}`,
      {},
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) }
    );
  }

}
