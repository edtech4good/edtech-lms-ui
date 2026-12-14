import { Observable, catchError, map, of, take } from 'rxjs';
import { TranslationsService } from 'src/app/shared/translations/translations.service';
import { translationNote } from './curriculum-release-logic';

/**
 * The note to add to the notice after a save, read from the translations the row has now. Nothing changed that can be translated
 * means no call; a failed read means no note (the save itself went through, and its notice must not wait on or fail with this).
 */
export function noteAfterSave(service: Pick<TranslationsService, 'list'>, table: string, rowid: string, changed: readonly string[]): Observable<string | null> {
  if (changed.length === 0) return of(null);
  return service.list(table, rowid).pipe(
    map((read) => translationNote(changed, read)),
    catchError(() => of(null)),
    take(1),
  );
}
