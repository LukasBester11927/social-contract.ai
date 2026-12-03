import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MunicipalitiesService } from '../../../core/municipalities.service';
import { apiErrorMessage } from '../../../core/api-error';
import { settledValue } from '../../../core/resource-value';

/**
 * The municipalities an account may open, as a searchable list of checkboxes.
 *
 * One component for the invite dialog and the edit dialog, unlike the two
 * four-line `signOut` methods in the shells: this is a list, a search box, a
 * summary line and a select-all, and two copies of it would drift on the day
 * somebody fixes the search in one of them. The two dialogs differ only in
 * what they do with the answer.
 *
 * The chosen codes are a `model`, so a parent binds `[(codes)]` and reads the
 * signal rather than subscribing to an output. There is no form control here
 * on purpose: the value is an array of codes and a `FormArray` of checkboxes
 * would have to be rebuilt every time the filter changes, losing the ticks
 * that scrolled out of view.
 *
 * It fetches the register itself rather than taking it as an input. Both
 * callers would otherwise repeat the same request and the same empty state,
 * and `/municipalities/options` is a cacheable 300-second response of a few
 * hundred rows, so asking twice costs one round trip.
 */
@Component({
  selector: 'sc-municipality-access-picker',
  imports: [MatIconModule],
  templateUrl: './municipality-access-picker.html',
  styleUrl: './municipality-access-picker.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MunicipalityAccessPicker {
  private readonly municipalities = inject(MunicipalitiesService);

  /** The chosen demarcation codes. Two-way: the dialog reads this to submit. */
  readonly codes = model<string[]>([]);

  /**
   * Whether the account reaches every municipality regardless of the ticks,
   * which is what an admin does today.
   *
   * The list stays enabled rather than being hidden or disabled: the stored
   * assignments are what the account falls back to if it is demoted, so an
   * admin editing an admin is setting something real, just not something that
   * applies yet. The note above the list says so.
   */
  readonly overridden = input(false);

  private readonly resource = this.municipalities.options();

  protected readonly isLoading = this.resource.isLoading;

  protected readonly errorMessage = computed(() => {
    const error = this.resource.error();

    return error
      ? apiErrorMessage(error, 'The municipality list could not be loaded.')
      : null;
  });

  /** What is in the filter box. Local: nothing outside this list cares. */
  protected readonly search = signal('');

  private readonly all = computed(
    () => settledValue(this.resource, undefined)?.items ?? [],
  );

  /**
   * The rows the filter leaves, matched on name and on code.
   *
   * Code as well as name so that pasting a demarcation code out of a
   * spreadsheet finds its municipality, which is how an admin working from a
   * list of codes will use this.
   */
  protected readonly visible = computed(() => {
    const term = this.search().trim().toLowerCase();

    if (!term) {
      return this.all();
    }

    return this.all().filter(
      (option) =>
        option.name.toLowerCase().includes(term) ||
        option.code.toLowerCase().includes(term),
    );
  });

  /** Membership as a set, so the template's per-row test is not a scan. */
  private readonly chosen = computed(() => new Set(this.codes()));

  protected readonly count = computed(() => this.codes().length);

  protected isChosen(code: string): boolean {
    return this.chosen().has(code);
  }

  /**
   * Whether every currently visible row is ticked, which is what the
   * select-all box reflects and inverts.
   *
   * Visible rather than every municipality, so the control means "these
   * search results" and a filtered select-all cannot silently grant the 200
   * municipalities the admin is not looking at.
   */
  protected readonly allVisibleChosen = computed(() => {
    const visible = this.visible();
    return (
      visible.length > 0 && visible.every((option) => this.chosen().has(option.code))
    );
  });

  protected toggle(code: string): void {
    const next = new Set(this.codes());

    if (!next.delete(code)) {
      next.add(code);
    }

    this.codes.set([...next]);
  }

  protected toggleVisible(): void {
    const next = new Set(this.codes());
    const visible = this.visible();

    if (this.allVisibleChosen()) {
      for (const option of visible) next.delete(option.code);
    } else {
      for (const option of visible) next.add(option.code);
    }

    this.codes.set([...next]);
  }

  protected clear(): void {
    this.codes.set([]);
  }
}
