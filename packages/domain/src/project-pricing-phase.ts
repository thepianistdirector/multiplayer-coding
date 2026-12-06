/** Deployment policy, never an actor-supplied project or checkout option.
 * Ending beta requires a coordinated deployment and replacement of the database
 * project_pricing_phase() function. Other capacity entitlements are unchanged.
 */
export type ProjectPricingPhase = 'BETA' | 'AFTER_BETA';

export function getProjectPricingPhase(): ProjectPricingPhase {
  return 'BETA';
}
