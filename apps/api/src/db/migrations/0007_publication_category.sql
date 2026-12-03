-- Give the report library a subject taxonomy.
--
-- The publications page files each document under one of ten governance
-- themes and offers them as a category rail. Until now the only thing to
-- filter on was publication_type, which answers a different question: it says
-- whether a document is a report or a dataset, not what it is about.
--
-- Not the pillars. There are eight of those, they are weighted components of
-- the score, and two of the ten themes here (Public Scandals, Citizen Score)
-- have no pillar at all. Reusing pillar would have meant a rename in the
-- scorecard silently recategorising the library.
--
-- Nullable on purpose. A methodology note or a press release is about the
-- index itself and belongs under no theme, and backfilling the existing rows
-- with a guess would be worse than leaving them unfiled.
--
-- Hand-written, like 0003, 0005 and 0006. drizzle-kit generate cannot be used
-- here: the snapshot chain in meta/ stops at 0004, so it diffs against a
-- schema from before 0005 and emits a CREATE TABLE for every table those two
-- migrations added.

ALTER TABLE "publication" ADD COLUMN "category" varchar(60);
--> statement-breakpoint

-- The list is duplicated in PUBLICATION_CATEGORY_CODES_SQL in the Drizzle
-- schema and in PUBLICATION_CATEGORIES in @social-contracts/shared/api-types.
-- publication.spec.ts fails if those two drift; this constraint is the third
-- copy and the one the database enforces.
ALTER TABLE "publication" ADD CONSTRAINT "chk_publication_category" CHECK (
	"publication"."category" IS NULL OR "publication"."category" IN (
		'audit_outcomes',
		'financial_management',
		'procurement',
		'supply_chain_management',
		'ict',
		'wasteful_spending',
		'social_stability',
		'public_scandals',
		'livability',
		'citizen_score'
	)
);
--> statement-breakpoint

CREATE INDEX "idx_publication_category" ON "publication" USING btree ("category");
