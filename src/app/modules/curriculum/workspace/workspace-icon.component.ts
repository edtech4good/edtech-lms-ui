import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SHELL_ICONS } from '../../shell/shell-icons';

/** Paths the workspace needs beyond the shell's set, drawn on the same 24 grid (from CurriculumTree.dc.html). */
const EXTRA = {
  published: 'M20 6 9 17l-5-5',
  changed: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  never: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  hidden:
    'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  collapseAll: 'M7 20l5-5 5 5M7 4l5 5 5-5',
  close: 'M18 6 6 18M6 6l12 12',
  panelHide: 'M3 3h18v18H3zM15 3v18M8 10l2 2-2 2',
  panelShow: 'M3 3h18v18H3zM15 3v18M10 10l-2 2 2 2',
  caretRight: 'M9 6l6 6-6 6',
  caretDown: 'M6 9l6 6 6-6',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  play: 'M5 3l14 9-14 9z',
  pencil: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  checkSquare: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  doc: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
} as const;

export type WorkspaceIconName = keyof typeof EXTRA | keyof typeof SHELL_ICONS;

/**
 * One inline icon. Decorative by default (the words are next to it); give `label` when the icon alone carries a meaning
 * (a state, "Hidden from learners") and it becomes an image with that name.
 */
@Component({
  selector: 'app-ws-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg
    [attr.width]="size()"
    [attr.height]="size()"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    [attr.stroke-width]="stroke()"
    stroke-linecap="round"
    stroke-linejoin="round"
    [attr.stroke-dasharray]="dash()"
    [attr.role]="label() ? 'img' : null"
    [attr.aria-label]="label() || null"
    [attr.aria-hidden]="label() ? null : 'true'"
    focusable="false"
  >
    <path [attr.d]="path()" />
  </svg>`,
  styles: [':host { display: inline-flex; flex-shrink: 0; line-height: 0; }'],
})
export class WorkspaceIconComponent {
  readonly name = input.required<WorkspaceIconName>();
  readonly size = input(16);
  readonly stroke = input(2);
  readonly dash = input<string | null>(null);
  readonly label = input('');
  readonly path = computed(() => {
    const n = this.name();
    return n in EXTRA ? EXTRA[n as keyof typeof EXTRA] : SHELL_ICONS[n as keyof typeof SHELL_ICONS];
  });
}
