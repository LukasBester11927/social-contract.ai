/**
 * Reference data that does not come from a workbook.
 *
 * Provinces, municipality types, score bands and reporting periods are facts
 * about South Africa and about how the client reports, not about any one
 * municipality. They are written here rather than parsed out of a spreadsheet
 * because no spreadsheet contains them.
 */

export const COUNTRY = {
  isoCode: 'ZA',
  name: 'South Africa',
  slug: 'south-africa',
  currencyCode: 'ZAR',
} as const;

/** The nine provinces, in the order the client lists them. */
export const PROVINCES = [
  { code: 'ZA-EC', abbreviation: 'EC', name: 'Eastern Cape', slug: 'eastern-cape' },
  { code: 'ZA-FS', abbreviation: 'FS', name: 'Free State', slug: 'free-state' },
  { code: 'ZA-GP', abbreviation: 'GP', name: 'Gauteng', slug: 'gauteng' },
  { code: 'ZA-KZN', abbreviation: 'KZN', name: 'KwaZulu-Natal', slug: 'kwazulu-natal' },
  { code: 'ZA-LP', abbreviation: 'LP', name: 'Limpopo', slug: 'limpopo' },
  { code: 'ZA-MP', abbreviation: 'MP', name: 'Mpumalanga', slug: 'mpumalanga' },
  { code: 'ZA-NC', abbreviation: 'NC', name: 'Northern Cape', slug: 'northern-cape' },
  { code: 'ZA-NW', abbreviation: 'NW', name: 'North West', slug: 'north-west' },
  { code: 'ZA-WC', abbreviation: 'WC', name: 'Western Cape', slug: 'western-cape' },
] as const;

/** Municipal Structures Act categories A, B and C. */
export const MUNICIPALITY_TYPES = [
  {
    code: 'metro',
    name: 'Metropolitan municipality',
    shortLabel: 'Metro',
    categoryLetter: 'A',
  },
  {
    code: 'local',
    name: 'Local municipality',
    shortLabel: 'Local',
    categoryLetter: 'B',
  },
  {
    code: 'district',
    name: 'District municipality',
    shortLabel: 'District',
    categoryLetter: 'C',
  },
] as const;

/**
 * The banding scale. Thresholds at 8.5, 7.5 and 6.0 come from the design
 * document, and the bounds are half-open in practice: a score of exactly 7.5
 * lands in `strong`, because the service compares `>= min_score`.
 */
export const SCORE_BANDS = [
  {
    code: 'exceptional',
    name: 'Exceptional',
    minScore: '8.50',
    maxScore: '10.00',
    colourToken: 'green-700',
  },
  {
    code: 'strong',
    name: 'Strong',
    minScore: '7.50',
    maxScore: '8.49',
    colourToken: 'green-500',
  },
  {
    code: 'functional',
    name: 'Functional',
    minScore: '6.00',
    maxScore: '7.49',
    colourToken: 'amber-500',
  },
  {
    code: 'at_risk',
    name: 'At risk',
    minScore: '0.00',
    maxScore: '5.99',
    colourToken: 'red-500',
  },
] as const;

/**
 * Five financial years as date ranges, matching the Kouga progression sheet.
 * All published, with the last current, so the score chart has a real series
 * to draw.
 *
 * `key` is how the progression sheets name a year, and is how the seed finds
 * the period for each of their rows. It is not stored: a period's label is
 * its dates, like every other period's.
 */
export const PERIODS = [
  { key: '2020/21', start: '2020-07-01', end: '2021-06-30' },
  { key: '2021/22', start: '2021-07-01', end: '2022-06-30' },
  { key: '2022/23', start: '2022-07-01', end: '2023-06-30' },
  { key: '2023/24', start: '2023-07-01', end: '2024-06-30' },
  { key: '2024/25', start: '2024-07-01', end: '2025-06-30' },
] as const;

export const CURRENT_PERIOD = '2024/25';

/**
 * The two municipalities the workbooks cover. Coordinates and population are
 * from the 2022 census; they are here so the map and the peer comparison have
 * something to work with.
 */
export const MUNICIPALITIES = [
  {
    demarcationCode: 'EC108',
    name: 'Kouga Local Municipality',
    slug: 'kouga-local-municipality',
    province: 'ZA-EC',
    type: 'local',
    seatTown: 'Jeffreys Bay',
    websiteUrl: 'https://www.kouga.gov.za',
    latitude: '-34.050000',
    longitude: '24.920000',
    population: 122229,
    householdCount: 38940,
    summary:
      'Coastal local municipality in the Eastern Cape, seated at Jeffreys Bay, with a second consecutive clean audit and an upward governance trajectory.',
  },
  {
    demarcationCode: 'CPT',
    name: 'City of Cape Town',
    slug: 'city-of-cape-town',
    province: 'ZA-WC',
    type: 'metro',
    seatTown: 'Cape Town',
    websiteUrl: 'https://www.capetown.gov.za',
    latitude: '-33.924900',
    longitude: '18.424100',
    population: 4772846,
    householdCount: 1512000,
    summary:
      'Metropolitan municipality in the Western Cape. High institutional capacity with watchpoints on spatial equity and the Cape Flats delivery gap.',
  },
] as const;

/**
 * Service delivery tiles. Stored as `context_indicator` metrics, which is what
 * the stats endpoint selects on: they describe conditions rather than feeding
 * the index.
 */
export const CONTEXT_INDICATORS = [
  {
    code: 'ctx_piped_water',
    name: 'Households with piped water',
    unit: 'percent',
    icon: 'droplet',
  },
  {
    code: 'ctx_electricity',
    name: 'Households with electricity',
    unit: 'percent',
    icon: 'zap',
  },
  {
    code: 'ctx_refuse_removal',
    name: 'Weekly refuse removal',
    unit: 'percent',
    icon: 'trash',
  },
  {
    code: 'ctx_flush_toilets',
    name: 'Households with flush toilets',
    unit: 'percent',
    icon: 'home',
  },
] as const;

/** Rough 2022 census service access, by municipality code. */
export const CONTEXT_VALUES: Record<string, Record<string, number>> = {
  EC108: {
    ctx_piped_water: 94.1,
    ctx_electricity: 91.7,
    ctx_refuse_removal: 78.3,
    ctx_flush_toilets: 88.6,
  },
  CPT: {
    ctx_piped_water: 98.6,
    ctx_electricity: 96.2,
    ctx_refuse_removal: 94.8,
    ctx_flush_toilets: 95.1,
  },
};

/**
 * Cape Town's four years before 2024/25.
 *
 * The one part of this seed that is invented, and it is kept here rather than
 * in `workbooks.ts` for exactly that reason: that file opens by saying nothing
 * in it is made up, and the metro workbook is a single-year sheet with no
 * progression to lift out of it the way the Kouga one has. Without these rows
 * the metro dashboard plots a single point, its score card has no
 * year-over-year delta to show, and four of the five national averages are
 * Kouga on its own.
 *
 * Written as `estimate` when it is seeded, the same basis the provincial and
 * national rollups carry, so nothing in the database claims these are the
 * client's own assessment. Kouga's earlier years are `backcast` instead,
 * because those came off a real sheet.
 *
 * Only the pillar scores are stated. The overall is the weighted sum of them
 * at seed time, against the same metro weights `workbooks.ts` holds, so a year
 * cannot end up with a headline that disagrees with the pillars underneath it.
 *
 * The shape of the story: a metro that went into 2020/21 strong on capacity
 * and weak on spatial equity, lost ground through the pandemic and the worst
 * of load-shedding, then recovered as the energy programme landed. Spatial
 * equity stays the laggard throughout, which is what the 2024/25 workbook
 * calls its lowest pillar, and procurement peaks in 2023/24 before the SCM
 * regression the workbook's financial management judgement names.
 */
export const CAPETOWN_PROGRESSION = [
  {
    year: '2020/21',
    classification: 'High-capacity, pandemic-constrained',
    signal:
      'Baseline year. Institutional capacity held up, but the pandemic took revenue collection, capital execution and the informal-settlement backlog with it.',
    pillars: {
      financial_management: 7.4,
      audit_outcomes: 7.5,
      procurement_scm: 7,
      service_delivery: 7.3,
      administrative_capacity: 8.6,
      transparency_accountability: 6.9,
      economic_competitiveness: 7.6,
      spatial_equity: 5.4,
    },
  },
  {
    year: '2021/22',
    classification: 'High-capacity, recovering',
    signal:
      'Collection rates and capital spend recovered towards their pre-pandemic level; reporting and disclosure improved off a low base.',
    pillars: {
      financial_management: 7.7,
      audit_outcomes: 7.6,
      procurement_scm: 7.3,
      service_delivery: 7.5,
      administrative_capacity: 8.8,
      transparency_accountability: 7.1,
      economic_competitiveness: 7.9,
      spatial_equity: 5.6,
    },
  },
  {
    year: '2022/23',
    classification: 'High-capacity, load-shedding constrained',
    signal:
      'Governance kept improving while service delivery went backwards: the worst year of load-shedding cost water, sanitation and refuse uptime across the metro.',
    pillars: {
      financial_management: 7.9,
      audit_outcomes: 7.8,
      procurement_scm: 7.6,
      service_delivery: 7.4,
      administrative_capacity: 9,
      transparency_accountability: 7.3,
      economic_competitiveness: 8,
      spatial_equity: 5.8,
    },
  },
  {
    year: '2023/24',
    classification: 'High-capacity, investment-led recovery',
    signal:
      'The energy resilience programme began to show in delivery and in investor confidence, and procurement reached its strongest point of the five years.',
    pillars: {
      financial_management: 8.2,
      audit_outcomes: 8,
      procurement_scm: 8.1,
      service_delivery: 8.2,
      administrative_capacity: 9.2,
      transparency_accountability: 7.6,
      economic_competitiveness: 8.4,
      spatial_equity: 6.1,
    },
  },
] as const;

/**
 * The Action plan tab's fixtures: one plan each for two of the metrics each
 * municipality scored weakest on in 2024/25 (see the `metric_value` rows
 * `workbooks.ts` seeds), rather than an arbitrary pick. `targetScoreDelta` is
 * on the same 0-to-10 raw scale as every other score column, matching
 * `sci_score.score_change`; the frontend multiplies by ten to display it, the
 * same way it already does for that field.
 */
export const ACTION_PLANS = [
  {
    municipality: 'EC108',
    metricCode: 'kg_water_electricity_distribution_losses',
    targetScoreDelta: 1.3,
    targetSciLabel: 'SCI 85+',
    summary:
      'Distribution losses are eroding revenue faster than tariff increases can offset. Closing the metering and reticulation gap is the single highest-leverage move on this scorecard.',
    steps: [
      {
        heading: 'Meter audit',
        body: 'Complete a full non-revenue water and electricity audit across all reticulation zones, prioritising the three highest-loss substations identified in the 2024/25 technical report.',
        theme: 'revenue',
      },
      {
        heading: 'Bulk metering upgrade',
        body: 'Install smart bulk meters at zone boundaries to isolate losses to specific network sections rather than estimating losses citywide.',
        theme: 'revenue',
      },
      {
        heading: 'Leak and tamper response',
        body: 'Stand up a dedicated response team with a 48-hour target for confirmed leaks and illegal connections, funded from the savings the metering programme itself unlocks.',
        theme: 'revenue',
      },
    ],
  },
  {
    municipality: 'EC108',
    metricCode: 'kg_debt_impairment_unrecoverable_revenue_risk',
    targetScoreDelta: 1.0,
    targetSciLabel: 'SCI 85+',
    summary:
      "A growing share of billed revenue is provisioned as unlikely to be recovered, which strains the cash position this year's Financial Management score already flags.",
    steps: [
      {
        heading: 'Age analysis',
        body: 'Segment the debtors book by age and category (residential, business, government) to target collection effort where it recovers the most, not just where it is easiest.',
        theme: 'revenue',
      },
      {
        heading: 'Indigent register review',
        body: 'Reconcile the indigent register against actual usage so relief goes to households that qualify, rather than inflating the impairment provision.',
        theme: 'revenue',
      },
      {
        heading: 'Payment arrangement drive',
        body: 'Offer structured payment arrangements to long-outstanding business accounts before escalating to legal recovery, which is slower and costs more than it collects.',
        theme: 'revenue',
      },
    ],
  },
  {
    municipality: 'CPT',
    metricCode: 'ct_creditor_payment_days',
    targetScoreDelta: 1.2,
    targetSciLabel: 'SCI 88+',
    summary:
      "Creditor payment days sit above the 30-day MFMA norm, which is a compliance exposure even though the City's underlying cash position is strong.",
    steps: [
      {
        heading: 'Invoice pipeline review',
        body: 'Map the approval chain from invoice receipt to payment release, and remove the steps that exist only because they always have.',
        theme: 'financial',
      },
      {
        heading: 'Directorate accountability',
        body: 'Publish directorate-level payment-days performance monthly, the same way overall creditor days already gets reported.',
        theme: 'financial',
      },
      {
        heading: 'Systems fix',
        body: 'Close the mSCOA workflow gaps causing approved invoices to sit unpaid past their due date, rather than a shortage of funds.',
        theme: 'financial',
      },
    ],
  },
  {
    municipality: 'CPT',
    metricCode: 'ct_safety_and_violent_crime',
    targetScoreDelta: 0.8,
    targetSciLabel: 'SCI 88+',
    summary:
      'Violent crime remains concentrated in a small number of wards, which is also where the Cape Flats delivery gap is widest.',
    steps: [
      {
        heading: 'Ward-level targeting',
        body: "Direct the Law Enforcement Advancement Plan's next funding tranche at the wards already flagged in the Cape Flats delivery gap indicator, rather than spreading it evenly.",
        theme: 'safety',
      },
      {
        heading: 'CCTV and lighting',
        body: 'Complete the public lighting and camera rollout in the identified hotspot precincts, coordinated with the Violence Prevention through Urban Upgrading programme.',
        theme: 'safety',
      },
      {
        heading: 'Community policing forums',
        body: 'Reactivate lapsed community policing forums in the three lowest-scoring precincts with dedicated City liaison support.',
        theme: 'safety',
      },
    ],
  },
] as const;

/**
 * The "Key Insights" list on the Provincial benchmarking tab: three bullets
 * each, drawn from narrative fields this file already seeds elsewhere
 * (`sci_score.risk_posture`, `primary_upgrade_driver` and
 * `primary_risk_discount` for Kouga; `executive_judgement` for Cape Town)
 * rather than inventing a second account of either municipality.
 */
export const INSIGHTS = [
  {
    municipality: 'EC108',
    items: [
      {
        insightType: 'strength',
        body: 'Second consecutive clean audit and stronger procurement controls have moved governance into an investment-grade profile.',
      },
      {
        insightType: 'risk',
        body: 'Water and electricity distribution losses and a growing debt-impairment risk are the two biggest drags on the financial score.',
      },
      {
        insightType: 'watch',
        body: 'The mSCOA system due-diligence and 2026/27 MTREF operating deficits still need to close before the liquidity watchlist clears.',
      },
    ],
  },
  {
    municipality: 'CPT',
    items: [
      {
        insightType: 'strength',
        body: 'High institutional capacity and investor readiness underpin a strong, stable score.',
      },
      {
        insightType: 'risk',
        body: 'Creditor payment days remain above the 30-day MFMA norm despite a strong underlying cash position.',
      },
      {
        insightType: 'watch',
        body: 'Spatial equity and the Cape Flats delivery gap, including violent crime concentration, remain the main watchpoints on an otherwise strong scorecard.',
      },
    ],
  },
] as const;

/**
 * What sits under each legal heading until the client's lawyers supply the
 * wording. The privacy policy has arrived and no longer uses it; the terms and
 * the cookies policy still do.
 *
 * Deliberately not plausible legal prose. A seed that reads like real terms is
 * a seed somebody eventually ships, and made-up clauses about liability and
 * data retention are the worst possible thing to publish by accident. The
 * headings are real, so the page has its true shape and length; only the
 * clauses are missing, and they say so.
 */
const PENDING_CLAUSE =
  'This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live.';

export const CONTENT_PAGES = [
  {
    slug: 'services',
    title: 'Services',
    pageType: 'content',
    navLabel: 'Services',
    navOrder: 1,
    showInNav: true,
    blocks: null,
  },
  {
    slug: 'about',
    title: 'About',
    pageType: 'content',
    navLabel: 'About',
    navOrder: 2,
    showInNav: true,
    blocks: null,
  },
  {
    slug: 'terms-of-use',
    title: 'Terms & Conditions',
    pageType: 'legal',
    navLabel: null,
    navOrder: 0,
    showInNav: false,
    blocks: [
      {
        type: 'paragraph',
        text: 'By accessing or using our website and services, you agree to comply with and be bound by the following terms and conditions. Please read them carefully.',
      },
      { type: 'heading', text: 'Permitted Use of the Website' },
      { type: 'paragraph', text: PENDING_CLAUSE },
      { type: 'heading', text: 'Accounts and Access to Reports' },
      { type: 'paragraph', text: PENDING_CLAUSE },
      { type: 'heading', text: 'Intellectual Property' },
      { type: 'paragraph', text: PENDING_CLAUSE },
      { type: 'heading', text: 'Accuracy of the Index' },
      { type: 'paragraph', text: PENDING_CLAUSE },
      { type: 'heading', text: 'Limitation of Liability' },
      { type: 'paragraph', text: PENDING_CLAUSE },
      { type: 'heading', text: 'Governing Law' },
      { type: 'paragraph', text: PENDING_CLAUSE },
    ],
  },
  {
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    pageType: 'legal',
    navLabel: null,
    navOrder: 0,
    showInNav: false,
    blocks: [
      { type: 'heading', text: '1. About This Policy' },
      {
        type: 'paragraph',
        text: 'social-contract.ai is a South African GovTech and governance intelligence platform that uses public data, research, data analytics and advanced technologies to improve the measurement, understanding and performance of governance.',
      },
      {
        type: 'paragraph',
        text: 'Transparency and accountability are central to the purpose of social-contract.ai. The same principles apply to the way in which we handle information.',
      },
      {
        type: 'paragraph',
        text: 'This Privacy Policy explains how social-contract.ai collects, obtains, uses, stores, analyses, shares and protects personal information when individuals use our website, platform, client portals, publications, citizen-feedback functionality or otherwise interact with us.',
      },
      {
        type: 'paragraph',
        text: 'Where the Protection of Personal Information Act 4 of 2013 ("POPIA") applies, personal information will be processed in accordance with POPIA and other applicable South African law.',
      },
      { type: 'heading', text: '2. Use of Public Data' },
      {
        type: 'paragraph',
        text: 'A central function of social-contract.ai is to collect, organise, standardise, compare and analyse information concerning government, municipalities, public institutions, economic conditions, infrastructure, service delivery and governance.',
      },
      {
        type: 'paragraph',
        text: 'A substantial proportion of the information used by social-contract.ai consists of data and records that have been published, disclosed or otherwise lawfully made publicly accessible by public bodies in accordance with applicable legislation, regulations, statutory reporting requirements, official reporting frameworks and public-sector transparency obligations.',
      },
      {
        type: 'paragraph',
        text: 'Sources may include information published or lawfully made available by:',
      },
      {
        type: 'list',
        items: [
          'Municipalities;',
          'Provincial and national government departments;',
          'National Treasury and provincial treasuries;',
          'the Auditor-General of South Africa;',
          'Statistics South Africa;',
          'Regulatory and oversight bodies;',
          'Other organs of state and public entities; and',
          'Other lawful public and institutional sources.',
        ],
      },
      {
        type: 'paragraph',
        text: 'Depending on the analysis, source materials may include annual financial statements, budgets, statutory financial reports, audit outcomes, Integrated Development Plans, performance reports, procurement information, infrastructure and service-delivery information, demographic and economic statistics, policies, plans, spatial information and other official records.',
      },
      {
        type: 'paragraph',
        text: 'social-contract.ai uses technology to make this information more accessible, structured, comparable and useful for governance, accountability, research and evidence-based decision-making.',
      },
      {
        type: 'paragraph',
        text: 'The fact that information is publicly accessible does not automatically place personal information outside the protection of POPIA. Where public records contain personal information, social-contract.ai will process that information only where there is an appropriate lawful basis and in accordance with applicable data-protection requirements.',
      },
      {
        type: 'paragraph',
        text: 'We will not knowingly circumvent lawful access restrictions, confidentiality protections or statutory restrictions in order to obtain information.',
      },
      { type: 'heading', text: '3. Information Collected Directly From Users' },
      {
        type: 'paragraph',
        text: 'In addition to public and institutional data, we may collect personal information directly from individuals who interact with social-contract.ai.',
      },
      { type: 'paragraph', text: 'Depending on the interaction, this may include:' },
      {
        type: 'list',
        items: [
          'name and surname;',
          'email address and telephone number;',
          'employer, organisation and professional position;',
          'account and login information;',
          'membership or client information;',
          'enquiries and correspondence;',
          'information submitted through contact forms;',
          'citizen-feedback responses;',
          'neighbourhood or general geographic information voluntarily supplied through citizen feedback;',
          'occupation or employment category voluntarily supplied through citizen feedback;',
          'IP address, browser, device and technical information;',
          'records relating to use of our website or platform; and',
          'other information voluntarily provided to us.',
        ],
      },
      {
        type: 'paragraph',
        text: 'We seek to collect only information that is reasonably necessary for the relevant purpose.',
      },
      { type: 'heading', text: '4. Citizen Feedback' },
      {
        type: 'paragraph',
        text: 'social-contract.ai may invite citizens to provide structured feedback about their neighbourhoods and their experience of municipal services.',
      },
      { type: 'paragraph', text: 'Feedback may include information relating to:' },
      {
        type: 'list',
        items: [
          'the neighbourhood in which the respondent resides;',
          'occupation or type of work;',
          'roads, pavements, streetlights and street signs;',
          'environmental cleanliness and public spaces;',
          'water reliability; and',
          'electricity supply and public lighting.',
        ],
      },
      {
        type: 'paragraph',
        text: 'The purpose of this functionality is to develop a better understanding of lived experience and to compare citizen experience, where appropriate, with official municipal and governance information.',
      },
      {
        type: 'paragraph',
        text: 'Citizen feedback may be aggregated, analysed geographically and compared over time.',
      },
      {
        type: 'paragraph',
        text: 'Where reasonably practicable, published citizen-feedback analysis will be aggregated or de-identified. social-contract.ai does not intend to publicly identify individual respondents through its citizen-feedback reporting.',
      },
      {
        type: 'paragraph',
        text: 'Citizen feedback is not an emergency, fault-reporting or law-enforcement service. Urgent service failures, emergencies or criminal matters should be reported through the appropriate official channels.',
      },
      { type: 'heading', text: '5. Lawful Basis and Purposes of Processing' },
      {
        type: 'paragraph',
        text: 'Where POPIA applies, social-contract.ai will process personal information only where permitted by law.',
      },
      {
        type: 'paragraph',
        text: 'Depending on the circumstances, processing may be necessary because:',
      },
      {
        type: 'list',
        items: [
          'the individual has consented;',
          'processing is necessary for the performance or conclusion of a contract;',
          'processing complies with an obligation imposed by law;',
          'processing protects a legitimate interest of the individual;',
          'processing is necessary for the proper performance of a public-law duty by a public body; or',
          'processing is necessary for pursuing the legitimate interests of social-contract.ai or a third party, subject to applicable legal requirements.',
        ],
      },
      { type: 'paragraph', text: 'Information may be processed to:' },
      {
        type: 'list',
        items: [
          'operate and secure the social-contract.ai website and platform;',
          'create and administer user accounts;',
          'provide client and member portals;',
          'provide dashboards, research, reports, publications and analytical services;',
          'administer memberships and client relationships;',
          'communicate with users, clients, municipalities, businesses and partners;',
          'respond to enquiries;',
          'conduct governance, municipal, economic and public-interest research;',
          'develop and maintain the Social Contract Index;',
          'analyse municipal and institutional performance;',
          'analyse citizen experience;',
          'produce aggregated statistics and benchmarking;',
          'improve our datasets, methodologies and products;',
          'develop technological and analytical capabilities;',
          'detect fraud, misuse and security threats;',
          'comply with legal, regulatory and contractual requirements; and',
          'establish, exercise or defend legal rights.',
        ],
      },
      {
        type: 'heading',
        text: '6. Data Analytics, Automation and Artificial Intelligence',
      },
      {
        type: 'paragraph',
        text: 'social-contract.ai may use data analytics, statistical methods, automation, machine learning, artificial intelligence and other advanced technologies to process and analyse information.',
      },
      { type: 'paragraph', text: 'These technologies may be used to:' },
      {
        type: 'list',
        items: [
          'organise and standardise public information;',
          'compare municipalities and institutions;',
          'identify trends, patterns and anomalies;',
          'monitor changes over time;',
          'identify governance and service-delivery risks;',
          'support benchmarking;',
          'generate analytical insights;',
          'improve data quality;',
          'support research; and',
          'assist users and decision-makers in understanding complex information.',
        ],
      },
      {
        type: 'paragraph',
        text: 'Technology is used to support governance intelligence and decision-making. Where POPIA or other applicable law restricts decisions based solely on automated processing that have legal or similarly significant consequences for an individual, social-contract.ai will comply with those restrictions and applicable safeguards.',
      },
      { type: 'heading', text: '7. Data Quality, Sourcing and Right of Reply' },
      {
        type: 'paragraph',
        text: 'social-contract.ai seeks to use credible and authoritative sources and to maintain consistent, transparent and reproducible methodologies.',
      },
      {
        type: 'paragraph',
        text: 'However, public and third-party information may be incomplete, delayed, subsequently revised or contain errors.',
      },
      {
        type: 'paragraph',
        text: 'Where reasonably appropriate, social-contract.ai may:',
      },
      {
        type: 'list',
        items: [
          'identify the source and reporting period of information;',
          'disclose material data limitations;',
          'correct verified errors;',
          'distinguish source data from social-contract.ai analysis; and',
          'provide municipalities or institutions with an opportunity to supply corrections, additional context or a right of reply.',
        ],
      },
      {
        type: 'paragraph',
        text: 'social-contract.ai does not alter official source records. Corrections to social-contract.ai datasets or analysis do not amend the underlying government record.',
      },
      { type: 'heading', text: '8. Client and Member Portals' },
      {
        type: 'paragraph',
        text: 'Clients and members may receive access to restricted areas of the platform.',
      },
      {
        type: 'paragraph',
        text: 'We may process account information, authentication information and records of account activity for purposes including security, administration, service provision, auditing and improvement of the platform.',
      },
      {
        type: 'paragraph',
        text: 'Users are responsible for protecting their login credentials and must notify social-contract.ai if they reasonably suspect unauthorised use of their account.',
      },
      { type: 'heading', text: '9. Sharing of Personal Information' },
      {
        type: 'paragraph',
        text: 'social-contract.ai does not sell personal information.',
      },
      {
        type: 'paragraph',
        text: 'Personal information may be disclosed where reasonably necessary to:',
      },
      {
        type: 'list',
        items: [
          'technology, hosting, cloud, authentication, cybersecurity, analytics or communications providers acting on our behalf;',
          'contractors and service providers supporting the platform;',
          'professional advisers including lawyers, accountants and auditors;',
          'regulators, courts, law-enforcement agencies or public authorities where disclosure is lawfully required;',
          'counterparties where necessary to perform an agreement; or',
          'a purchaser, investor, successor or relevant counterparty in connection with a lawful financing, restructuring, merger, acquisition or transfer of all or part of the business, subject to appropriate safeguards.',
        ],
      },
      {
        type: 'paragraph',
        text: 'Operators processing personal information on our behalf will be required, where applicable, to process it subject to appropriate confidentiality and security obligations.',
      },
      { type: 'heading', text: '10. Local Data Governance' },
      {
        type: 'paragraph',
        text: 'Technology and cloud services applied should primarily be stored inside South Africa, unless otherwise specified by technology service providers.',
      },
      {
        type: 'paragraph',
        text: 'Where POPIA applies to a cross-border transfer of personal information, social-contract.ai will take reasonable steps to ensure that the transfer is permitted under applicable law and subject to appropriate protections.',
      },
      { type: 'heading', text: '11. Security' },
      {
        type: 'paragraph',
        text: 'social-contract.ai will take appropriate and reasonable technical and organisational measures to safeguard personal information in its possession or under its control against loss, damage, unauthorised destruction, unlawful access or unlawful processing.',
      },
      { type: 'paragraph', text: 'Measures may include, where appropriate:' },
      {
        type: 'list',
        items: [
          'authentication and access controls;',
          'role-based permissions;',
          'encryption or secure transmission;',
          'backups;',
          'logging and monitoring;',
          'cybersecurity controls;',
          'restrictions on employee and contractor access; and',
          'security obligations imposed on relevant service providers.',
        ],
      },
      {
        type: 'paragraph',
        text: 'No internet-connected system can guarantee absolute security.',
      },
      {
        type: 'paragraph',
        text: 'Where a security compromise involving personal information occurs, social-contract.ai will respond and provide notifications where required by applicable law.',
      },
      { type: 'heading', text: '12. Retention' },
      {
        type: 'paragraph',
        text: 'Personal information will not be retained for longer than is permitted or reasonably necessary for the purpose for which it was collected or subsequently lawfully processed, subject to applicable legal, contractual, evidentiary, research and regulatory requirements.',
      },
      {
        type: 'paragraph',
        text: 'Where appropriate, information may be de-identified or aggregated for longer-term statistical, historical, methodological or longitudinal analysis.',
      },
      { type: 'heading', text: '13. Data-Subject Rights' },
      {
        type: 'paragraph',
        text: 'Subject to POPIA and other applicable law, individuals may be entitled to:',
      },
      {
        type: 'list',
        items: [
          'ask whether social-contract.ai holds personal information about them;',
          'request access to personal information;',
          'request correction or deletion of inaccurate, irrelevant, excessive, outdated, incomplete, misleading or unlawfully obtained information;',
          'object to certain processing on grounds permitted by law;',
          'withdraw consent where consent is the relevant basis for processing;',
          'object to certain direct marketing;',
          'lodge a complaint with the Information Regulator; and',
          'exercise other rights available under applicable law.',
        ],
      },
      {
        type: 'paragraph',
        text: 'Requests may be sent to contact@social-contract.ai.',
      },
      {
        type: 'paragraph',
        text: 'We may require reasonable verification of identity before fulfilling a request.',
      },
      { type: 'heading', text: '14. Direct Marketing and Communications' },
      {
        type: 'paragraph',
        text: 'Where social-contract.ai conducts direct electronic marketing, it will do so in accordance with applicable law.',
      },
      {
        type: 'paragraph',
        text: 'Recipients will be provided with an appropriate method of opting out where required.',
      },
      {
        type: 'paragraph',
        text: 'This does not prevent social-contract.ai from sending necessary operational, contractual, account, security or service-related communications.',
      },
      { type: 'heading', text: '15. Cookies' },
      {
        type: 'paragraph',
        text: 'social-contract.ai may use cookies and similar technologies for platform operation, security, authentication, preferences and analytics.',
      },
      { type: 'paragraph', text: 'Further information appears in our Cookie Policy.' },
      { type: 'heading', text: '16. Third-Party Websites' },
      {
        type: 'paragraph',
        text: 'The platform may contain links to third-party websites or services.',
      },
      {
        type: 'paragraph',
        text: 'social-contract.ai does not control and is not responsible for the privacy, security or content practices of independent third parties.',
      },
      { type: 'heading', text: '17. Children' },
      {
        type: 'paragraph',
        text: 'social-contract.ai is not directed at children and does not intentionally seek to build identifiable profiles of children through its public-facing services.',
      },
      {
        type: 'paragraph',
        text: 'Where personal information relating to children is processed, social-contract.ai will comply with the additional requirements imposed by applicable law.',
      },
      { type: 'heading', text: '18. Changes to This Policy' },
      {
        type: 'paragraph',
        text: "This Privacy Policy may be amended to reflect changes to social-contract.ai's services, technology, processing activities or legal obligations.",
      },
      {
        type: 'paragraph',
        text: 'The current version and effective date will be published on the website.',
      },
      { type: 'heading', text: '19. Contact' },
      {
        type: 'paragraph',
        text: 'Privacy enquiries and data-subject requests may be directed to:',
      },
      { type: 'paragraph', text: 'social-contract.ai, contact@social-contract.ai' },
      {
        type: 'paragraph',
        text: 'The identity and contact particulars of the legal entity responsible for operating social-contract.ai and its Information Officer will be published or made available as required by applicable law.',
      },
    ],
  },
  {
    slug: 'cookies-policy',
    title: 'Cookies Policy',
    pageType: 'legal',
    navLabel: null,
    navOrder: 0,
    showInNav: false,
    blocks: [
      {
        type: 'paragraph',
        text: 'This policy describes the cookies and similar technologies this website uses, what each one is for, and how to control them.',
      },
      { type: 'heading', text: 'What Cookies Are' },
      { type: 'paragraph', text: PENDING_CLAUSE },
      { type: 'heading', text: 'Cookies We Set' },
      { type: 'paragraph', text: PENDING_CLAUSE },
      { type: 'heading', text: 'Third Party Cookies' },
      { type: 'paragraph', text: PENDING_CLAUSE },
      { type: 'heading', text: 'Managing Your Preferences' },
      { type: 'paragraph', text: PENDING_CLAUSE },
    ],
  },
] as const;

/**
 * Development accounts for the two roles that can be handed out freely.
 *
 * The password is the same for both and is not a secret. The seed refuses to
 * run against anything but a local database precisely so this can stay simple.
 *
 * No admin here. That one's address and password come from
 * `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`, through
 * the same `ensureBootstrapAdmin` the API runs at startup, so there is one
 * answer to "what is the admin password" rather than one for a developer's
 * machine and another everywhere else.
 */
export const SEED_PASSWORD = 'seed-password-1234';

export const USERS = [
  {
    email: 'analyst@example.test',
    role: 'user',
    displayName: 'Seed Analyst',
  },
  {
    email: 'consumer@example.test',
    role: 'user',
    displayName: 'Seed Consumer',
  },
] as const;

/**
 * The two awards the Awards page draws.
 *
 * `scope_basis` is what the page keys off, not the code: a provincially scoped
 * award becomes the grid of winners, a nationally scoped one becomes the plate
 * underneath it.
 */
export const AWARD_CATEGORIES = [
  {
    code: 'top_per_province',
    name: 'Provincial recognition',
    description:
      'Recognising a municipality in each province for sustained progress over the reporting period.',
    scopeBasis: 'provincial',
  },
  {
    code: 'top_municipality',
    name: 'National recognition',
    description: 'Recognising one municipality for sustained progress nationally.',
    scopeBasis: 'national',
  },
] as const;

/**
 * Who won what, for the current period.
 *
 * Only the two municipalities this seed scores can win anything, so seven of
 * the nine provinces have no winner. That is the honest state of the fixture
 * rather than a gap: the page draws whatever provinces it is given, and an
 * invented winner in Limpopo would be a number somebody eventually quotes.
 *
 * `province` is the abbreviation for a provincial award and null for a
 * national one, which is the same rule `municipality_award.province_id`
 * follows.
 */
export const AWARDS = [
  {
    category: 'top_per_province',
    province: 'EC',
    municipality: 'EC108',
    citation:
      'A second consecutive clean audit, and a steadily improving governance trajectory.',
  },
  {
    category: 'top_per_province',
    province: 'WC',
    municipality: 'CPT',
    citation:
      'Institutional capacity and investor readiness well ahead of the national picture.',
  },
  {
    category: 'top_municipality',
    province: null,
    municipality: 'EC108',
    citation:
      'The highest overall SCI in the country, on the back of sustained audit and financial management gains.',
  },
] as const;
