/**
 * The profiling form a new account fills in once, after verifying its address.
 *
 * The option lists live here rather than in either app so the dropdown a
 * visitor sees and the value the API will accept cannot drift. They are
 * constants rather than reference tables on purpose: nobody has asked to edit
 * them without a deploy, and four lookup tables plus an admin screen to
 * maintain them is a lot of machinery for four dropdowns. Changing a list is a
 * one-line edit here. `user_profile` stores the answers as plain text with no
 * check constraint, so an edit stays a code change and never needs a
 * migration; the trade-off is that a removed option survives in old rows,
 * which is the right way round for survey answers already given.
 *
 * Every list ends in "Other" so nobody is forced into a wrong answer.
 */

/** Which of the four the visitor speaks for. */
export const AUDIENCES = ['citizen', 'government', 'business', 'nonprofit'] as const;

export type Audience = (typeof AUDIENCES)[number];

/** Labels for `AUDIENCES`, in the order the design lays the cards out. */
export const AUDIENCE_LABELS: Record<Audience, string> = {
  citizen: 'Citizen',
  government: 'Government',
  business: 'Business',
  nonprofit: 'Nonprofit',
};

export const INDUSTRIES = [
  'Government & Public Sector',
  'Financial Services',
  'Mining & Resources',
  'Construction & Infrastructure',
  'Energy & Utilities',
  'Agriculture',
  'Retail & Consumer',
  'Healthcare',
  'Education & Research',
  'Media & Journalism',
  'Civil Society & NGO',
  'Professional Services',
  'Technology',
  'Property & Real Estate',
  'Other',
] as const;

export const PRIMARY_ROLES = [
  'Executive / C-suite',
  'Municipal official',
  'Analyst / Researcher',
  'Consultant / Advisor',
  'Investor',
  'Journalist',
  'Academic / Student',
  'Community leader',
  'Procurement / Supply chain',
  'Other',
] as const;

export const DATA_USES = [
  'Investment decisions',
  'Business expansion / site selection',
  'Policy and planning',
  'Municipal performance improvement',
  'Research and academic work',
  'Journalism and reporting',
  'Community advocacy',
  'Procurement and tenders',
  'Personal interest',
  'Other',
] as const;

export const DISCOVERY_SOURCES = [
  'Search engine',
  'Social media',
  'News or press',
  'Word of mouth',
  'Conference or event',
  'Industry publication',
  'Government referral',
  'Email from Social Contract',
  'Other',
] as const;

export type Industry = (typeof INDUSTRIES)[number];
export type PrimaryRole = (typeof PRIMARY_ROLES)[number];
export type DataUse = (typeof DATA_USES)[number];
export type DiscoverySource = (typeof DISCOVERY_SOURCES)[number];

/** What the form submits. Every field is required. */
export interface UserProfileRequest {
  audience: Audience;
  industry: Industry;
  primaryRole: PrimaryRole;
  dataUse: DataUse;
  discoverySource: DiscoverySource;
}

/**
 * What the API returns for a saved profile.
 *
 * The stored values are plain strings rather than the union types above,
 * because a row written before a list changed may hold an option that is no
 * longer offered. Narrowing here would make the API lie about its own data.
 */
export interface UserProfileResponse {
  audience: string;
  industry: string;
  primaryRole: string;
  dataUse: string;
  discoverySource: string;
  completedAt: string;
}
