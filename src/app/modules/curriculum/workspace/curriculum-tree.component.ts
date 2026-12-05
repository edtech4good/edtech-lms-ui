import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import {
  NodeState,
  TreeKey,
  TreeNode,
  TierLabels,
  ViewRow,
  allExpandable,
  collapseAll,
  initialsOf,
  keyMove,
  nodeMeta,
  nodeName,
  stateWords,
  visibleRows,
  withAddRows,
} from './curriculum-tree-logic';
import { CurriculumAddRowComponent } from './curriculum-add-row.component';
import { WorkspaceIconComponent } from './workspace-icon.component';

/** localStorage key: whether the structure panel is open ("open" or "closed"). */
export const TREE_PANEL_KEY = 'lms.admin.curriculumWorkspace.treePanel';

const KEYS = new Set<string>(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter']);

export function readPanelOpen(): boolean {
  try {
    return localStorage.getItem(TREE_PANEL_KEY) !== 'closed';
  } catch {
    return true;
  }
}
function writePanelOpen(open: boolean): void {
  try {
    localStorage.setItem(TREE_PANEL_KEY, open ? 'open' : 'closed');
  } catch {
    /* storage unavailable: the choice lasts until the page is left */
  }
}

/**
 * The curriculum's structure beside the editor: curriculum, grades (unless hidden), levels, lessons and module quiz rows.
 * Read-only in this slice. The rules are in curriculum-tree-logic.ts; this draws them and passes keys and clicks to them.
 * A flat list of rows with `aria-level`, as the WAI-ARIA tree pattern allows, with one tab stop (roving tabindex).
 */
@Component({
  selector: 'app-curriculum-tree',
  standalone: true,
  imports: [NgTemplateOutlet, WorkspaceIconComponent, CurriculumAddRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './curriculum-tree.component.html',
  styleUrl: './curriculum-tree.component.less',
  host: { '[class.closed]': '!open()' },
})
export class CurriculumTreeComponent {
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly root = input.required<TreeNode>();
  readonly labels = input.required<TierLabels>();
  /** The node that is selected. */
  readonly selectedKey = input.required<string>();
  /** A node was activated (click or Enter): the page selects it, or opens its own screen for a lesson or quiz row. */
  readonly activate = output<TreeNode>();
  /** Parent key → the words of its "+ Add" row; a parent that is not here has none (no permission, or nothing to add). */
  readonly adders = input<ReadonlyMap<string, string>>(new Map());
  /** The "+ Add" row that is open as a name field: the parent it adds under and the field's label; null when none is. */
  readonly addForm = input<{ parentKey: string; label: string } | null>(null);
  readonly addBusy = input(false);
  /** The tree is being read again: an "+ Add" row does nothing until it has answered. */
  readonly addLocked = input(false);
  /** An "+ Add" row was activated (click or Enter). */
  readonly addOpen = output<string>();
  readonly addSubmit = output<string>();
  readonly addCancel = output<void>();

  readonly open = signal(readPanelOpen());
  readonly filter = signal('');
  /** Keys of the expanded rows; null until the user changes it, meaning every row is expanded. */
  private readonly expandedOverride = signal<Set<string> | null>(null);
  /** The tree with its "+ Add" rows in; they are rows like the others and drop out while a filter is applied. */
  private readonly shown = computed(() => withAddRows(this.root(), this.adders()));
  readonly expanded = computed(() => this.expandedOverride() ?? allExpandable(this.shown()));
  readonly rows = computed(() => visibleRows(this.shown(), this.expanded(), this.filter(), this.labels()));
  readonly noMatches = computed(() => this.filter().trim() !== '' && this.rows().length === 0);
  /** The row that last had focus: it keeps the tab stop. */
  protected readonly focusKey = signal<string | null>(null);
  /** The row with the tab stop: the one last focused, else the selected one, else the first. */
  readonly stop = computed(() => {
    const rows = this.rows();
    const want = this.focusKey() ?? this.selectedKey();
    return rows.some((r) => r.node.key === want) ? want : (rows[0]?.node.key ?? '');
  });

  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  readonly nameOf = (row: ViewRow) => nodeName(row.node, this.labels());
  readonly metaOf = (row: ViewRow) => nodeMeta(row.node);
  readonly tileOf = (row: ViewRow) => (row.node.tier === 'curriculum' ? initialsOf(row.node.name) : row.node.tier === 'quiz' ? 'Q' : String(row.node.position));
  readonly words = (s: NodeState) => stateWords(s);

  /** Opening or closing destroys the button that was focused, so focus goes to the other one. */
  setOpen(open: boolean): void {
    this.open.set(open);
    writePanelOpen(open);
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(open ? '[data-testid="tree-hide"]' : '[data-testid="tree-show"]')?.focus(),
      { injector: this.injector },
    );
  }

  onFilter(value: string): void {
    this.filter.set(value);
    if (value.trim() !== '' && this.addForm()) this.addCancel.emit();
  }
  clearFilter(): void {
    this.filter.set('');
  }
  collapseEverything(): void {
    this.expandedOverride.set(collapseAll(this.shown()));
    this.focusKey.set(this.root().key);
  }

  toggle(row: ViewRow, event: Event): void {
    event.stopPropagation();
    if (!row.hasChildren || !row.toggleable) return;
    const next = new Set(this.expanded());
    if (row.expanded) next.delete(row.node.key);
    else next.add(row.node.key);
    this.expandedOverride.set(next);
  }

  onRowClick(row: ViewRow): void {
    this.focusKey.set(row.node.key);
    this.activateNode(row.node);
  }

  onKeydown(event: KeyboardEvent): void {
    if (!KEYS.has(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const rows = this.rows();
    const from = this.stop();
    event.preventDefault();
    const result = keyMove(rows, from, event.key as TreeKey, this.expanded());
    this.expandedOverride.set(result.expanded);
    this.focusKey.set(result.focus);
    if (result.activate) {
      const node = rows.find((r) => r.node.key === result.focus)?.node;
      if (node) this.activateNode(node);
      // an "+ Add" row turns into a name field that takes focus itself
      if (node?.tier === 'add') return;
    }
    afterNextRender(() => this.focusRow(result.focus), { injector: this.injector });
  }

  /** Puts focus on the row with this key, if it is drawn. */
  focusRow(key: string): void {
    const el = this.list()?.nativeElement;
    el?.querySelectorAll<HTMLElement>('[role="treeitem"]').forEach((row) => {
      if (row.dataset['key'] !== key) return;
      // the open name field takes focus itself: the wrapper row never holds it
      const field = row.classList.contains('add-form') ? row.querySelector<HTMLElement>('input') : null;
      (field ?? row).focus();
    });
  }

  private activateNode(node: TreeNode): void {
    if (node.tier === 'add') {
      if (this.addLocked()) return;
      this.addOpen.emit(node.parentKey ?? '');
      return;
    }
    this.activate.emit(node);
  }
}
