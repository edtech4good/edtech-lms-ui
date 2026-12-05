import { A11yModule } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BLOCKED_ADVICE, DELETE_CONSEQUENCE, DELETE_WARNING, blockedCaption, blockedTitle, deleteBlockers, deleteQuestion } from './curriculum-add-logic';
import { NODE_PARAM, isSelectable } from './curriculum-node-logic';
import { TierLabels, TreeNode, activationRoute, nodeName } from './curriculum-tree-logic';

/**
 * The two dialogs of deleting a grade or a module. With children left (switched-off ones too) nothing is sent: the blocked dialog
 * lists what is in the way, each linking to it. Without any, the confirm dialog asks once, in plain words. Focus is trapped,
 * Escape closes; the card puts focus back on its Delete button.
 */
@Component({
  selector: 'app-curriculum-delete-dialog',
  standalone: true,
  imports: [A11yModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="scrim" (mousedown)="onScrim($event)" data-testid="delete-scrim">
      <div class="dialog" [attr.role]="blocked() ? 'dialog' : 'alertdialog'" aria-modal="true" aria-labelledby="delete-title" [attr.aria-describedby]="blocked() ? 'delete-advice' : 'delete-body'" cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (keydown)="onKey($event)" [attr.data-testid]="blocked() ? 'delete-blocked' : 'delete-confirm'">
        @if (blocked()) {
          <h2 id="delete-title" data-testid="delete-title">{{ blockedHeading() }}</h2>
          <p id="delete-advice" data-testid="delete-advice">{{ advice }}</p>
          <p class="caption" id="delete-caption" data-testid="delete-caption">{{ caption() }}</p>
          <ul class="list" aria-labelledby="delete-caption" data-testid="delete-blockers">
            @for (child of blockers(); track child.key) {
              <li>
                @if (selectable(child)) {
                  <a [routerLink]="[]" [queryParams]="paramOf(child)" (click)="chosen.emit(child)" data-testid="delete-blocker">{{ nameOf(child) }}</a>
                } @else {
                  <a [routerLink]="routeOf(child)" (click)="chosen.emit(child)" data-testid="delete-blocker">{{ nameOf(child) }}</a>
                }
              </li>
            }
          </ul>
          <div class="actions"><button type="button" class="btn" cdkFocusInitial (click)="closed.emit()" data-testid="delete-close">Close</button></div>
        } @else {
          <h2 id="delete-title" data-testid="delete-title">{{ question() }}</h2>
          <p id="delete-body" data-testid="delete-body">{{ consequenceText() }} {{ warning }}</p>
          <div class="actions">
            <button type="button" class="btn" cdkFocusInitial [disabled]="busy()" (click)="closed.emit()" data-testid="delete-cancel">Cancel</button>
            <button type="button" class="btn danger" [disabled]="busy()" (click)="confirmed.emit()" data-testid="delete-ok">{{ busy() ? 'Deleting…' : 'Delete' }}</button>
          </div>
        }
      </div>
    </div>
  `,
  styles: [
    `
      :host { font-family: var(--font-body); color: var(--color-ink); }
      .scrim { position: fixed; inset: 0; z-index: 1000; background: rgba(30, 41, 59, 0.45); display: flex; align-items: center; justify-content: center; padding: 16px; overflow: auto; }
      .dialog { width: 480px; max-width: 100%; max-height: 100%; overflow: auto; box-sizing: border-box; background: #fff; border-radius: 24px; box-shadow: 0 24px 60px rgba(9, 16, 29, 0.24); padding: 24px 28px; display: flex; flex-direction: column; gap: 12px; }
      h2 { margin: 0; font: 700 20px/1.6 var(--font-body); overflow-wrap: anywhere; }
      p { margin: 0; font: 400 15px/1.75 var(--font-body); color: var(--color-text-2-dark); overflow-wrap: anywhere; }
      .caption { font: 600 13px/1.6 var(--font-body); color: #334155; }
      .list { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 4px; font: 500 14px/1.7 var(--font-body); overflow-wrap: anywhere; }
      .list a { color: var(--color-action); }
      .actions { display: flex; justify-content: flex-end; gap: 10px; }
      .btn { display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border: none; border-radius: 12px; background: #fff; color: var(--color-ink); font: 600 13px/1 var(--font-body); cursor: pointer; box-shadow: 0 3px 0 #cbd5e1, inset 0 0 0 1.5px var(--color-field-edge); }
      .btn.danger { background: #b42318; color: #fff; box-shadow: 0 3px 0 #7a1810; }
      .btn:disabled { opacity: 0.6; cursor: not-allowed; }
      .btn:focus-visible, a:focus-visible { outline: 2px solid var(--color-action); outline-offset: 2px; }
    `,
  ],
})
export class CurriculumDeleteDialogComponent {
  readonly node = input.required<TreeNode>();
  readonly labels = input.required<TierLabels>();
  readonly busy = input(false);
  /** What is lost, when it is not the grade's or module's usual sentence (a lesson takes its sections with it). */
  readonly consequence = input<string | null>(null);
  readonly closed = output<void>();
  readonly confirmed = output<void>();
  /** A blocker's link was pressed. */
  readonly chosen = output<TreeNode>();

  readonly blockers = computed(() => deleteBlockers(this.node()));
  readonly blocked = computed(() => this.blockers().length > 0);
  readonly blockedHeading = computed(() => blockedTitle(this.node()));
  readonly caption = computed(() => blockedCaption(this.node(), this.labels()));
  readonly question = computed(() => deleteQuestion(this.node().name));
  readonly advice = BLOCKED_ADVICE;
  readonly consequenceText = computed(() => this.consequence() ?? DELETE_CONSEQUENCE);
  readonly warning = DELETE_WARNING;

  selectable = isSelectable;
  paramOf = (n: TreeNode) => ({ [NODE_PARAM]: n.key });
  routeOf = (n: TreeNode) => activationRoute(n) ?? [];
  nameOf = (n: TreeNode) => nodeName(n, this.labels());

  onScrim(e: MouseEvent): void {
    if (e.target === e.currentTarget && !this.busy()) this.closed.emit();
  }
  onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!this.busy()) this.closed.emit();
    }
  }
}
