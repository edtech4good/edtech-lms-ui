import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, ViewChild, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { NzModalService } from 'ng-zorro-antd/modal';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { NzTableQueryParams } from 'ng-zorro-antd/table';
import { EmptyError, Subject, lastValueFrom } from 'rxjs';
import { first, takeUntil } from 'rxjs/operators';
import { IFilter, IPaging } from 'src/app/models/IPaging';
import { confirmDialog } from 'src/app/modules/organisation/confirm-dialog';
import { CurriculumService } from 'src/app/services/curriculum.service';
import { clearMapTreeCache } from 'src/app/services/list-cache';
import { organisationOf, withOrganisationFilter } from 'src/app/shared/owner/owner-view';
import { OwnerViewService } from 'src/app/shared/owner/owner-view.service';
import { DELETE_CURRICULUM_NOW } from '../workspace/curriculum-release-logic';
import { PublishDrawerComponent } from 'src/app/shared/publication/publish-drawer.component';
import { refusalText } from 'src/app/shared/publication/publication-errors';
import { Pill, PublicationOverview, pillOf, pushMessage, pushToast, refusalOf } from 'src/app/shared/publication/publication.model';

/** One row of the curriculum list endpoint: the fields this screen reads. */
export interface CurriculumRow {
  curriculumid: string;
  curriculumname: string;
  organisationid?: string | null;
  countryid: string[];
  subjectid: string;
}

/** What a row knows of its publication state: being read, read, or not readable (shown as a dash). */
export type RowState = { kind: 'loading' } | { kind: 'ready'; overview: PublicationOverview; pill: Pill } | { kind: 'failed' };

@Component({
    selector: 'app-curriculum-index',
    templateUrl: './curriculum-index.component.html',
    styleUrls: ['./curriculum-index.component.less'],
    standalone: false
})
export class CurriculumIndexComponent implements OnInit, OnDestroy {
  readonly owner = inject(OwnerViewService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  /** The new-curriculum form is open (the list's create action, or /curriculum/create which redirects here with ?new=1). */
  readonly showNew = signal(false);
  openNew(): void {
    this.showNew.set(true);
  }
  closeNew(): void {
    this.showNew.set(false);
  }
  ngOnInit(): void {
    if (this.route.snapshot.queryParamMap.get('new') === '1') {
      this.showNew.set(true);
      // the flag is spent: a reload does not open the form again
      void this.router.navigate([], { queryParams: { new: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }
  /** The organisation the platform view is narrowed to (null: all). */
  get organisationFilter(): string | null {
    return organisationOf(this.filter);
  }
  async onOwnerFilter(organisationid: string | null) {
    await this.loadDataFromServer({
      filter: withOrganisationFilter(this.filter, organisationid),
      pageindex: 1,
      pagesize: this.pageSize,
    });
  }

  dataloading = false;
  searchValue = '';
  total = 1;
  data: Array<CurriculumRow> = [];
  pageSize = 10;
  pageIndex = 1;
  filter: Array<IFilter> = [];
  visible = false;
  async loadDataFromServer(paging: IPaging) {
    this.dataloading = true;
    this.pageIndex = paging.pageindex || 1;
    this.filter = paging.filter || [];
    this.pageSize = paging.pagesize || 10;
    // const tempdata: any = await
    this.curriculumService
      .getall(paging)
      .pipe(first())
      .subscribe(
        (tempdata: any) => {
          this.total = tempdata.data.total;
          this.data = tempdata.data.data;
          void this.readStates(this.data);
        },
        (error) => {
          if(error) {
            this.dataloading = false;
          }
        },
        () => {
          setTimeout(() => {
            this.dataloading = false;
          }, 400);
        }
      )
    //   .toPromise();
    // this.total = tempdata.data.total;
    // this.data = tempdata.data.data;
  }

  async onQueryParamsChange(params: NzTableQueryParams) {
    const { pageSize, pageIndex, filter } = params;
    await this.loadDataFromServer({
      filter: this.filter,
      pageindex: pageIndex,
      pagesize: pageSize,
    });
  }

  // ---- Publication state ---------------------------------------------------------------------
  /** Each row's state, by curriculum id. The list endpoint carries none, so it is read once per row after the rows load. */
  states = new Map<string, RowState>();
  /** Curricula with a publish or retire running: their actions are disabled until it answers. */
  private readonly busy = new Set<string>();
  /** Which load the state reads belong to: a newer load abandons the older one's reads. */
  private statesRun = 0;
  /** Fires when a newer load starts: the read in flight is cancelled, so it neither toasts nor takes the server's time. */
  private readonly readsAbandoned = new Subject<void>();

  @ViewChild(PublishDrawerComponent) private drawer?: PublishDrawerComponent;

  /** The person left the list: the reads that are left are dropped, so none goes out (or toasts) on another screen. */
  ngOnDestroy(): void {
    this.destroyed = true;
    this.statesRun++;
    this.readsAbandoned.next();
  }
  /** The list is gone: a list answer that lands late starts no reads. */
  private destroyed = false;

  /** Opens the publish drawer for a row. */
  openPublish(row: CurriculumRow): void {
    this.drawer?.show({ curriculumid: row.curriculumid, curriculumname: row.curriculumname });
  }

  /** The drawer published the curriculum: its row reads its state again. */
  async onPublished(curriculumid: string): Promise<void> {
    this.busy.add(curriculumid);
    try {
      await this.refreshState(curriculumid);
    } finally {
      this.busy.delete(curriculumid);
    }
  }

  /** The drawer found the curriculum gone: the list is read again. */
  onMissing(): void {
    this.loadDataFromServer({ filter: [...this.filter], pageindex: this.pageIndex, pagesize: this.pageSize });
  }

  stateOf(curriculumid: string): RowState {
    return this.states.get(curriculumid) ?? { kind: 'loading' };
  }

  isBusy(curriculumid: string): boolean {
    return this.busy.has(curriculumid);
  }

  /**
   * Whether Retire is off for the row: while a call runs, and for a curriculum that was never published (learners never had
   * it: nothing to take away). A retired curriculum keeps it, because retiring again pushes again (the way to repeat a retire
   * whose push failed), and so does a row whose state could not be read.
   */
  retireDisabled(curriculumid: string): boolean {
    const state = this.stateOf(curriculumid);
    return this.isBusy(curriculumid) || (state.kind === 'ready' && state.overview.publicationstatus === 'never');
  }

  /**
   * Reads the overview of each row, one after the other. A row whose overview cannot be read shows a dash; the error
   * interceptor has already said why, once. After a failure other than a missing row the reads stop and the rest show a
   * dash too: a service that failed once would fail for the others, and the person would be toasted once per row.
   */
  private async readStates(rows: CurriculumRow[]): Promise<void> {
    if (this.destroyed) return;
    const run = ++this.statesRun;
    this.readsAbandoned.next();
    this.states = new Map(rows.map((r) => [r.curriculumid, { kind: 'loading' } as RowState]));
    let stopped = false;
    for (const row of rows) {
      if (run !== this.statesRun) return;
      if (stopped) {
        this.states.set(row.curriculumid, { kind: 'failed' });
        continue;
      }
      try {
        const overview = await lastValueFrom(this.curriculumService.publication(row.curriculumid).pipe(takeUntil(this.readsAbandoned)));
        if (run !== this.statesRun) return;
        this.states.set(row.curriculumid, { kind: 'ready', overview, pill: pillOf(overview) });
      } catch (e) {
        if (e instanceof EmptyError || run !== this.statesRun) return;
        this.states.set(row.curriculumid, { kind: 'failed' });
        if ((e as HttpErrorResponse).status !== 404) stopped = true;
      }
    }
  }

  /** Reads one row's overview again (after a publish or a retire). */
  async refreshState(curriculumid: string): Promise<void> {
    try {
      const overview = await lastValueFrom(this.curriculumService.publication(curriculumid));
      this.states.set(curriculumid, { kind: 'ready', overview, pill: pillOf(overview) });
    } catch {
      this.states.set(curriculumid, { kind: 'failed' });
    }
  }

  confirmRetire(row: CurriculumRow): void {
    confirmDialog(this.modal, {
      nzTitle: `Retire “${row.curriculumname}”?`,
      nzContent: 'Learners lose this curriculum at their next sync. Their progress is kept.',
      nzOkText: 'Retire',
      nzOkDanger: true,
      nzCancelText: 'Cancel',
      nzOnOk: () => this.retire(row),
    });
  }

  private async retire(row: CurriculumRow): Promise<void> {
    const id: string = row.curriculumid;
    this.busy.add(id);
    try {
      const answer = await lastValueFrom(this.curriculumService.retire(id));
      // The map keeps the tree, with each curriculum's state, in the session: what it holds is now old.
      clearMapTreeCache();
      const toast = pushToast(answer.push);
      this.notification.create(
        toast.type,
        toast.type === 'error' ? `Retired “${row.curriculumname}”, but the push failed` : 'Retired',
        pushMessage(answer.push) || `“${row.curriculumname}” was retired.`,
        { nzDuration: toast.duration }
      );
      await this.refreshState(id);
    } catch (e) {
      this.retireFailed(row, e as HttpErrorResponse);
    } finally {
      this.busy.delete(id);
    }
  }

  /**
   * The retire call is made with FAILURES_SHOWN_BY_CALLER, so the interceptor said nothing: every status is worded here,
   * in one toast. A curriculum that is gone is dropped from the list.
   */
  private retireFailed(row: CurriculumRow, error: HttpErrorResponse): void {
    const title = `Couldn't retire “${row.curriculumname}”`;
    const refusal = refusalOf(error.status, error.error);
    this.notification.error(title, refusalText(refusal, error));
    if (refusal.kind === 'missing') {
      this.loadDataFromServer({ filter: [...this.filter], pageindex: this.pageIndex, pagesize: this.pageSize });
    }
  }

  /** What the delete question says: a delete reaches learners at once, with no publish, and cannot be undone. */
  readonly deleteTitle = DELETE_CURRICULUM_NOW;

  deletetag = async (curriculumid: string) => {
    // The answer says how pushing the published set to the learner server went (`push`): a delete withdraws the
    // publication, so the learner server is told. A failed push does not undo the delete.
    const answer = await lastValueFrom(this.curriculumService.delete(curriculumid));
    // The map keeps the tree in the session: a deleted curriculum must not stay on it.
    clearMapTreeCache();
    this.loadDataFromServer({
      filter: [...this.filter],
      pageindex: this.pageIndex,
      pagesize: this.pageSize,
    });
    const push = answer.push;
    const toast = pushToast(push);
    this.notification.create(
      toast.type,
      toast.type === 'error' ? 'Curriculum deleted, but the push failed' : 'Curriculum deleted',
      // The API's sentence starts with the act ("Deleted. ..."), as publish and retire show it: the body, alone.
      pushMessage(push) || 'Curriculum deleted.',
      { nzDuration: toast.duration }
    );
  };

  constructor(
    private curriculumService: CurriculumService,
    private readonly notification: NzNotificationService,
    private readonly modal: NzModalService
  ) {}

  async search() {
    this.visible = false;
    if (this.searchValue.length > 0) {
      await this.loadDataFromServer({
        filter: [
          ...this.filter.filter((x) => x.key !== 'curriculumname'),
          ...[{ key: 'curriculumname', value: this.searchValue }],
        ],
        pageindex: this.pageIndex,
        pagesize: this.pageSize,
      });
    } else {
      await this.loadDataFromServer({
        filter: this.filter.filter((x) => x.key !== 'curriculumname'),
        pageindex: this.pageIndex,
        pagesize: this.pageSize,
      });
    }
  }

  reset(): void {
    this.searchValue = '';
    this.search();
  }
  cloudsync = () => {
    this.dataloading = true;
    this.curriculumService
      .cloudsync()
      .pipe(first())
      .subscribe(async (_res: any) => {
        this.notification.create(
          'success',
          'Success',
          `Content synced to cloud sucessfully`
        );
      },(error)=>{
        if(error){
          this.dataloading = false;
        }
      },()=>{
        this.dataloading = false;
      })
  }
}
