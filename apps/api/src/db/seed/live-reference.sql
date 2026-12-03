-- Reference data a live deployment cannot run without.
--
-- `npm run db:seed` is for a developer's machine: it refuses a remote host,
-- writes two accounts with a published password and invents four years of
-- Cape Town. This file is the part of it that is fact rather than fixture,
-- for a fresh production or sandbox database after `db:migrate`:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/src/db/seed/live-reference.sql
--
-- What is here and why each one is load bearing:
--
--   country, province      The admin municipality form picks a province, and
--                          every provincial scope hangs off one.
--   municipality_type      Same form, and the picker's type filter.
--   score_band             `loadBands` reads these to band every pillar and
--                          headline. Without them a score has no band.
--   pillar                 The SCI workbook importer matches each sheet to a
--                          pillar by name or by the codes in PILLAR_ALIASES.
--                          An empty table refuses every workbook.
--   index_scope            The national and nine provincial scopes. The
--                          provincial and national averages are looked up
--                          against them; a municipality's own scope is created
--                          by POST /admin/municipalities, not here.
--   award_category         The vocabulary the Awards page is drawn from.
--   content_page           The three legal pages, which the web app fetches by
--                          slug and 404s without.
--
-- Deliberately not here: municipalities, reporting periods, metrics and scores
-- (the admin screens and uploads create those), scorecard models (nothing
-- reads them at runtime, and the SCI workbook picks no model), and any account
-- (`ensureBootstrapAdmin` creates the admin from ADMIN_EMAIL and
-- ADMIN_PASSWORD when the API boots).
--
-- Safe to run more than once. Reference rows are upserted on their natural key,
-- so a re-run brings names and thresholds back in line with this file. Content
-- pages are only ever inserted: once a page exists its copy belongs to whoever
-- edited it, and a re-run must not put the placeholder text back.
--
-- Mirrors `reference.ts` and the pillar list in `data/workbooks.ts`. Change one
-- and change the other, or the dev site and the live one band differently.

begin;

-- ---------------------------------------------------------------------------
-- Geography
-- ---------------------------------------------------------------------------

insert into country (iso_code, name, slug, currency_code)
values ('ZA', 'South Africa', 'south-africa', 'ZAR')
on conflict (iso_code) do update
  set name = excluded.name,
      currency_code = excluded.currency_code;

insert into province (country_id, code, abbreviation, name, slug, display_order)
select c.id, v.code, v.abbreviation, v.name, v.slug, v.display_order
from country c
cross join (
  values
    ('ZA-EC',  'EC',  'Eastern Cape',  'eastern-cape',  1),
    ('ZA-FS',  'FS',  'Free State',    'free-state',    2),
    ('ZA-GP',  'GP',  'Gauteng',       'gauteng',       3),
    ('ZA-KZN', 'KZN', 'KwaZulu-Natal', 'kwazulu-natal', 4),
    ('ZA-LP',  'LP',  'Limpopo',       'limpopo',       5),
    ('ZA-MP',  'MP',  'Mpumalanga',    'mpumalanga',    6),
    ('ZA-NC',  'NC',  'Northern Cape', 'northern-cape', 7),
    ('ZA-NW',  'NW',  'North West',    'north-west',    8),
    ('ZA-WC',  'WC',  'Western Cape',  'western-cape',  9)
) as v (code, abbreviation, name, slug, display_order)
where c.iso_code = 'ZA'
on conflict (code) do update
  set abbreviation = excluded.abbreviation,
      name = excluded.name,
      display_order = excluded.display_order;

-- Municipal Structures Act categories A, B and C.
insert into municipality_type (code, name, short_label, category_letter, display_order)
values
  ('metro',    'Metropolitan municipality', 'Metro',    'A', 1),
  ('local',    'Local municipality',        'Local',    'B', 2),
  ('district', 'District municipality',     'District', 'C', 3)
on conflict (code) do update
  set name = excluded.name,
      short_label = excluded.short_label,
      category_letter = excluded.category_letter,
      display_order = excluded.display_order;

-- ---------------------------------------------------------------------------
-- Scoring vocabulary
-- ---------------------------------------------------------------------------

-- The bands meet at two decimals: 8.49 then 8.50. `bandFor` is handed a score
-- already rounded to two places, so nothing falls in the gap.
insert into score_band (code, name, min_score, max_score, colour_token, display_order)
values
  ('exceptional', 'Exceptional', 8.50, 10.00, 'green-700', 1),
  ('strong',      'Strong',      7.50,  8.49, 'green-500', 2),
  ('functional',  'Functional',  6.00,  7.49, 'amber-500', 3),
  ('at_risk',     'At risk',     0.00,  5.99, 'red-500',   4)
on conflict (code) do update
  set name = excluded.name,
      min_score = excluded.min_score,
      max_score = excluded.max_score,
      colour_token = excluded.colour_token,
      display_order = excluded.display_order;

-- The codes are what PILLAR_ALIASES in `sci-workbook.validate.ts` resolves a
-- sheet name to, so they cannot be renamed here without renaming them there.
-- The names can: the importer tries the register's name first and falls back
-- to the aliases, which still carry every earlier name. The description is the
-- definition the dashboard shows in each pillar's tooltip.
insert into pillar (code, name, description, display_order)
values
  ('audit_outcomes', 'Audit Outcomes',
   'How clean the municipality''s books and reporting are, according to the Auditor-General.', 1),
  ('procurement_scm', 'Procurement & Supply Chain Management',
   'Whether the municipality buys goods and services fairly, competitively and without waste or irregular spending.', 2),
  ('financial_management', 'Financial Management',
   'Whether the municipality can pay its bills, collect revenue and stay solvent over time.', 3),
  ('administrative_capacity', 'Administrative Capacity',
   'Whether it has the people, leadership, systems and plans to run effectively.', 4),
  ('transparency_accountability', 'Transparency & Accountability',
   'How openly it reports, how it is held to account, and how residents are involved.', 5),
  ('service_delivery', 'Service Delivery',
   'Whether residents reliably get water, sanitation, electricity, waste removal and roads, and whether infrastructure is maintained.', 6),
  ('economic_competitiveness', 'Economic Competitiveness',
   'How attractive and supportive the municipality is for business, jobs and investment.', 7),
  ('spatial_equity', 'Livability & Equity',
   'The quality of life residents experience, including poverty, inequality, safety and access to opportunity.', 8)
on conflict (code) do update
  set name = excluded.name,
      description = excluded.description,
      display_order = excluded.display_order;

-- ---------------------------------------------------------------------------
-- National and provincial scopes
-- ---------------------------------------------------------------------------

-- No conflict target: a scope is unique on its slug and, separately, on the
-- partial index for its type, and either one already holding the row means
-- there is nothing to do.
insert into index_scope (scope_type, country_id, slug, display_name)
select 'national', c.id, 'south-africa', 'South Africa'
from country c
where c.iso_code = 'ZA'
on conflict do nothing;

insert into index_scope (scope_type, country_id, province_id, slug, display_name)
select 'provincial', p.country_id, p.id, p.slug, p.name
from province p
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Awards
-- ---------------------------------------------------------------------------

-- The page keys off scope_basis rather than the code: a provincial category
-- becomes the grid of winners, a national one the plate underneath it.
insert into award_category (code, name, description, scope_basis, display_order)
values
  (
    'top_per_province',
    'Provincial recognition',
    'Recognising a municipality in each province for sustained progress over the reporting period.',
    'provincial',
    1
  ),
  (
    'top_municipality',
    'National recognition',
    'Recognising one municipality for sustained progress nationally.',
    'national',
    2
  )
on conflict (code) do update
  set name = excluded.name,
      description = excluded.description,
      scope_basis = excluded.scope_basis,
      display_order = excluded.display_order;

-- ---------------------------------------------------------------------------
-- Legal pages
-- ---------------------------------------------------------------------------

-- The privacy policy is the client's final text. The terms and the cookies
-- policy still carry the placeholder clause from `reference.ts`, which says in
-- plain words that it has not been written, rather than inventing liability
-- terms nobody approved. Replace them before launch.
insert into content_page (slug, title, page_type, body, meta_title, status, published_at)
values
  (
    'terms-of-use',
    'Terms & Conditions',
    'legal',
    $body${
  "blocks": [
    {
      "type": "paragraph",
      "text": "By accessing or using our website and services, you agree to comply with and be bound by the following terms and conditions. Please read them carefully."
    },
    {
      "type": "heading",
      "text": "Permitted Use of the Website"
    },
    {
      "type": "paragraph",
      "text": "This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live."
    },
    {
      "type": "heading",
      "text": "Accounts and Access to Reports"
    },
    {
      "type": "paragraph",
      "text": "This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live."
    },
    {
      "type": "heading",
      "text": "Intellectual Property"
    },
    {
      "type": "paragraph",
      "text": "This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live."
    },
    {
      "type": "heading",
      "text": "Accuracy of the Index"
    },
    {
      "type": "paragraph",
      "text": "This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live."
    },
    {
      "type": "heading",
      "text": "Limitation of Liability"
    },
    {
      "type": "paragraph",
      "text": "This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live."
    },
    {
      "type": "heading",
      "text": "Governing Law"
    },
    {
      "type": "paragraph",
      "text": "This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live."
    }
  ]
}$body$::jsonb,
    'Terms & Conditions',
    'published',
    now()
  ),
  (
    'privacy-policy',
    'Privacy Policy',
    'legal',
    $body${
  "blocks": [
    {
      "type": "heading",
      "text": "1. About This Policy"
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai is a South African GovTech and governance intelligence platform that uses public data, research, data analytics and advanced technologies to improve the measurement, understanding and performance of governance."
    },
    {
      "type": "paragraph",
      "text": "Transparency and accountability are central to the purpose of social-contract.ai. The same principles apply to the way in which we handle information."
    },
    {
      "type": "paragraph",
      "text": "This Privacy Policy explains how social-contract.ai collects, obtains, uses, stores, analyses, shares and protects personal information when individuals use our website, platform, client portals, publications, citizen-feedback functionality or otherwise interact with us."
    },
    {
      "type": "paragraph",
      "text": "Where the Protection of Personal Information Act 4 of 2013 (\"POPIA\") applies, personal information will be processed in accordance with POPIA and other applicable South African law."
    },
    {
      "type": "heading",
      "text": "2. Use of Public Data"
    },
    {
      "type": "paragraph",
      "text": "A central function of social-contract.ai is to collect, organise, standardise, compare and analyse information concerning government, municipalities, public institutions, economic conditions, infrastructure, service delivery and governance."
    },
    {
      "type": "paragraph",
      "text": "A substantial proportion of the information used by social-contract.ai consists of data and records that have been published, disclosed or otherwise lawfully made publicly accessible by public bodies in accordance with applicable legislation, regulations, statutory reporting requirements, official reporting frameworks and public-sector transparency obligations."
    },
    {
      "type": "paragraph",
      "text": "Sources may include information published or lawfully made available by:"
    },
    {
      "type": "list",
      "items": [
        "Municipalities;",
        "Provincial and national government departments;",
        "National Treasury and provincial treasuries;",
        "the Auditor-General of South Africa;",
        "Statistics South Africa;",
        "Regulatory and oversight bodies;",
        "Other organs of state and public entities; and",
        "Other lawful public and institutional sources."
      ]
    },
    {
      "type": "paragraph",
      "text": "Depending on the analysis, source materials may include annual financial statements, budgets, statutory financial reports, audit outcomes, Integrated Development Plans, performance reports, procurement information, infrastructure and service-delivery information, demographic and economic statistics, policies, plans, spatial information and other official records."
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai uses technology to make this information more accessible, structured, comparable and useful for governance, accountability, research and evidence-based decision-making."
    },
    {
      "type": "paragraph",
      "text": "The fact that information is publicly accessible does not automatically place personal information outside the protection of POPIA. Where public records contain personal information, social-contract.ai will process that information only where there is an appropriate lawful basis and in accordance with applicable data-protection requirements."
    },
    {
      "type": "paragraph",
      "text": "We will not knowingly circumvent lawful access restrictions, confidentiality protections or statutory restrictions in order to obtain information."
    },
    {
      "type": "heading",
      "text": "3. Information Collected Directly From Users"
    },
    {
      "type": "paragraph",
      "text": "In addition to public and institutional data, we may collect personal information directly from individuals who interact with social-contract.ai."
    },
    {
      "type": "paragraph",
      "text": "Depending on the interaction, this may include:"
    },
    {
      "type": "list",
      "items": [
        "name and surname;",
        "email address and telephone number;",
        "employer, organisation and professional position;",
        "account and login information;",
        "membership or client information;",
        "enquiries and correspondence;",
        "information submitted through contact forms;",
        "citizen-feedback responses;",
        "neighbourhood or general geographic information voluntarily supplied through citizen feedback;",
        "occupation or employment category voluntarily supplied through citizen feedback;",
        "IP address, browser, device and technical information;",
        "records relating to use of our website or platform; and",
        "other information voluntarily provided to us."
      ]
    },
    {
      "type": "paragraph",
      "text": "We seek to collect only information that is reasonably necessary for the relevant purpose."
    },
    {
      "type": "heading",
      "text": "4. Citizen Feedback"
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai may invite citizens to provide structured feedback about their neighbourhoods and their experience of municipal services."
    },
    {
      "type": "paragraph",
      "text": "Feedback may include information relating to:"
    },
    {
      "type": "list",
      "items": [
        "the neighbourhood in which the respondent resides;",
        "occupation or type of work;",
        "roads, pavements, streetlights and street signs;",
        "environmental cleanliness and public spaces;",
        "water reliability; and",
        "electricity supply and public lighting."
      ]
    },
    {
      "type": "paragraph",
      "text": "The purpose of this functionality is to develop a better understanding of lived experience and to compare citizen experience, where appropriate, with official municipal and governance information."
    },
    {
      "type": "paragraph",
      "text": "Citizen feedback may be aggregated, analysed geographically and compared over time."
    },
    {
      "type": "paragraph",
      "text": "Where reasonably practicable, published citizen-feedback analysis will be aggregated or de-identified. social-contract.ai does not intend to publicly identify individual respondents through its citizen-feedback reporting."
    },
    {
      "type": "paragraph",
      "text": "Citizen feedback is not an emergency, fault-reporting or law-enforcement service. Urgent service failures, emergencies or criminal matters should be reported through the appropriate official channels."
    },
    {
      "type": "heading",
      "text": "5. Lawful Basis and Purposes of Processing"
    },
    {
      "type": "paragraph",
      "text": "Where POPIA applies, social-contract.ai will process personal information only where permitted by law."
    },
    {
      "type": "paragraph",
      "text": "Depending on the circumstances, processing may be necessary because:"
    },
    {
      "type": "list",
      "items": [
        "the individual has consented;",
        "processing is necessary for the performance or conclusion of a contract;",
        "processing complies with an obligation imposed by law;",
        "processing protects a legitimate interest of the individual;",
        "processing is necessary for the proper performance of a public-law duty by a public body; or",
        "processing is necessary for pursuing the legitimate interests of social-contract.ai or a third party, subject to applicable legal requirements."
      ]
    },
    {
      "type": "paragraph",
      "text": "Information may be processed to:"
    },
    {
      "type": "list",
      "items": [
        "operate and secure the social-contract.ai website and platform;",
        "create and administer user accounts;",
        "provide client and member portals;",
        "provide dashboards, research, reports, publications and analytical services;",
        "administer memberships and client relationships;",
        "communicate with users, clients, municipalities, businesses and partners;",
        "respond to enquiries;",
        "conduct governance, municipal, economic and public-interest research;",
        "develop and maintain the Social Contract Index;",
        "analyse municipal and institutional performance;",
        "analyse citizen experience;",
        "produce aggregated statistics and benchmarking;",
        "improve our datasets, methodologies and products;",
        "develop technological and analytical capabilities;",
        "detect fraud, misuse and security threats;",
        "comply with legal, regulatory and contractual requirements; and",
        "establish, exercise or defend legal rights."
      ]
    },
    {
      "type": "heading",
      "text": "6. Data Analytics, Automation and Artificial Intelligence"
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai may use data analytics, statistical methods, automation, machine learning, artificial intelligence and other advanced technologies to process and analyse information."
    },
    {
      "type": "paragraph",
      "text": "These technologies may be used to:"
    },
    {
      "type": "list",
      "items": [
        "organise and standardise public information;",
        "compare municipalities and institutions;",
        "identify trends, patterns and anomalies;",
        "monitor changes over time;",
        "identify governance and service-delivery risks;",
        "support benchmarking;",
        "generate analytical insights;",
        "improve data quality;",
        "support research; and",
        "assist users and decision-makers in understanding complex information."
      ]
    },
    {
      "type": "paragraph",
      "text": "Technology is used to support governance intelligence and decision-making. Where POPIA or other applicable law restricts decisions based solely on automated processing that have legal or similarly significant consequences for an individual, social-contract.ai will comply with those restrictions and applicable safeguards."
    },
    {
      "type": "heading",
      "text": "7. Data Quality, Sourcing and Right of Reply"
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai seeks to use credible and authoritative sources and to maintain consistent, transparent and reproducible methodologies."
    },
    {
      "type": "paragraph",
      "text": "However, public and third-party information may be incomplete, delayed, subsequently revised or contain errors."
    },
    {
      "type": "paragraph",
      "text": "Where reasonably appropriate, social-contract.ai may:"
    },
    {
      "type": "list",
      "items": [
        "identify the source and reporting period of information;",
        "disclose material data limitations;",
        "correct verified errors;",
        "distinguish source data from social-contract.ai analysis; and",
        "provide municipalities or institutions with an opportunity to supply corrections, additional context or a right of reply."
      ]
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai does not alter official source records. Corrections to social-contract.ai datasets or analysis do not amend the underlying government record."
    },
    {
      "type": "heading",
      "text": "8. Client and Member Portals"
    },
    {
      "type": "paragraph",
      "text": "Clients and members may receive access to restricted areas of the platform."
    },
    {
      "type": "paragraph",
      "text": "We may process account information, authentication information and records of account activity for purposes including security, administration, service provision, auditing and improvement of the platform."
    },
    {
      "type": "paragraph",
      "text": "Users are responsible for protecting their login credentials and must notify social-contract.ai if they reasonably suspect unauthorised use of their account."
    },
    {
      "type": "heading",
      "text": "9. Sharing of Personal Information"
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai does not sell personal information."
    },
    {
      "type": "paragraph",
      "text": "Personal information may be disclosed where reasonably necessary to:"
    },
    {
      "type": "list",
      "items": [
        "technology, hosting, cloud, authentication, cybersecurity, analytics or communications providers acting on our behalf;",
        "contractors and service providers supporting the platform;",
        "professional advisers including lawyers, accountants and auditors;",
        "regulators, courts, law-enforcement agencies or public authorities where disclosure is lawfully required;",
        "counterparties where necessary to perform an agreement; or",
        "a purchaser, investor, successor or relevant counterparty in connection with a lawful financing, restructuring, merger, acquisition or transfer of all or part of the business, subject to appropriate safeguards."
      ]
    },
    {
      "type": "paragraph",
      "text": "Operators processing personal information on our behalf will be required, where applicable, to process it subject to appropriate confidentiality and security obligations."
    },
    {
      "type": "heading",
      "text": "10. Local Data Governance"
    },
    {
      "type": "paragraph",
      "text": "Technology and cloud services applied should primarily be stored inside South Africa, unless otherwise specified by technology service providers."
    },
    {
      "type": "paragraph",
      "text": "Where POPIA applies to a cross-border transfer of personal information, social-contract.ai will take reasonable steps to ensure that the transfer is permitted under applicable law and subject to appropriate protections."
    },
    {
      "type": "heading",
      "text": "11. Security"
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai will take appropriate and reasonable technical and organisational measures to safeguard personal information in its possession or under its control against loss, damage, unauthorised destruction, unlawful access or unlawful processing."
    },
    {
      "type": "paragraph",
      "text": "Measures may include, where appropriate:"
    },
    {
      "type": "list",
      "items": [
        "authentication and access controls;",
        "role-based permissions;",
        "encryption or secure transmission;",
        "backups;",
        "logging and monitoring;",
        "cybersecurity controls;",
        "restrictions on employee and contractor access; and",
        "security obligations imposed on relevant service providers."
      ]
    },
    {
      "type": "paragraph",
      "text": "No internet-connected system can guarantee absolute security."
    },
    {
      "type": "paragraph",
      "text": "Where a security compromise involving personal information occurs, social-contract.ai will respond and provide notifications where required by applicable law."
    },
    {
      "type": "heading",
      "text": "12. Retention"
    },
    {
      "type": "paragraph",
      "text": "Personal information will not be retained for longer than is permitted or reasonably necessary for the purpose for which it was collected or subsequently lawfully processed, subject to applicable legal, contractual, evidentiary, research and regulatory requirements."
    },
    {
      "type": "paragraph",
      "text": "Where appropriate, information may be de-identified or aggregated for longer-term statistical, historical, methodological or longitudinal analysis."
    },
    {
      "type": "heading",
      "text": "13. Data-Subject Rights"
    },
    {
      "type": "paragraph",
      "text": "Subject to POPIA and other applicable law, individuals may be entitled to:"
    },
    {
      "type": "list",
      "items": [
        "ask whether social-contract.ai holds personal information about them;",
        "request access to personal information;",
        "request correction or deletion of inaccurate, irrelevant, excessive, outdated, incomplete, misleading or unlawfully obtained information;",
        "object to certain processing on grounds permitted by law;",
        "withdraw consent where consent is the relevant basis for processing;",
        "object to certain direct marketing;",
        "lodge a complaint with the Information Regulator; and",
        "exercise other rights available under applicable law."
      ]
    },
    {
      "type": "paragraph",
      "text": "Requests may be sent to contact@social-contract.ai."
    },
    {
      "type": "paragraph",
      "text": "We may require reasonable verification of identity before fulfilling a request."
    },
    {
      "type": "heading",
      "text": "14. Direct Marketing and Communications"
    },
    {
      "type": "paragraph",
      "text": "Where social-contract.ai conducts direct electronic marketing, it will do so in accordance with applicable law."
    },
    {
      "type": "paragraph",
      "text": "Recipients will be provided with an appropriate method of opting out where required."
    },
    {
      "type": "paragraph",
      "text": "This does not prevent social-contract.ai from sending necessary operational, contractual, account, security or service-related communications."
    },
    {
      "type": "heading",
      "text": "15. Cookies"
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai may use cookies and similar technologies for platform operation, security, authentication, preferences and analytics."
    },
    {
      "type": "paragraph",
      "text": "Further information appears in our Cookie Policy."
    },
    {
      "type": "heading",
      "text": "16. Third-Party Websites"
    },
    {
      "type": "paragraph",
      "text": "The platform may contain links to third-party websites or services."
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai does not control and is not responsible for the privacy, security or content practices of independent third parties."
    },
    {
      "type": "heading",
      "text": "17. Children"
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai is not directed at children and does not intentionally seek to build identifiable profiles of children through its public-facing services."
    },
    {
      "type": "paragraph",
      "text": "Where personal information relating to children is processed, social-contract.ai will comply with the additional requirements imposed by applicable law."
    },
    {
      "type": "heading",
      "text": "18. Changes to This Policy"
    },
    {
      "type": "paragraph",
      "text": "This Privacy Policy may be amended to reflect changes to social-contract.ai's services, technology, processing activities or legal obligations."
    },
    {
      "type": "paragraph",
      "text": "The current version and effective date will be published on the website."
    },
    {
      "type": "heading",
      "text": "19. Contact"
    },
    {
      "type": "paragraph",
      "text": "Privacy enquiries and data-subject requests may be directed to:"
    },
    {
      "type": "paragraph",
      "text": "social-contract.ai, contact@social-contract.ai"
    },
    {
      "type": "paragraph",
      "text": "The identity and contact particulars of the legal entity responsible for operating social-contract.ai and its Information Officer will be published or made available as required by applicable law."
    }
  ]
}$body$::jsonb,
    'Privacy Policy',
    'published',
    now()
  ),
  (
    'cookies-policy',
    'Cookies Policy',
    'legal',
    $body${
  "blocks": [
    {
      "type": "paragraph",
      "text": "This policy describes the cookies and similar technologies this website uses, what each one is for, and how to control them."
    },
    {
      "type": "heading",
      "text": "What Cookies Are"
    },
    {
      "type": "paragraph",
      "text": "This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live."
    },
    {
      "type": "heading",
      "text": "Cookies We Set"
    },
    {
      "type": "paragraph",
      "text": "This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live."
    },
    {
      "type": "heading",
      "text": "Third Party Cookies"
    },
    {
      "type": "paragraph",
      "text": "This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live."
    },
    {
      "type": "heading",
      "text": "Managing Your Preferences"
    },
    {
      "type": "paragraph",
      "text": "This clause is still with our legal advisers and has not been written yet. It will be published here before the service goes live."
    }
  ]
}$body$::jsonb,
    'Cookies Policy',
    'published',
    now()
  )
on conflict (slug) do nothing;

commit;
