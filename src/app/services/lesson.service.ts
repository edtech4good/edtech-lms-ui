import { HttpClient, HttpContext } from '@angular/common/http';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { Injectable } from '@angular/core';
import { IPaging } from 'src/app/models/IPaging';
import { CoreService } from 'src/app/services/core.service';

@Injectable({
  providedIn: 'root'
})
export class LessonService {

  constructor(
    private readonly http: HttpClient,
    private readonly coreService: CoreService,
  ) { }
  getall(paging: IPaging) {
    return this.http.post(
      `${this.coreService.CORE_API()}lesson`, paging,
      this.coreService.jsonhttpOptions
    );
  }

  delete(lessonid: string) {
    return this.http.delete(
      `${this.coreService.CORE_API()}lesson/${lessonid}`,
      this.coreService.jsonhttpOptions
    );
  }

  activate(lessonid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/activate/${lessonid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  deactivate(lessonid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/deactivate/${lessonid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  /** Saves a module's lessons in this order: the list holds every lesson that is not deleted, once each. A refusal is the interceptor's one notice. */
  reorder(levelid: string, lessonids: string[]) {
    return this.http.put(`${this.coreService.CORE_API()}lesson/reorder/${levelid}`, { lessonids }, this.coreService.jsonhttpOptions);
  }

  /** Changes only the fields named (PATCH). A refusal is the interceptor's one notice (a taken name, 409, is worded by the caller). */
  patch(lessonid: string, body: Record<string, unknown>) {
    return this.http.patch(`${this.coreService.CORE_API()}lesson/${lessonid}`, body, this.coreService.jsonhttpOptions);
  }

  /** The lesson with its learning, practice, quiz and teacher plan rows, in one read. The caller says every failure. */
  content(lessonid: string) {
    return this.http.get<{ data?: unknown }>(`${this.coreService.CORE_API()}lesson/content/${lessonid}`, {
      ...this.coreService.jsonhttpOptions,
      context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true),
    });
  }

  /** One lesson, read for the old Lesson address to find the module it is in. The caller says every failure, so the interceptor stays quiet. */
  lookup(lessonid: string) {
    return this.http.get<{ data?: { levelid?: string } }>(`${this.coreService.CORE_API()}lesson/${lessonid}`, {
      ...this.coreService.jsonhttpOptions,
      context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true),
    });
  }

  update(lesson: any) {
    return this.http.put(
      `${this.coreService.CORE_API()}lesson/${lesson.lessonid}`, {
      lessonname: lesson.lessonname,
      lessondescription: lesson.lessondescription,
      levelid: lesson.levelid,
      lessonorder: lesson.lessonorder,
      total_points: lesson.total_points,
      passing_points: lesson.passing_points
    },
      this.coreService.jsonhttpOptions
    );
  }
  create(lessonname: string, lessondescription: string | undefined, levelid: string, lessonorder: number, total_points?: number, passing_points?: number) {
    return this.http.post(
      `${this.coreService.CORE_API()}lesson/create`, {
      lessonname,
      lessondescription,
      levelid,
      lessonorder,
      total_points,
      passing_points
    },
      this.coreService.jsonhttpOptions
    );
  }
  get(lessonid: string) {
    return this.http.get(
      `${this.coreService.CORE_API()}lesson/${lessonid}`,
      this.coreService.jsonhttpOptions
    );
  }

  getAllLessons(lessonname: string = '', levelid: string = '') {
    return this.http.get(
      `${this.coreService.CORE_API()}lesson/all?levelid=${levelid}&lessonname=${lessonname}`,
      this.coreService.jsonhttpOptions
    );
  }

}
