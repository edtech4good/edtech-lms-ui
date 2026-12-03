import { Injectable, signal } from '@angular/core';
import type { Crumb } from './shell-breadcrumb.component';

/**
 * A page whose breadcrumb cannot be read from its route config (the Curricula workspace, which names the curriculum it
 * shows) sets its own here and clears it when it goes. While one is set the shell's breadcrumb shows it instead of the
 * route's crumbs. `owner` is whoever set it: only the owner's `clear` takes effect, so a page that is replaced by another
 * one that has already set its own never wipes the newer crumbs.
 */
@Injectable({ providedIn: 'root' })
export class ShellCrumbOverrideService {
  readonly crumbs = signal<Crumb[] | null>(null);
  private owner: object | null = null;

  set(owner: object, crumbs: Crumb[]): void {
    this.owner = owner;
    this.crumbs.set(crumbs);
  }

  clear(owner: object): void {
    if (this.owner !== owner) return;
    this.owner = null;
    this.crumbs.set(null);
  }
}
