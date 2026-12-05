import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgxPermissionsModule } from 'ngx-permissions';
import { Subscription } from 'rxjs';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { CurriculumService } from 'src/app/services/curriculum.service';
import { OwnedByComponent } from 'src/app/shared/owner/owned-by.component';
import { PublishDrawerComponent } from 'src/app/shared/publication/publish-drawer.component';
import { PublicationOverview } from 'src/app/shared/publication/publication.model';
import { PublicationPillComponent } from 'src/app/shared/publication/publication-pill.component';
import { pillDate, pillOf } from 'src/app/shared/publication/publication.model';
import { ShellCrumbOverrideService } from '../../shell/shell-crumb-override.service';
import { CurriculumNodeCardComponent } from './curriculum-node-card.component';
import { NODE_PARAM, breadcrumbFor, isSelectable, paramFor, findNode, resolveSelection } from './curriculum-node-logic';
import { CurriculumSettingsCardComponent } from './curriculum-settings-card.component';
import { WorkspaceIconComponent } from './workspace-icon.component';
import {
  PUBLISH_BLOCKED_REASON,
  changesWaiting,
  changesWaitingText,
  createRouteFor,
  emptyBody,
  isEmptyTree,
  publishReady,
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
  imports: [RouterLink, NgxPermissionsModule, CurriculumTreeComponent, PublicationPillComponent, PublishDrawerComponent, OwnedByComponent, CurriculumSettingsCardComponent, CurriculumNodeCardComponent, WorkspaceIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './curriculum-workspace.component.html',
  styleUrl: './curriculum-workspace.component.less',
})
export class CurriculumWorkspaceComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(CurriculumService);
  private readonly crumbs = inject(ShellCrumbOverrideService);

  private readonly drawer = viewChild(PublishDrawerComponent);
  private readonly card = viewChild(CurriculumSettingsCardComponent);
  private readonly nodeCard = viewChild(CurriculumNodeCardComponent);
  private readonly injector = inject(Injector);
  /** "Open" on a child row was pressed: when the selection arrives, focus goes to that node's card heading. */
  private focusCardOnSelect = false;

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
  readonly addRoute = computed(() => createRouteFor(this.tierOnTop()));
  readonly addLabel = computed(() => `+ Add ${this.labels()[this.tierOnTop()].one.toLowerCase()}`);
  readonly emptyText = computed(() => emptyBody(this.labels(), this.tierOnTop()));
  readonly rootWord = computed(() => this.labels().curriculum.one.toLowerCase());

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.overviewRead?.unsubscribe();
      this.read?.unsubscribe();
      this.crumbs.clear(this);
    });
    effect(() => {
      this.selectedKey();
      untracked(() => {
        if (!this.focusCardOnSelect) return;
        this.focusCardOnSelect = false;
        afterNextRender(() => this.nodeCard()?.focusHeading(), { injector: this.injector });
      });
    });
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
    this.readTree(id, false);
  }

  /** Reads the tree and the overview again without leaving the page (after a save or a publish). */
  refresh(): void {
    this.refreshing.set(true);
    this.read?.unsubscribe();
    this.readTree(this.current, true);
  }

  private readTree(id: string, silent: boolean): void {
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
    this.focusCardOnSelect = true;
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
}
