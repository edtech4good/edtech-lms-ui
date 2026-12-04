import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgxPermissionsModule } from 'ngx-permissions';
import { Subscription } from 'rxjs';
import { FAILURES_SHOWN_BY_CALLER } from 'src/app/interceptors/error-context';
import { CurriculumService } from 'src/app/services/curriculum.service';
import { PublicationPillComponent } from 'src/app/shared/publication/publication-pill.component';
import { pillDate, pillOf } from 'src/app/shared/publication/publication.model';
import { ShellCrumbOverrideService } from '../../shell/shell-crumb-override.service';
import { CurriculumTreeComponent } from './curriculum-tree.component';
import {
  ApiCurriculum,
  TreeNode,
  activationRoute,
  buildTree,
  childSummary,
  initialsOf,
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
  imports: [RouterLink, NgxPermissionsModule, CurriculumTreeComponent, PublicationPillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './curriculum-workspace.component.html',
  styleUrl: './curriculum-workspace.component.less',
})
export class CurriculumWorkspaceComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(CurriculumService);
  private readonly crumbs = inject(ShellCrumbOverrideService);

  readonly state = signal<'loading' | 'ready' | 'notfound' | 'failed'>('loading');
  readonly curriculum = signal<ApiCurriculum | null>(null);
  private current = '';
  private read: Subscription | null = null;

  readonly labels = computed(() => tierLabels(this.curriculum()?.labels));
  readonly root = computed<TreeNode | null>(() => {
    const c = this.curriculum();
    return c === null ? null : buildTree(c);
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

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.read?.unsubscribe();
      this.crumbs.clear(this);
    });
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => this.load(params.get('curriculumid') ?? ''));
  }

  load(id: string = this.current): void {
    this.current = id;
    this.read?.unsubscribe();
    this.state.set('loading');
    this.curriculum.set(null);
    this.crumbs.clear(this);
    this.read = this.service.curriculumtree(id, new HttpContext().set(FAILURES_SHOWN_BY_CALLER, true)).subscribe({
      next: (res: unknown) => {
        const list = (res as { data?: ApiCurriculum[] } | null)?.data;
        const found = Array.isArray(list) ? list.find((c) => c.curriculumid === id) : undefined;
        if (!found) {
          this.state.set('notfound');
          return;
        }
        this.curriculum.set(found);
        this.crumbs.set(this, [
          { label: 'Content' },
          { label: 'Curricula', link: '/curriculum/index' },
          { label: found.curriculumname },
        ]);
        this.state.set('ready');
      },
      error: (error: HttpErrorResponse) => this.state.set(error.status === 400 || error.status === 404 ? 'notfound' : 'failed'),
    });
  }

  readonly errorText = computed(() => (this.state() === 'notfound' ? NOT_FOUND_TEXT : LOAD_FAILED_TEXT));

  openNode(node: TreeNode): void {
    const target = activationRoute(node);
    if (target) void this.router.navigate(target);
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
