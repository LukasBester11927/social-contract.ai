-- The pillars under the client's current names, in the client's order, each
-- with the one-line definition the dashboard shows in its tooltip.
--
-- An update rather than an insert: on a fresh database the table is still
-- empty here, and the seed or `live-reference.sql` writes the same rows
-- afterwards. Only the register changes. `sci_pillar_score.weight_applied`
-- keeps the weight each import was scored on, so no published score moves.
UPDATE "pillar" AS p
SET "name" = v.name, "description" = v.description, "display_order" = v.display_order
FROM (
  VALUES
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
) AS v (code, name, description, display_order)
WHERE p."code" = v.code;
