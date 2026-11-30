import { Component, inject } from '@angular/core';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { NzTableQueryParams } from 'ng-zorro-antd/table';
import { firstValueFrom } from 'rxjs';
import { first } from 'rxjs/operators';
import { IFilter, IPaging } from 'src/app/models/IPaging';
import { LevelService } from 'src/app/services/level.service';
import { organisationOf, withOrganisationFilter } from 'src/app/shared/owner/owner-view';
import { OwnerViewService } from 'src/app/shared/owner/owner-view.service';
import { ModuleRow, SwitchDirection, confirmText, directionOf, failureText, isOnlyModuleOn, onlyOnReason, successText } from './module-switch';

@Component({
    selector: 'app-level-index',
    templateUrl: './level-index.component.html',
    styleUrls: ['./level-index.component.less'],
    standalone: false
})
export class LevelIndexComponent {
  readonly owner = inject(OwnerViewService);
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
  data: Array<any> = [];
  pageSize = 100;
  pageIndex = 1;
  filter: Array<IFilter> = [];
  visible = false;
  /** Reads the page; resolves when the answer (or its failure) is in, so a caller can act on the new rows. */
  async loadDataFromServer(paging: IPaging): Promise<void> {
    this.dataloading = true;
    this.pageIndex = paging.pageindex || 1;
    this.filter = paging.filter || [];
    this.pageSize = paging.pagesize || 100;
    await new Promise<void>((resolve) => {
      this.levelService
        .getall(paging)
        .pipe(first())
        .subscribe(
          (tempdata: any) => {
            this.total = tempdata.data.total;
            this.data = tempdata.data.data;
            resolve();
          },
          (error) => {
            if (error) {
              this.dataloading = false;
            }
            resolve();
          },
          () => {
            setTimeout(() => {
              this.dataloading = false;
            }, 400);
          }
        );
    });
  }

  async onQueryParamsChange(params: NzTableQueryParams) {
    const { pageSize, pageIndex, filter } = params;
    await this.loadDataFromServer({
      filter: this.filter,
      pageindex: pageIndex,
      pagesize: pageSize
    });
  }

  deletetag = async (levelid: string) => {
    await this.levelService.delete(levelid).pipe(first()).toPromise();
    this.loadDataFromServer({
      filter: [...this.filter],
      pageindex: this.pageIndex,
      pagesize: this.pageSize
    })
    this.notification.create("success", 'Success', "Level deleted sucessfully");
  }

  /** The modules whose switch is waiting for the API: a second click on one of them does nothing. */
  readonly switching = new Set<string>();

  trackByLevel = (_: number, row: { levelid: string }): string => row.levelid;

  /** The list as it stands, for the one question that needs the other rows: is this the only module of its grade that is on? */
  isOnlyOn = (row: ModuleRow): boolean =>
    isOnlyModuleOn(row, {
      rows: this.data,
      pageIndex: this.pageIndex,
      pageSize: this.pageSize,
      total: this.total,
      searching: this.filter.some((f) => f.key === 'levelname' && !!f.value),
    });

  readonly switchConfirm = confirmText;
  readonly switchDirection = directionOf;
  readonly onlyOnReason = onlyOnReason;

  /**
   * Switch one module on or off. The API's 200 reloads the list (the Status tag and the points come from it), then says so;
   * any failure is said as the API worded it, stays until it is closed, and leaves the row as it was. Either way focus goes back
   * to the row's switch button.
   */
  switchModule = async (row: ModuleRow): Promise<void> => {
    if (this.switching.has(row.levelid)) return;
    const direction: SwitchDirection = directionOf(row);
    this.switching.add(row.levelid);
    try {
      await firstValueFrom(direction === 'off' ? this.levelService.deactivate(row.levelid) : this.levelService.activate(row.levelid));
    } catch (error) {
      this.notification.create('error', 'Error', failureText(error), { nzDuration: 0 });
      this.switching.delete(row.levelid);
      this.focusSwitch(row.levelid);
      return;
    }
    this.notification.create('success', 'Success', successText(row, direction));
    try {
      await this.loadDataFromServer({ filter: [...this.filter], pageindex: this.pageIndex, pagesize: this.pageSize });
    } finally {
      this.switching.delete(row.levelid);
      this.focusSwitch(row.levelid);
    }
  };

  private focusSwitch(levelid: string): void {
    setTimeout(() => document.getElementById(`level-switch-${levelid}`)?.focus(), 0);
  }

  constructor(
    private levelService: LevelService,
    private readonly notification: NzNotificationService,
  ) { }

  async search() {
    this.visible = false;
    if (this.searchValue.length > 0) {
      await this.loadDataFromServer({
        filter: [...this.filter.filter(x => x.key !== "levelname"), ...[{ key: "levelname", value: this.searchValue }]],
        pageindex: this.pageIndex,
        pagesize: this.pageSize
      });
    } else {
      await this.loadDataFromServer({
        filter: this.filter.filter(x => x.key !== "levelname"),
        pageindex: this.pageIndex,
        pagesize: this.pageSize
      });
    }

  }

  reset(): void {
    this.searchValue = '';
    this.search();
  }


}
