import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { IPaging } from 'src/app/models/IPaging';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { CoreService } from 'src/app/services/core.service';

/** What `GET grade/curriculum/:curriculumid` answers (only what the learner forms read). */
export interface GradesOfCurriculum {
  error?: boolean;
  data?: Array<{ gradeid: string; gradename: string; gradeorder?: number; curriculumid?: string }>;
}

@Injectable({
  providedIn: 'root'
})
export class GradeService {

  constructor(
    private readonly http: HttpClient,
    private readonly coreService: CoreService,
  ) { }
  getall(paging: IPaging) {
    return this.http.post(
      `${this.coreService.CORE_API()}grade`, paging,
      this.coreService.jsonhttpOptions
    );
  }

  /** The grades of one curriculum, as the learner forms offer them. The form says every failure itself, so the interceptor stays quiet. */
  getByCurriculum(curriculumid: string) {
    return this.http.get<GradesOfCurriculum>(`${this.coreService.CORE_API()}grade/curriculum/${curriculumid}`, {
      ...this.coreService.jsonhttpOptions,
      context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true),
    });
  }

  delete(gradeid: string) {
    return this.http.delete(
      `${this.coreService.CORE_API()}grade/${gradeid}`,
      this.coreService.jsonhttpOptions
    );
  }

  activate(gradeid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}grade/activate/${gradeid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  deactivate(gradeid: string) {
    return this.http.put(
      `${this.coreService.CORE_API()}grade/deactivate/${gradeid}`,
      {},
      this.coreService.jsonhttpOptions
    );
  }

  /** Changes only the fields named (PATCH). A refusal is the interceptor's one notice, so the caller adds none. */
  patch(gradeid: string, body: Record<string, unknown>) {
    return this.http.patch(`${this.coreService.CORE_API()}grade/${gradeid}`, body, this.coreService.jsonhttpOptions);
  }

  /** Saves the curriculum's grades in this order: the list holds every grade that is not deleted, once each. A refusal is the interceptor's one notice. */
  reorder(curriculumid: string, gradeids: string[]) {
    return this.http.put(`${this.coreService.CORE_API()}grade/reorder/${curriculumid}`, { gradeids }, this.coreService.jsonhttpOptions);
  }

  update(grade: any) {
    return this.http.put(
      `${this.coreService.CORE_API()}grade/${grade.gradeid}`, {
      gradename: grade.gradename,
      gradedescription: grade.gradedescription,
      curriculumid: grade.curriculumid,
      gradeorder: grade.gradeorder,
      passing_points: grade.passing_points
    },
      this.coreService.jsonhttpOptions
    );
  }
  create(gradename: string, gradedescription: string | undefined, curriculumid: string, gradeorder: number, passing_points: number) {
    return this.http.post(
      `${this.coreService.CORE_API()}grade/create`, {
      gradename,
      gradedescription,
      curriculumid,
      gradeorder,
      passing_points
    },
      this.coreService.jsonhttpOptions
    );
  }
  get(gradeid: string) {
    return this.http.get(
      `${this.coreService.CORE_API()}grade/${gradeid}`,
      this.coreService.jsonhttpOptions
    );
  }

  /** One grade, read for the old Grade address to find the curriculum it is in. The caller says every failure, so the interceptor stays quiet. */
  lookup(gradeid: string) {
    return this.http.get<{ data?: { curriculumid?: string } }>(`${this.coreService.CORE_API()}grade/${gradeid}`, {
      ...this.coreService.jsonhttpOptions,
      context: new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true),
    });
  }

  getAllGrades(grade: string = '', curid: string = '', studentid: string = '', standardid: string = '', schoolname: string = '') {
    return this.http.get(
      `${this.coreService.CORE_API()}grade/all?grade=${grade}&curid=${curid}&studentid=${studentid}&standardid=${standardid}&schoolname=${schoolname}`,
      this.coreService.jsonhttpOptions
    );
  }

}
