/**
 * Which municipalities an account may open a dashboard for.
 *
 * An admin assigns these from the user directory, and nothing else writes
 * them: there is no purchase flow behind this and it is not `entitlement`,
 * which is the commerce record and still gates publication downloads. The two
 * are deliberately separate tables, because "this person's job covers Kouga"
 * and "this person bought the Kouga report" are different facts with
 * different lifetimes.
 */

/**
 * One assignment, as every admin screen renders it.
 *
 * Identified by `code` rather than by a row id, the way every other
 * municipality reference that crosses the wire is. It is the public
 * identifier, it is what `/municipalities/:code` already takes, and it is
 * what `MunicipalityOption` gives the dialogs to pick from, so the picker and
 * the record it writes speak the same language.
 */
export interface AssignedMunicipality {
  /** `demarcation_code`, for example CPT or EC108. */
  code: string;
  name: string;
  /** Two-letter abbreviation, shown after the name to tell namesakes apart. */
  provinceAbbreviation: string;
}
