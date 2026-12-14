import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { CoreService } from 'src/app/services/core.service';

@Injectable({
  providedIn: 'root'
})
export class LessonPlanService {

  constructor(
    private readonly http: HttpClient,
    private readonly coreService: CoreService,
  ) { }

  activateplan(lessonplanid: string) {
    return this.http.put(`${this.coreService.CORE_API()}lesson/plan/activate/${lessonplanid}`, {}, this.coreService.jsonhttpOptions);
  }

  deactivateplan(lessonplanid: string) {
    return this.http.put(`${this.coreService.CORE_API()}lesson/plan/deactivate/${lessonplanid}`, {}, this.coreService.jsonhttpOptions);
  }

  /** Saves the lesson's plan rows in this order: the list holds every row of the lesson once (switched-off ones too). */
  reorder(lessonid: string, lessonplanids: string[]) {
    return this.http.put(`${this.coreService.CORE_API()}lesson/plan/reorder/${lessonid}`, { lessonplanids }, this.coreService.jsonhttpOptions);
  }

  deleteplan(lessonplanid: string) {
    return this.http.delete(
      `${this.coreService.CORE_API()}lesson/plan/${lessonplanid}`,
      this.coreService.jsonhttpOptions
    );
  }

  addplan(lessonid: string, lessonplan: {
    "documentid": string;
    "lessonplanorder": number;
    "lessonplanname": string;
    "lessonplandescription": string
  }) {
    return this.http.post<{ data?: unknown }>(
      `${this.coreService.CORE_API()}lesson/plan/${lessonid}`,
      {
        ...lessonplan
      },
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) }
    );
  }


  /** One plan row as the admin reads it (its description is in it, which the lesson's content read does not carry). The caller shows a failure. */
  getplan(lessonid: string, lessonplanid: string) {
    return this.http.get<{ data?: { lessonid?: string; lessonplanname?: string; lessonplandescription?: string | null; documentid?: string | null } }>(
      `${this.coreService.CORE_API()}lesson/plan/${lessonid}/${lessonplanid}`,
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) },
    );
  }

  /** Puts a new file in a plan row. The route takes the row's whole name and description, so the caller sends the stored ones back. The caller shows every failure. */
  replacefile(lessonplanid: string, body: { lessonid: string; documentid: string; lessonplanname: string; lessonplandescription: string }) {
    return this.http.put<{ data?: unknown }>(`${this.coreService.CORE_API()}lesson/plan/${lessonplanid}`, body, {
      ...this.coreService.jsonhttpOptions,
      context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true),
    });
  }


}
