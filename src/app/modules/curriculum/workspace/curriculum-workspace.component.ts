import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgxPermissionsModule, NgxPermissionsService } from 'ngx-permissions';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { Subscription, firstValueFrom } from 'rxjs';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { CurriculumService } from 'src/app/services/curriculum.service';
import { GradeService } from 'src/app/services/grade.service';
import { LessonService } from 'src/app/services/lesson.service';
import { LevelService } from 'src/app/services/level.service';
import { OwnedByComponent } from 'src/app/shared/owner/owned-by.component';
import { PublishDrawerComponent } from 'src/app/shared/publication/publish-drawer.component';
import { PublicationOverview } from 'src/app/shared/publication/publication.model';
import { PublicationPillComponent } from 'src/app/shared/publication/publication-pill.component';
import { pillDate, pillOf } from 'src/app/shared/publication/publication.model';
import { ShellCrumbOverrideService } from '../../shell/shell-crumb-override.service';
import { CurriculumAddRowComponent } from './curriculum-add-row.component';
import { AddPlan, AddTier, addPlanFor, addRowsFor, addedText, createdId, nameLabel } from './curriculum-add-logic';
import { CurriculumNodeCardComponent } from './curriculum-node-card.component';
import { NODE_PARAM, breadcrumbFor, isSelectable, paramFor, findNode, resolveSelection } from './curriculum-node-logic';
import { CurriculumSettingsCardComponent } from './curriculum-settings-card.component';
import { WorkspaceIconComponent } from './workspace-icon.component';
import {
  PUBLISH_BLOCKED_REASON,
  changesWaiting,
  changesWaitingText,
  emptyBody,
  isEmptyTree,
  publishReady,
  conflictNotice,
  topTier,
} from './curriculum-settings-logic';
import { CurriculumTreeComponent } from './curriculum-tree.component';
import {
  ApiCurriculum,
  TreeNode,
  activationRoute,
  buildTree,
  childSummary,
  initialsOf,
  nodeMeta,
  nodeName,
  stateWords,
  tierLabels,
} from './curriculum-tree-logic';

/** Focus the card of whatever node is selected next. */
const ANY_NODE = '*';

/** A create answered without the id of the row it made, so the next call cannot be made. */
class AddAnswerError extends Error {}

/* A missing curriculum, or one of another organisation, is answered 400 (the tree read's validator); 404 is treated the same. */
export const NOT_FOUND_TEXT = 'This curriculum was not found. It may have been deleted, or it may belong to another organisation.';
export const LOAD_FAILED_TEXT = 'The curriculum could not be loaded. Check the connection and try again.';

/**
 * The Curricula workspace, first half: the frame, a read-only tree, the breadcrumb, the header and a read-only middle. The
 * rules for the tree are in curriculum-tree-logic.ts. The read of the tree is made with FAILURES_SHOWN_BY_CALLER, so a failure
 * is the in-page message below and never also a notice.
 */
@Component({
  selector: 'app-curriculum-workspace',
  standalone: true,
  imports: [RouterLink, NgxPermissionsModule, CurriculumTreeComponent, PublicationPillComponent, PublishDrawerComponent, OwnedByComponent, CurriculumSettingsCardComponent, CurriculumNodeCardComponent, WorkspaceIconComponent, CurriculumAddRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './curriculum-workspace.component.html',
  styleUrl: './curriculum-workspace.component.less',
})
export class CurriculumWorkspaceComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(CurriculumService);
  private readonly crumbs = inject(ShellCrumbOverrideService);
  private readonly grades = inject(GradeService);
  private readonly levels = inject(LevelService);
  private readonly lessons = inject(LessonService);
  private readonly notification = inject(NzNotificationService);
  private readonly permissions = inject(NgxPermissionsService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly tree = viewChild(CurriculumTreeComponent);

  private readonly drawer = viewChild(PublishDrawerComponent);
  private readonly card = viewChild(CurriculumSettingsCardComponent);
  private readonly nodeCard = viewChild(CurriculumNodeCardComponent);
  private readonly injector = inject(Injector);
  /**
   * Where focus goes once the selection arrives: the key of the node whose card heading takes it, or ANY for whatever is selected
   * next. A new node is named by key: until the tree has been read again the key is unknown and the selection falls back to the
   * curriculum, and that passing change must not use the request up.
   */
  private focusCardOnSelect: string | null = null;

  /** `?node=`: which node is selected; absent means the curriculum. */
  private readonly nodeParam = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  /** The tree is being read again after a save or a switch: the node card stays read-only until it has answered. */
  readonly refreshing = signal(false);

  readonly state = signal<'loading' | 'ready' | 'notfound' | 'failed'>('loading');
  /** What a publish now would do; null until read, and when it could not be (the count is then left out). */
  readonly overview = signal<PublicationOverview | null>(null);
  private overviewRead: Subscription | null = null;
  readonly curriculum = signal<ApiCurriculum | null>(null);
  private current = '';
  private read: Subscription | null = null;

  readonly labels = computed(() => tierLabels(this.curriculum()?.labels));
  readonly root = computed<TreeNode | null>(() => {
    const c = this.curriculum();
    return c === null ? null : buildTree(c);
  });
  /** The selected node's key: an unknown or deleted `?node=` selects the curriculum. */
  readonly selectedKey = computed(() => {
    const r = this.root();
    return r === null ? '' : resolveSelection(r, this.nodeParam().get(NODE_PARAM));
  });
  readonly selected = computed<TreeNode | null>(() => {
    const r = this.root();
    return r === null ? null : findNode(r, this.selectedKey());
  });
  /** A grade or module is selected (not the curriculum). */
  readonly onNode = computed(() => {
    const n = this.selected();
    return n !== null && n.tier !== 'curriculum';
  });
  readonly nodeTile = computed(() => {
    const n = this.selected();
    return n === null ? '' : n.tier === 'curriculum' ? initialsOf(n.name) : String(n.position);
  });
  readonly nodeStateWords = computed(() => stateWords(this.selected()?.state ?? 'never'));
  /** What the selected node holds: a grade's modules, a module's lessons then its quiz row. */
  readonly kids = computed(() => this.selected()?.children ?? []);
  /** What the heading counts: a grade's modules, a module's lessons (its quiz row is listed but is not a lesson). */
  readonly kidsCount = computed(() => {
    const n = this.selected();
    return n !== null && n.tier === 'level' ? this.kids().filter((k) => k.tier === 'lesson').length : this.kids().length;
  });
  readonly kidsHeading = computed(() => {
    const n = this.selected();
    const labels = this.labels();
    if (n === null || n.tier === 'curriculum') return this.childrenHeading();
    return n.tier === 'grade' ? labels.level.other : labels.lesson.other;
  });
  readonly tile = computed(() => initialsOf(this.curriculum()?.curriculumname ?? ''));
  readonly pill = computed(() => {
    const c = this.curriculum();
    if (c === null) return null;
    return pillOf({ publicationstatus: c.publicationstatus ?? 'never', changedsincepublish: c.state === 'changed' });
  });
  readonly lastPublished = computed(() => pillDate(this.curriculum()?.publishedat));
  /** The curriculum's top-level children: grades, or levels when the single grade is hidden. */
  readonly children = computed(() => this.root()?.children ?? []);
  readonly childrenHeading = computed(() => {
    const first = this.children()[0];
    const labels = this.labels();
    if (first?.tier === 'level') return labels.level.other;
    return labels.grade.other;
  });

  readonly empty = computed(() => {
    const r = this.root();
    return r !== null && isEmptyTree(r);
  });
  readonly canPublish = computed(() => {
    const r = this.root();
    return r !== null && publishReady(r);
  });
  readonly blockedReason = PUBLISH_BLOCKED_REASON;
  /** Counted only for a curriculum that is published: for any other, everything is waiting and a number would mislead. */
  readonly waiting = computed(() => {
    if (this.curriculum()?.publicationstatus !== 'published') return null;
    const n = changesWaiting(this.overview());
    return n === null ? null : changesWaitingText(n);
  });
  /** A curriculum that was never published and holds nothing: the header adds that learners cannot see it yet. */
  readonly invisible = computed(() => this.empty() && (this.curriculum()?.publicationstatus ?? 'never') === 'never');
  readonly tierOnTop = computed(() => {
    const c = this.curriculum();
    return c === null ? 'grade' : topTier(c);
  });

  // ---- Add
  /** What the person may create (create_grade, create_level, create_lesson). */
  readonly canCreate = signal<Record<AddTier, boolean>>({ grade: false, level: false, lesson: false });
  /** The rows that get a "+ Add", by parent key, with their words. */
  readonly adders = computed<ReadonlyMap<string, string>>(() => {
    const r = this.root();
    return r === null ? new Map() : addRowsFor(r, this.tierOnTop(), this.canCreate(), this.labels());
  });
  /** The Add that is open as a name field, the parent it adds under and which control opened it. */
  readonly adding = signal<{ parentKey: string; origin: 'tree' | 'header' | 'empty' } | null>(null);
  readonly addBusy = signal(false);
  /** A grade made first for a module of a curriculum with none, whose module then failed: the retry reuses it. */
  private madeGradeId: string | null = null;
  private addTierOf(parentKey: string): AddTier | null {
    const r = this.root();
    const parent = r === null ? null : findNode(r, parentKey);
    return parent === null ? null : (addPlanFor(r as TreeNode, parent, this.tierOnTop(), this.madeGradeId)?.tier ?? null);
  }
  readonly addFormLabel = computed(() => {
    const a = this.adding();
    const tier = a === null ? null : this.addTierOf(a.parentKey);
    return tier === null ? '' : nameLabel(tier, this.labels());
  });
  readonly treeAddForm = computed(() => {
    const a = this.adding();
    return a !== null && a.origin === 'tree' ? { parentKey: a.parentKey, label: this.addFormLabel() } : null;
  });
  readonly addLabel = computed(() => this.adders().get(this.root()?.key ?? '') ?? '');
  readonly emptyText = computed(() => emptyBody(this.labels(), this.tierOnTop()));
  readonly rootWord = computed(() => this.labels().curriculum.one.toLowerCase());

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.overviewRead?.unsubscribe();
      this.read?.unsubscribe();
      this.crumbs.clear(this);
    });
    effect(() => {
      const key = this.selectedKey();
      untracked(() => {
        // an Add opened from the middle belongs to the node that was selected then
        const a = this.adding();
        if (a !== null && a.origin !== 'tree' && a.parentKey !== key) this.adding.set(null);
        const want = this.focusCardOnSelect;
        if (want === null || (want !== ANY_NODE && want !== key)) return;
        this.focusCardOnSelect = null;
        afterNextRender(() => (this.onNode() ? this.nodeCard()?.focusHeading() : this.card()?.focusCard()), { injector: this.injector });
      });
    });
    for (const tier of ['grade', 'level', 'lesson'] as const) {
      void this.permissions.hasPermission([`create_${tier}`]).then((ok) => this.canCreate.update((c) => ({ ...c, [tier]: ok })));
    }
    effect(() => {
      const c = this.curriculum();
      const r = this.root();
      const key = this.selectedKey();
      if (c === null || r === null) return;
      this.crumbs.set(
        this,
        breadcrumbFor(r, key).map((crumb) => {
          if (crumb.list) return { label: crumb.label, link: '/curriculum/index' };
          if (crumb.node === undefined) return { label: crumb.label };
          return { label: crumb.label, link: `/curriculum/workspace/${c.curriculumid}`, ...(crumb.node ? { queryParams: { [NODE_PARAM]: crumb.node } } : {}) };
        }),
      );
    });
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => this.load(params.get('curriculumid') ?? ''));
  }

  load(id: string = this.current): void {
    this.current = id;
    this.read?.unsubscribe();
    this.state.set('loading');
    this.curriculum.set(null);
    this.overview.set(null);
    this.crumbs.clear(this);
    this.focusCardOnSelect = null;
    this.adding.set(null);
    // a grade made by a failed try belongs to the curriculum it was made in
    this.madeGradeId = null;
    this.readTree(id, false);
  }

  /** Reads the tree and the overview again without leaving the page (after a save or a publish). */
  refresh(done?: () => void): void {
    this.refreshing.set(true);
    this.read?.unsubscribe();
    this.readTree(this.current, true, done);
  }

  private readTree(id: string, silent: boolean, done?: () => void): void {
    this.read = this.service.curriculumtree(id, new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true)).subscribe({
      next: (res: unknown) => {
        const list = (res as { data?: ApiCurriculum[] } | null)?.data;
        this.refreshing.set(false);
        const found = Array.isArray(list) ? list.find((c) => c.curriculumid === id) : undefined;
        if (!found) {
          this.state.set('notfound');
          return;
        }
        this.curriculum.set(found);
        this.state.set('ready');
        this.readOverview(id);
        done?.();
      },
      error: (error: HttpErrorResponse) => {
        this.refreshing.set(false);
        if (silent) return;
        this.state.set(error.status === 400 || error.status === 404 ? 'notfound' : 'failed');
      },
    });
  }

  private readOverview(id: string): void {
    this.overviewRead?.unsubscribe();
    // A failure leaves the count out and says nothing: the publish drawer words its own.
    this.overviewRead = this.service.publication(id, true).subscribe({
      next: (o) => this.overview.set(o),
      error: () => this.overview.set(null),
    });
  }

  openPublish(): void {
    const c = this.curriculum();
    if (c && this.canPublish()) this.drawer()?.show({ curriculumid: c.curriculumid, curriculumname: c.curriculumname });
  }

  onPublished(): void {
    this.refresh();
  }

  onMissing(): void {
    this.state.set('notfound');
  }

  focusSettings(): void {
    this.card()?.focusCard();
  }

  readonly errorText = computed(() => (this.state() === 'notfound' ? NOT_FOUND_TEXT : LOAD_FAILED_TEXT));

  /** The curriculum, a grade or a module is selected; a lesson or a quiz row opens its own screen. */
  openNode(node: TreeNode): void {
    const r = this.root();
    if (r !== null && isSelectable(node)) {
      void this.router.navigate([], { relativeTo: this.route, queryParams: { [NODE_PARAM]: paramFor(r, node.key) }, queryParamsHandling: 'merge' });
      return;
    }
    const target = activationRoute(node);
    if (target) void this.router.navigate(target);
  }

  /** What "Open" on a child row links to by query: a grade or module is selected in place. */
  /** Called by a child row's Open link that selects a node. */
  openedFromList(): void {
    this.focusCardOnSelect = ANY_NODE;
  }
  selectParam(node: TreeNode): { [NODE_PARAM]: string } {
    return { [NODE_PARAM]: node.key };
  }
  selectable(node: TreeNode): boolean {
    return isSelectable(node);
  }
  metaOf(node: TreeNode): string {
    return this.summaryOf(node) || nodeMeta(node);
  }
  tileOf(node: TreeNode): string {
    return node.tier === 'quiz' ? 'Q' : String(node.position);
  }

  routeOf(node: TreeNode): string[] {
    return activationRoute(node) ?? [];
  }
  nameOf(node: TreeNode): string {
    return nodeName(node, this.labels());
  }
  summaryOf(node: TreeNode): string {
    return childSummary(node, this.labels());
  }
  wordsOf(node: TreeNode): string {
    return stateWords(node.state);
  }

  // ---- Add: open, cancel, submit
  openAdd(parentKey: string, origin: 'tree' | 'header' | 'empty'): void {
    // the order of a new row comes from the tree: wait for a re-read to answer first
    if (this.addBusy() || this.refreshing()) return;
    this.adding.set({ parentKey, origin });
  }

  cancelAdd(): void {
    const a = this.adding();
    if (a === null || this.addBusy()) return;
    this.adding.set(null);
    const selector = a.origin === 'header' ? '[data-testid="add-header"]' : '[data-testid="empty-add"]';
    afterNextRender(
      () => {
        if (a.origin === 'tree') this.tree()?.focusRow(`add:${a.parentKey}`);
        else this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
      },
      { injector: this.injector },
    );
  }

  async submitAdd(name: string): Promise<void> {
    const a = this.adding();
    const r = this.root();
    if (a === null || r === null || this.addBusy() || this.refreshing()) return;
    const parent = findNode(r, a.parentKey);
    const plan = parent ? addPlanFor(r, parent, this.tierOnTop(), this.madeGradeId) : null;
    if (plan === null) return;
    this.addBusy.set(true);
    let step: AddTier = plan.tier;
    let id: string | null = null;
    try {
      id = await this.create(plan, name, (t) => (step = t));
    } catch (error) {
      this.addBusy.set(false);
      if (error instanceof AddAnswerError) {
        this.notification.create('error', 'Error', `The ${this.labels()[plan.tier].one.toLowerCase()} could not be added. Try again.`);
        // The grade exists though its id did not come back: read the tree again, so the curriculum's single grade is found as the
        // hidden grade and a retry puts the module in it rather than making a second grade.
        this.refresh();
        return;
      }
      // The interceptor says a 400 or 403 once; a taken name (409) it has no words for.
      const said = conflictNotice((error as HttpErrorResponse)?.status, (error as HttpErrorResponse)?.error, `That ${this.labels()[step].one.toLowerCase()} already exists.`);
      if (said) this.notification.create('error', 'Error', said);
      // The grade made first stays; the tree is read again so the next try finds it as the hidden grade.
      if (this.madeGradeId !== null && plan.gradeFirst) this.refresh();
      return;
    }
    this.madeGradeId = null;
    this.addBusy.set(false);
    this.adding.set(null);
    this.notification.create('success', 'Success', addedText(name));
    if (plan.tier === 'lesson') {
      const module = parent as TreeNode;
      if (this.selectedKey() !== module.key) void this.router.navigate([], { relativeTo: this.route, queryParams: { [NODE_PARAM]: module.key }, queryParamsHandling: 'merge' });
      this.refresh(() => id !== null && this.focusRowWhenDrawn(`[data-testid="child-row"][data-key="lesson:${id}"]`, 40));
      return;
    }
    if (id !== null) {
      this.focusCardOnSelect = `${plan.tier}:${id}`;
      void this.router.navigate([], { relativeTo: this.route, queryParams: { [NODE_PARAM]: `${plan.tier}:${id}` }, queryParamsHandling: 'merge' });
    }
    this.refresh();
  }

  /** The calls of one Add; `step` says which of the two (grade first, then module) a failure belongs to. */
  private async create(plan: AddPlan, name: string, step: (t: AddTier) => void): Promise<string | null> {
    if (plan.tier === 'grade') {
      return createdId(await firstValueFrom(this.grades.create(name, undefined, plan.curriculumId, plan.order, 0)), 'gradeid');
    }
    if (plan.tier === 'level') {
      let gradeId = plan.gradeId;
      if (plan.gradeFirst) {
        step('grade');
        gradeId = createdId(await firstValueFrom(this.grades.create(plan.gradeFirstName, undefined, plan.curriculumId, 1, 0)), 'gradeid');
        if (gradeId === null) throw new AddAnswerError();
        this.madeGradeId = gradeId;
        step('level');
      }
      return createdId(await firstValueFrom(this.levels.create(name, undefined, gradeId as string, plan.order, 100, 0)), 'levelid');
    }
    return createdId(await firstValueFrom(this.lessons.create(name, undefined, plan.levelId as string, plan.order)), 'lessonid');
  }

  /** Focuses the element once it is drawn (the re-read and the selection take a few frames). */
  private focusRowWhenDrawn(selector: string, tries: number): void {
    const el = this.host.nativeElement.querySelector<HTMLElement>(selector);
    if (el) {
      el.focus();
      return;
    }
    if (tries > 0) requestAnimationFrame(() => this.focusRowWhenDrawn(selector, tries - 1));
  }

  // ---- Delete
  /** A grade or module was deleted: its parent is selected, its heading focused, and the tree read again. */
  onDeleted(parentKey: string): void {
    const r = this.root();
    if (r === null) return;
    this.focusCardOnSelect = parentKey;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { [NODE_PARAM]: paramFor(r, parentKey) }, queryParamsHandling: 'merge' });
    this.refresh();
  }

  /** A link in the blocked-delete dialog: a grade or module is selected with focus on its card; a lesson opens its own screen. */
  onBlockerChosen(node: TreeNode): void {
    if (isSelectable(node)) this.focusCardOnSelect = ANY_NODE;
  }
}
