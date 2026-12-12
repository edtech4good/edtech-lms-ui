import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { IPaging } from 'src/app/models/IPaging';
import { CoreService } from 'src/app/services/core.service';

@Injectable({
  providedIn: 'root'
})
export class LevelService {

  constructor(
    private readonly http: HttpClient,
    private readonly coreService: CoreService,
  ) { }
  getall(paging: IPaging) {
    return this.http.post(
      `${this.coreService.CORE_API()}level`, paging,
      this.coreService.jsonhttpOptions
    );
  }

  delete(levelid: string) {
    return this.http.delete(
      `${this.coreService.CORE_API()}level/${levelid}`,
      this.coreService.jsonhttpOptions
    );
  }

  /**
   * Switch a module on or off. The workspace says every failure itself, so these two calls opt out of the interceptor's
   * notices and a refusal is one message, never two.
   */
  activate(levelid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}level/activate/${levelid}`,
      {},
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) }
    );
  }

  deactivate(levelid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}level/deactivate/${levelid}`,
      {},
      { ...this.coreService.jsonhttpOptions, context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true) }
    );
  }

  /** Whether the module has an image, and when it last changed. The card says so itself if the read fails. */
  imageStatus(levelid: string) {
    return this.http.get(`${this.coreService.CORE_API()}level/${levelid}/image`, {
      ...this.coreService.jsonhttpOptions,
      context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true),
    });
  }

  /** Stores the module's image: one JPEG, as the `file` part. A refusal is the interceptor's one notice. */
  uploadImage(levelid: string, jpeg: Blob) {
    const body = new FormData();
    body.append('file', jpeg, 'image.jpg');
    return this.http.post(`${this.coreService.CORE_API()}level/${levelid}/image`, body);
  }

  /** Removes the module's image. A refusal is the interceptor's one notice. */
  deleteImage(levelid: string) {
    return this.http.delete(`${this.coreService.CORE_API()}level/${levelid}/image`, this.coreService.jsonhttpOptions);
  }

  /** Changes only the fields named (PATCH). A refusal is the interceptor's one notice, so the caller adds none. */
  patch(levelid: string, body: Record<string, unknown>) {
    return this.http.patch(`${this.coreService.CORE_API()}level/${levelid}`, body, this.coreService.jsonhttpOptions);
  }

  /** Saves a grade's modules in this order: the list holds every module that is not deleted, once each. A refusal is the interceptor's one notice. */
  reorder(gradeid: string, levelids: string[]) {
    return this.http.put(`${this.coreService.CORE_API()}level/reorder/${gradeid}`, { levelids }, this.coreService.jsonhttpOptions);
  }

  update(level: any) {
    return this.http.put(
      `${this.coreService.CORE_API()}level/${level.levelid}`, {
      levelname: level.levelname,
      leveldescription: level.leveldescription,
      gradeid: level.gradeid,
      levelorder: level.levelorder,
      quiz_points: level.quiz_points,
      passing_points: level.passing_points
    },
      this.coreService.jsonhttpOptions
    );
  }
  create(levelname: string, leveldescription: string | undefined, gradeid: string, levelorder: number, quiz_points: number, passing_points: number) {
    return this.http.post(
      `${this.coreService.CORE_API()}level/create`, {
      levelname,
      leveldescription,
      gradeid,
      levelorder,
      quiz_points,
      passing_points
    },
      this.coreService.jsonhttpOptions
    );
  }
  get(levelid: string) {
    return this.http.get(
      `${this.coreService.CORE_API()}level/${levelid}`,
      this.coreService.jsonhttpOptions
    );
  }

  /** One module, read for the old Level address to find the grade it is in. The caller says every failure, so the interceptor stays quiet. */
  lookup(levelid: string) {
    return this.http.get<{ data?: { gradeid?: string } }>(`${this.coreService.CORE_API()}level/${levelid}`, {
      ...this.coreService.jsonhttpOptions,
      context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true),
    });
  }

  getAllLevels(levelname: string = '', gradeid: string = '') {
    return this.http.get(
      `${this.coreService.CORE_API()}level/all?gradeid=${gradeid}&level=${levelname}`,
      this.coreService.jsonhttpOptions
    );
  }

}
