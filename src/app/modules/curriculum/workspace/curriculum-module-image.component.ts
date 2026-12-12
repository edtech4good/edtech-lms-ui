import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, effect, inject, Injector, input, signal, untracked, viewChild } from '@angular/core';
import { NgxPermissionsService } from 'ngx-permissions';
import { NzNotificationService } from 'ng-zorro-antd/notification';
import { firstValueFrom } from 'rxjs';
import { environment } from 'src/environments/environment';
import { escapeHtml } from 'src/app/models/media-library';
import { LevelService } from 'src/app/services/level.service';
import {
  IMAGE_ACCEPT,
  BROKEN_IMAGE_TEXT,
  IMAGE_NOTE,
  ImageConversionError,
  NOT_IMAGE_TEXT,
  NO_IMAGE_TEXT,
  REMOVE_IMAGE_LABEL,
  REPLACE_IMAGE_LABEL,
  STATUS_UNKNOWN_TEXT,
  TOO_BIG_TEXT,
  UNREADABLE_TEXT,
  UPLOAD_LABEL,
  convertToJpeg,
  imageAddress,
  imageRemovedText,
  imageSavedText,
  imageStatusOf,
  isAcceptedImage,
  removeImageQuestion,
} from './curriculum-module-image-logic';

/**
 * The "Module image" field, in its own card below the module's settings: the picture as learners see it (16:10, cropped to cover),
 * Upload or Replace, and Remove (which asks first). Nothing here waits for a publish: central stores the picture at once. The
 * preview is read from the media address with a query that changes whenever the picture does.
 *
 * A picture belongs to the module it was chosen for: its id and name are taken before anything slow starts, and an answer that
 * arrives after the author has moved to another module changes that module's card not at all (its notice still names the first).
 */
@Component({
  selector: 'app-curriculum-module-image',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="image-field" data-testid="module-image">
      <div class="frame" data-testid="module-image-frame">
        @if (exists() && !broken()) {
          <img [src]="address()" [alt]="'Image of ' + levelName()" data-testid="module-image-preview" (error)="broken.set(true)" />
        } @else if (exists()) {
          <span class="empty" data-testid="module-image-broken">{{ brokenText }}</span>
        } @else {
          <span class="empty" data-testid="module-image-empty">{{ status() === 'unknown' ? unknownText : noImageText }}</span>
        }
      </div>
      @if (canEdit()) {
        <div class="image-actions">
          <input #file type="file" class="visually-hidden" [accept]="accept" tabindex="-1" aria-hidden="true" data-testid="module-image-input" (change)="onFile($event)" />
          <button type="button" class="btn" [disabled]="busy() || locked()" (click)="file.click()" data-testid="module-image-upload">{{ exists() ? replaceLabel : uploadLabel }}</button>
          @if (exists() || status() === 'unknown') {
            <button type="button" class="btn danger" #removeButton [disabled]="busy() || locked()" (click)="askRemove()" data-testid="module-image-remove">{{ removeLabel }}</button>
          }
        </div>
        <p class="note" data-testid="module-image-note">{{ note }}</p>
      }
      @if (confirming()) {
        <div class="confirm" role="alertdialog" aria-labelledby="module-image-confirm-text" data-testid="module-image-confirm" (keydown)="onConfirmKey($event)">
          <p id="module-image-confirm-text" data-testid="module-image-confirm-text">{{ question() }}</p>
          <div class="image-actions">
            <button type="button" class="btn" (click)="cancelRemove()" data-testid="module-image-confirm-cancel">Cancel</button>
            <button type="button" class="btn primary" #confirmButton [disabled]="busy()" (click)="remove()" data-testid="module-image-confirm-ok">Remove image</button>
          </div>
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font-body);
        color: var(--color-ink);
      }
      .image-field {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .frame {
        width: 100%;
        max-width: 320px;
        aspect-ratio: 16 / 10;
        border-radius: 14px;
        overflow: hidden;
        background: var(--color-paper);
        box-shadow: inset 0 0 0 1.5px var(--color-field-edge);
        display: flex;
        align-items: center;
        justify-content: center;
        img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          object-position: center;
          display: block;
        }
      }
      .empty {
        font: 500 13px/1.5 var(--font-body);
        color: var(--color-text-2-dark);
        padding: 0 12px;
        text-align: center;
      }
      .image-actions {
        display: flex;
        gap: 10px;
        flex-wrap: wrap;
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
      .note {
        margin: 0;
        font: 400 12px/1.5 var(--font-body);
        color: var(--color-text-2-dark);
        max-width: 560px;
      }
      .btn {
        display: inline-flex;
        align-items: center;
        min-height: 40px;
        padding: 0 16px;
        border: none;
        border-radius: 12px;
        background: #fff;
        color: var(--color-ink);
        font: 600 13px/1 var(--font-body);
        cursor: pointer;
        box-shadow:
          0 3px 0 #cbd5e1,
          inset 0 0 0 1.5px var(--color-field-edge);
        &:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }
        &:focus-visible {
          outline: 2px solid var(--color-action);
          outline-offset: 2px;
        }
        &.primary {
          background: var(--color-action);
          color: #fff;
          box-shadow: 0 3px 0 var(--color-action-press);
        }
        &.danger {
          color: #b42318;
          box-shadow:
            0 3px 0 #f1c3bd,
            inset 0 0 0 1.5px #e9a29a;
        }
      }
      .confirm {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 14px 16px;
        border-radius: 14px;
        background: var(--color-paper);
        box-shadow: inset 0 0 0 1.5px var(--color-field-edge);
        p {
          margin: 0;
          font: 500 14px/1.7 var(--font-body);
          overflow-wrap: anywhere;
        }
      }
    `,
  ],
})
export class CurriculumModuleImageComponent {
  private readonly injector = inject(Injector);
  private destroyed = false;
  private readonly levels = inject(LevelService);
  private readonly notification = inject(NzNotificationService);
  private readonly permissions = inject(NgxPermissionsService);
  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('file');
  private readonly removeButton = viewChild<ElementRef<HTMLButtonElement>>('removeButton');
  private readonly confirmButton = viewChild<ElementRef<HTMLButtonElement>>('confirmButton');

  readonly levelId = input.required<string>();
  readonly levelName = input.required<string>();
  /** The page is reading the tree again: nothing is sent meanwhile. */
  readonly locked = input(false);

  readonly brokenText = BROKEN_IMAGE_TEXT;
  readonly note = IMAGE_NOTE;
  readonly accept = IMAGE_ACCEPT;
  readonly uploadLabel = UPLOAD_LABEL;
  readonly replaceLabel = REPLACE_IMAGE_LABEL;
  readonly removeLabel = REMOVE_IMAGE_LABEL;
  readonly noImageText = NO_IMAGE_TEXT;
  readonly unknownText = STATUS_UNKNOWN_TEXT;

  /** Counts what changes the module's picture or the module shown: a read that began before the latest of these is out of date. */
  private generation = 0;

  readonly status = signal<'loading' | 'none' | 'has' | 'unknown'>('loading');
  readonly stamp = signal<string | null>(null);
  readonly broken = signal(false);
  readonly busy = signal(false);
  readonly confirming = signal(false);
  readonly canEdit = signal(false);

  readonly exists = () => this.status() === 'has';
  readonly address = () => imageAddress(environment.s3Link, this.levelId(), this.stamp());
  readonly question = () => removeImageQuestion(this.levelName());

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    effect(() => {
      const id = this.levelId();
      untracked(() => {
        this.generation++;
        this.status.set('loading');
        this.stamp.set(null);
        this.broken.set(false);
        this.confirming.set(false);
        this.canEdit.set(false);
        void this.permissions.hasPermission(['update_level']).then((ok) => this.canEdit.set(ok));
        void this.read(id);
      });
    });
  }

  private async read(id: string): Promise<void> {
    const generation = this.generation;
    // an answer is used only if the same module is still shown and no upload or remove has finished since the read began
    const current = () => id === this.levelId() && generation === this.generation;
    try {
      const answer = (await firstValueFrom(this.levels.imageStatus(id))) as { data?: unknown } | null;
      if (!current()) return;
      const read = imageStatusOf(answer?.data);
      if (read === null) {
        this.status.set('unknown');
        return;
      }
      this.stamp.set(read.stamp);
      this.status.set(read.exists ? 'has' : 'none');
    } catch {
      if (current()) this.status.set('unknown');
    }
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy()) return;
    // the module this picture was chosen for: whatever the author does next, it goes there and the notice names it
    const id = this.levelId();
    const name = escapeHtml(this.levelName());
    if (!isAcceptedImage(file)) {
      this.notification.create('error', 'Error', NOT_IMAGE_TEXT);
      return;
    }
    this.busy.set(true);
    let jpeg: Blob;
    try {
      jpeg = await convertToJpeg(file);
    } catch (e) {
      this.busy.set(false);
      this.notification.create('error', 'Error', e instanceof ImageConversionError && e.reason === 'too-big' ? TOO_BIG_TEXT : UNREADABLE_TEXT);
      return;
    }
    try {
      await firstValueFrom(this.levels.uploadImage(id, jpeg));
    } catch {
      // central's refusal is the interceptor's one notice
      this.busy.set(false);
      return;
    }
    this.busy.set(false);
    if (id === this.levelId()) {
      // only the module shown: another module's pending status read must still be used
      this.generation++;
      this.broken.set(false);
      this.stamp.set(String(Date.now()));
      this.status.set('has');
    }
    this.notification.create('success', 'Success', imageSavedText(name));
  }

  askRemove(): void {
    if (this.busy()) return;
    this.confirming.set(true);
    afterNextRender(() => this.confirmButton()?.nativeElement.focus(), { injector: this.injector });
  }

  cancelRemove(): void {
    this.confirming.set(false);
    afterNextRender(() => this.removeButton()?.nativeElement.focus(), { injector: this.injector });
  }

  onConfirmKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.cancelRemove();
    }
  }

  async remove(): Promise<void> {
    if (this.busy()) return;
    const id = this.levelId();
    const name = escapeHtml(this.levelName());
    this.busy.set(true);
    try {
      await firstValueFrom(this.levels.deleteImage(id));
    } catch {
      this.busy.set(false);
      this.confirming.set(false);
      return;
    }
    this.busy.set(false);
    this.confirming.set(false);
    if (id === this.levelId()) {
      this.generation++;
      this.status.set('none');
      this.stamp.set(null);
      this.broken.set(false);
    }
    this.notification.create('success', 'Success', imageRemovedText(name));
    if (id !== this.levelId() || this.destroyed) return;
    // the field may be gone by then (the author moved to a grade): there is nothing to focus
    afterNextRender(
      () => this.fileInput()?.nativeElement.parentElement?.querySelector<HTMLButtonElement>('[data-testid="module-image-upload"]')?.focus(),
      { injector: this.injector }
    );
  }
}
