# API endpoint plan

Status: proposal. Nothing here is built except auth.

This turns the Final UI prototype into a list of endpoints, in the order I
think we should build them, with the questions that block the rest. It is
meant to be read before any of this is written, argued with, and then used.

## How to read this

Every endpoint below exists because a screen needs it. None of them exist
because a table needs a CRUD wrapper.

Each endpoint links to the frame in the prototype that justifies it, so the
claim can be checked rather than taken on trust.

---

## 1. The scoring model

Two sample workbooks, one for Kouga Local Municipality
and one for the City of Cape Town Metro. They settle how the SCI is actually
calculated, and several endpoint decisions fall out of it.

**The SCI runs 0 to 10, not 0 to 100.** Each pillar is scored out of 10,
multiplied by a weight, and the weighted scores are summed. Kouga lands on
8.12, Cape Town on 8.1.

Kouga's six pillars:

| Pillar                              | Weight   | Score | Weighted |
| ----------------------------------- | -------- | ----- | -------- |
| Financial Management                | 0.25     | 7.1   | 1.775    |
| Audit Outcomes                      | 0.20     | 9.4   | 1.880    |
| Procurement and SCM                 | 0.20     | 8.7   | 1.740    |
| Service Delivery and Infrastructure | 0.20     | 7.2   | 1.440    |
| Administrative Efficiency           | 0.10     | 8.4   | 0.840    |
| Transparency and Accountability     | 0.05     | 8.9   | 0.445    |
|                                     | **1.00** |       | **8.12** |

The schema already agrees, at five separate points:
`chk_sci_score_range`, `chk_pillar_score_range`,
`chk_metric_value_score_range`, `chk_score_band_bounds` and
`chk_metric_definition_sci_scale` all cap at 10.

**The conversion rule, written down once.** The database and the API both
speak 0 to 10. Multiplying by 10 for display is a front-end concern and
happens nowhere else. Swartland is stored and returned as `6.80` and
rendered as "SCI 68". The award cards showing 8.93 are correct at the data
layer; they are inconsistent only with the other cards, which is a design
fix rather than a data one.

Two things the prototype says about scoring are simply wrong. The explainer
modal claims all metrics are "weighted equally" and produce "a final score
out of 100". Neither is true of the workbooks. Treat the copy as the error.

---

## 2. The card shape

Almost every public screen renders the same municipality card: name, type
(Local, District or Metro), seat town, province code, national rank, SCI
score, a colour band, and on ranking tables a trend arrow against the
previous period.

That is one row shape, joining `municipality`, `municipality_type`,
`province`, `sci_score` for the selected period, `score_band`, a computed
rank, and a lateral join to the prior period for the trend.

Getting this one query right pays for the whole Explore surface, and the
dashboard's benchmarking table and peer cards reuse it. It is the single
most valuable thing to build carefully.

---

## 3. Public endpoints

### GET /api/municipalities

The workhorse. It serves the explore list, search results, filter results,
the per-province carousels, recently viewed, the National Ranking table on
the Awards page, and the provincial benchmarking table inside the dashboard.
Seven screens, one endpoint.

| Param      | Meaning                                                    |
| ---------- | ---------------------------------------------------------- |
| `search`   | name search, from the search box                           |
| `type`     | `local`, `district`, `metro`                               |
| `province` | one or more codes, `WC,EC`                                 |
| `band`     | `failing`, `surviving`, `functional`                       |
| `year`     | reporting period, defaults to the latest published         |
| `sort`     | `name_asc`, `name_desc`, `score_desc`, `score_asc`, `rank` |
| `codes`    | explicit list, `CPT,BUF`, for recently viewed              |

Pagination uses the shared `PageQuery` and returns `Page<T>`, per section 7.

Recently viewed stays on the client. The browser remembers which codes it
has visited and asks for those cards through `codes=`. No server state, no
new table.

Screens:
[Explore home](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11530-372391),
[filter results](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11640-169870),
[National Ranking](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11530-372553),
[benchmarking table](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11593-61587)

### GET /api/provinces/stats

Provincial Reports and the Awards page from one query. Per province:
municipality count, provincial rank, average SCI, and the top-ranked
municipality, which is exactly the "Top municipality per province" award
card. Nine rows, one GROUP BY plus a best-per-province join.

Screens:
[Provincial Reports](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11530-372391),
[Awards](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11530-372553)

### GET /api/lookups

Provinces, score bands, published reporting periods and the metric
definitions in one response. Three or four tiny queries bundled, so a page
load does not spend four round trips filling dropdowns.

Screen:
[the filter row with dropdowns open](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11530-372391)

### POST /api/contact-enquiries

The contact form. `contact_enquiry` has been sitting in the schema since
Phase 1 waiting for it. Needs the same per-IP rate limiting already built
for register. The FAQ accordion on that page is editorial copy, not API
data.

Screen:
[Contact](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11565-104018)

### GET /api/municipalities/geo

A pin per municipality plus its score and band. Not blocked:
`municipality` already carries `latitude`, `longitude` (both
`numeric(9,6)`, range-checked) and `map_url`. Filled boundary shapes would
need real geometry, which is a separate conversation if the design ever
calls for it.

Screen:
[the Map button and Explore map flow](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11530-372391)

### GET /api/publications

A library of downloadable reports with a search box, category filters
mirroring the metrics, and per-document title, description, added date and
download link. Served from the ERD's `publication` table, which already has
`requires_purchase`, a cover asset and a file asset.

The list never carries a storage key. A card says whether this caller may
download (`canDownload`) and where its cover is (`coverUrl`), and the file
comes from `GET /api/publications/:slug/download`, which re-checks the account
and the entitlement and answers `{ url, filename, expiresAt }`: a URL signed
for that one object and a few minutes. The bytes go from storage to the
browser without passing through the API.

Screen:
[Publications](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11547-390762)

### GET /api/content/pages/:slug

Services and other editorial pages, from `content_page`. The Services page
also names the product line: municipal, provincial and national dashboards,
custom reports, an analytics portal, and Phase 2.

Screen:
[Services](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11530-372541)

### POST /api/citizen-feedback

A flow the first round of screens did not show. Any visitor can rate their
municipality through a survey wizard: pick a municipality, give an email,
pass a reCAPTCHA, then answer 1-to-10 questions such as "how would you rank
the quality of your life in your municipality this month?". Modelled in the
ERD as `citizen_survey` and friends. Neither workbook contains survey data,
so this is a genuinely separate pipeline from the import. See question 10.

Screen:
[the feedback wizard](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11530-375247)

### GET /api/pillars

Probably unnecessary. Walking the prototype showed "Understand our metrics"
is not a page but a four-step explainer modal with fixed copy. Static
front-end content covers it. An endpoint is only worth having if analysts
should be able to edit that copy, in which case it is a `content_page` and
not a pillars endpoint.

Screen:
[the explainer modal](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11574-112211)

---

## 4. Dashboard endpoints

Behind login. The municipal dashboard has four tabs, and each tab is one
endpoint, because each tab arrives as one screenful of related data.

### GET /api/profile/municipalities

The sidebar: which municipal dashboards this account can open, each with its
current score badge. Built, under `/profile` rather than the `/me` this plan
first sketched, next to the onboarding routes that are already there and
behind the same `requireAuth` and `requireVerified` pair.

It returns the whole published register to every signed-in account.
Ownership is the purchase question, number 1, and `entitlement` can already
carry an `index_scope_id`, so the filter is a join away; what is missing is
the decision about what a purchase grants. A filter written ahead of that
would lock people out of data nobody has decided to charge for.

The provincial half of the sidebar is not this endpoint. `GET
/api/provinces/stats` already returns all nine with their scores, and every
account can see them.

Screen:
[the dashboard sidebar](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11593-65558)

### GET /api/municipalities/:code/stats

The overview tab, and the GetMunicipalityStats example Rynhardt gave. One
response carrying:

- header: name, seat, province, type, SCI score and band, website link
- the stat cards: annual growth (`score.changePercent`, the year-on-year
  move as a percentage of the previous score) and report date. The national
  and provincial ranks that used to sit beside them are gone from both the
  response and the page
- the score chart series: this municipality, the provincial average, the
  national average
- the pillar scores with their band colours
- the service delivery tiles: citizen count, households, piped water,
  electricity, refuse removal, flush toilets, all from `metric_value`
- the narrative: `executive_judgement` plus the driver columns
- peer municipalities of similar size, with the gap to each

This is the largest response in the API, and the clearest illustration of
why the one-query rule exists. Built the naive way it is eight calls.

The public, not-yet-purchased version of the same page is a preview with a
summary paragraph, the SCI donut and Add to cart, so this endpoint
eventually needs a preview shape as well as a full one.

Screens:
[overview](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11593-65558),
[public preview](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11530-372397)

### GET /api/municipalities/:code/metrics/:metricKey

The metric evidence tab, one metric at a time: the score, the provincial and
national averages for the gauge, and the evidence block. That last part maps
onto `metric_value.evidence_text`, `interpretation` and `source_reference`,
which in turn map onto the workbook's 50-metric sheet.

Screen:
[metric evidence](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11584-366914)

### GET /api/municipalities/:code/action-plan

The action plan tab: recommendations grouped by theme with a projected score
uplift. Modelled in the ERD as `action_plan` and `action_plan_item`. Cape
Town's workbook has a Risks and Actions sheet that is probably the source;
Kouga has no equivalent.

Note the uplift shown in the design, "SCI 78+, +20", is on the 0-to-100
display scale. Stored, that is 7.8 and +2.0.

Screen:
[action plan](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11588-367183)

### Provincial benchmarking tab

No new endpoint. The ranking table is `GET /api/municipalities?province=WC`
with pagination, and the two ranking cards come from the stats response. The
Key Insights prose is `scope_insight`.

Screen:
[benchmarking](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11593-61587)

### GET /api/dashboards/national and GET /api/provinces/:code/stats

The two other sidebar entries. Neither is designed yet. Expect national and
provincial averages, band distribution, and top and bottom movers. Sketch
them when the frames land.

---

## 5. Admin endpoints

No admin screens exist in the prototype, so this section comes from the
schema and the SOW rather than from design. Roles follow the matrix in
`auth-api-design.md`.

The minimum role below was `analyst` on several rows when this was drafted.
`0011_two_user_roles` removed that tier, so everything here is `admin` now.
The rows are left naming what each endpoint actually needs rather than
flattened to one word: they are the shortlist a content role would take back
if one is reintroduced.

| Endpoint                                              | Purpose                                            | Minimum role |
| ----------------------------------------------------- | -------------------------------------------------- | ------------ |
| `POST /api/admin/imports`                             | Upload a workbook                                  | admin        |
| `POST /api/admin/municipalities/:code/metrics/import` | Upload one municipality's metric readings          | admin        |
| `GET /api/admin/imports`, `/:id`                      | Status plus row errors from `dataset_import_error` | admin        |
| `POST /api/admin/reporting-periods/:id/publish`       | Make a year public                                 | admin        |
| `GET/POST/PATCH /api/admin/content-pages`             | Edit editorial content                             | admin        |
| `GET /api/admin/enquiries`, `PATCH /:id`              | Read and answer enquiries                          | admin        |
| `GET/POST/PATCH /api/admin/publications`              | Manage the report library                          | admin        |
| `POST /api/admin/invitations` and the rest            | Already specified in the auth design               | admin        |
| `POST /api/admin/media`                               | Put a file in the bucket, public or private        | admin        |

### What is built: the publication management routes

Five routes, all under the admin gate the rest of this router uses:

| Route                                  | Purpose                              | Minimum role |
| -------------------------------------- | ------------------------------------ | ------------ |
| `GET /api/admin/publications`          | The library including drafts, paged  | admin        |
| `GET /api/admin/publications/:id`      | One document                         | admin        |
| `POST /api/admin/publications`         | Create a document, PDF and cover     | admin        |
| `PATCH /api/admin/publications/:id`    | Change one, and optionally its files | admin        |
| `DELETE /api/admin/publications/:id`   | Delete one outright                  | admin        |
| `GET /api/publications/:slug/download` | Sign a link to a published report    | any account  |

Admin throughout. These and the enquiry queue were the analyst role's whole
working surface: filing reports is content work rather than administration,
and unlike the user directory or the metric import the worst outcome of a
mistake is a document in the wrong category. Deletion is the exception that
was always admin, because it is the one operation that cannot be undone, and
it stays admin whatever happens to the roles above it.

Separate from `GET /api/publications` rather than a flag on it. The public
list serves published rows to anonymous visitors and withholds `fileKey`
behind an entitlement; this one serves drafts and archived rows to staff and
gates nothing. Folding the two together puts the paywall and the editing
surface in one function, and the bug that eventually ships from that is a
draft on the public site.

Create and update are `multipart/form-data`, because the PDF comes with them.
A two-step "create the row, then upload to it" leaves a publication with
nothing to download every time the second request never arrives, which is the
state `chk_publication_published` exists to make impossible. Every field
therefore arrives as a string, and the Zod schema coerces: `"false"` is
false, and an empty value means "clear this" on the fields that can be
cleared, which is the only null a form encoding has.

`publicationType`, `category` and `status` are validated against the same
lists the check constraints use, so a bad value is a 422 naming the field
rather than a 500 out of Postgres. Those lists are now
`PUBLICATION_TYPES`, `PUBLICATION_CATEGORIES` and `PUBLICATION_STATUSES` in
`libs/shared/api-types`, with copies in the schema file that
`publication.spec.ts` fails on if they drift.

Cover art rides along as an optional `cover` part on both, with its own
extension list and its own 5MB ceiling: a report and a thumbnail are not the
same kind of thing, and one limit for both would let a 20MB "thumbnail"
through. SVG is not accepted, because an SVG is a document that can carry
script and these are served back from the API's own origin. `clearCover=true`
removes one, since a file part has no empty value the way a text field does.

Two ways to remove a document, because they answer different questions.
`status=archived` withdraws something that was ever live: it comes off the
public list and the row stays, so `entitlement` and `product` keep resolving.
`DELETE` is for a draft uploaded by mistake, a duplicate, a test row, and it
really does delete the row, its assets and its bytes. What makes the hard one
safe is the guard rather than the row being unimportant:
`entitlement.publication_id` is `ON DELETE CASCADE`, so a delete would take
the record that somebody holds access with it, silently. An entitlement, live
or revoked, therefore makes it a 409 pointing at archiving. Revoked counts: a
revoked entitlement is the history of a refund. `product.publication_id` is
`ON DELETE RESTRICT` and is checked for the same reason, so the answer is a
409 naming the problem rather than a 500 out of a foreign key. The
`audit_log` row survives either way, because `entity_id` is a plain uuid with
no foreign key to anything.

### GET /api/publications/:slug/download

The public download, and the reason the library's `canDownload` finally means
something. Any signed-in account with a confirmed address, then the same rule
`listPublications` already advertises: a free document goes to anybody signed
in, a `requiresPurchase` one needs a live `entitlement`. Both live in one
function so the badge on the card and the answer at the door cannot disagree.

`requireVerified` and not `requireAuth` alone, for the reason every private
route has it: registration returns a working token before anybody has clicked
anything.

A link rather than the bytes, and a link that stops working. The API checks
the account, then signs a URL for that one object and answers
`{ url, filename, expiresAt }`; the browser fetches it straight from storage,
so a hundred readers cost a hundred signatures rather than a hundred file
transfers through this process. JSON and not a 302: the access token lives in
a signal and is attached by an interceptor, so a redirect followed by a plain
`<a href>` navigation would arrive with no `Authorization` header at all.

Only published documents, so a draft is a 404 even for an admin, and an
editor checks one through the `file.url` on the admin record.
`download_count` is incremented when the link is handed out, because the
fetch goes straight to the bucket and this process never hears about it.
Links issued is the closest honest thing.

### The cover, and what a response hands a client

A storage key is the first half of guessing another one, so none goes out.
`AdminPublicationRecord.file` and `.cover` each carry a `url` alongside the
key, and the public card carries `coverUrl` where it used to carry
`coverKey`; the key itself stays on the admin record, for support rather than
for fetching.

The URLs are the storage origin's, not this API's, and which kind you get
follows `media_asset.visibility`. A document is `private`, so its URL is
signed for `S3_SIGNED_URL_TTL` seconds and re-reading the record is how a
client gets a fresh one. Cover art is `public`, so its URL is durable and
cacheable, which is also what an og:image needs: a crawler fetching the page
days later has to find something that still works.

That is why a cover is the one thing a publication files under the `public/`
prefix. Cover art is how a locked document is advertised on a page anonymous
visitors can see, so the paywall stops at the PDF, and no route of ours needs
to stand in front of the art to make that true. A `requiresPurchase`
document's `coverUrl` is on the card for a stranger while its download is a 401.

Still to come here: nothing in the Angular app fetches any of it yet.

### What this needed: a bucket

`media_asset.storage_key` has been in the schema since Phase 2 and nothing
had ever written a byte: the seed invents keys like
`publications/<slug>.pdf` for files that do not exist. A PDF upload cannot
pretend, so `apps/api/src/storage/object-store.ts` is the seam, built the
same way `mail/mailer.ts` is, with `media/media.service.ts` owning the
pairing of bytes and row.

`S3_BUCKET` is the switch. Set it and objects land there: AWS in production,
the MinIO container from `docker-compose.dev.yml` in development. Tests get
`MemoryObjectStore`, and a deployment with no bucket gets one that throws on
every call rather than accepting an upload it has nowhere to put. MinIO
rather than a folder on disk, because a folder never exercises signing, the
credential chain or path-style addressing.

Keys are `<prefix>public/covers/<uuid>.png` and
`<prefix>private/publications/<uuid>.pdf`. The first segment is the whole
access model, one prefix for a bucket policy to be written against, and the
uuid is the asset's own id rather than the slug: a slug gets corrected and a
document gets a second edition, and neither should mean moving bytes.

### What is built: POST /api/admin/municipalities/:code/metrics/import

The import pipeline for one municipality and one date range.
`multipart/form-data`, the file in `file` and the first and last day it covers
in `periodStart` and `periodEnd` (`YYYY-MM-DD`, both inclusive), both `.xlsx`
and `.csv`. The dates are filed under the matching reporting period, created
if there is none. Data already on file for overlapping dates is superseded:
kept, but no longer read, and listed in `supersededPeriods` on the response.

Two file shapes go through this one route, and which it is comes from the
contents rather than from a field on the request. An admin holding a workbook
should not have to declare what kind it is, and being wrong would mean it was
read as the other shape and rejected row by row with nothing in the message
pointing at the cause. `format` on the response says which reader ran.

- **`flat`** is a sheet, or a CSV, of `metric_code,value` rows. It writes
  readings and nothing else, and it is what the two older client workbooks
  and a hand-typed correction are.
- **`sci_workbook`** is the SCI municipal intelligence dashboard: a summary
  sheet and one sheet per pillar. A sheet is recognised by stating a
  `Pillar Weight`, and everything on it is found by label rather than by cell
  address, because the prototype has already moved its metric table once.

The workbook shape writes considerably more than readings, because it states
considerably more:

| From the file                                                   | Lands on                      |
| --------------------------------------------------------------- | ----------------------------- |
| Every metric name, its unit and its source                      | `metric_definition`, upserted |
| Raw value, score, assessment, weights, evidence reference       | `metric_value`                |
| Pillar score, weight, data completeness, the two prose sections | `sci_pillar_score`            |
| The weighted sum of the pillars                                 | `sci_score`                   |
| Population, GDP, sectors, website                               | `municipality`                |

Four things about that worth knowing:

- **The workbook is the catalogue.** It names its eighty metrics and codes
  none of them, so a code is derived as `<pillar_code>.<slug of the name>`
  and the definition is upserted. Nothing else can create these rows, so
  refusing them as unknown metrics would mean the first upload of a new
  pillar could never succeed. It makes the metric name load bearing:
  renaming one in the workbook creates a new metric and orphans the old
  one's history.
- **The raw value is two columns.** Most readings are quantities and go in
  `metric_value.raw_value`; two of the eighty are scored off a phrase (an
  audit opinion, a five-year trend) and go in `raw_value_text`. Putting the
  phrase in `raw_value` would mean giving up the column every average and
  comparison is computed from.
- **The overall is derived, never read.** It is the sum of
  `pillar score x pillar weight`, on the 0 to 10 scale the column holds, not
  the `/100` figure printed on the summary sheet. A headline lifted from one
  cell can disagree with the pillars printed under it, and then nobody can
  say which is wrong.
- **Publication is not the file's decision.** `sci_score.is_published` is set
  on insert and left alone on update, so a first import into a draft period
  does not publish it and a re-import does not unpublish a period an admin
  has already released.

It was admin while the rest of this router took an analyst, and it is one of
the routes that should stay admin if a content role returns. Reading the
enquiry queue is clerical work; overwriting a municipality's published
readings is not, and there is no screen yet that shows what an import
changed.

Three decisions worth knowing before the general `POST /api/admin/imports`
lands, because that one should make the same ones:

- **All or nothing.** One bad row stops the file. Half a year of readings,
  with nothing on screen saying which half, costs more to unpick than a
  corrected upload costs to send.
- **A rejected file is a 200.** The request succeeded and the verdict is the
  payload: `ApiErrorBody.details` is `Record<string, string[]>`, which cannot
  carry a row number, an error code and the offending cell in a shape an admin
  screen can group by.
- **The attempt is recorded either way.** A `dataset_import` row and one
  `dataset_import_error` per complaint, so `GET /api/admin/imports/:id` has
  something to read when it is built.

Still to come: `workbook_template.sheet_map`, which is where a per-client
override of the sheet and header wording belongs once a second client's
workbook disagrees with this one. The reader carries its own alias lists
until then.

Not the ranks. Those are derived from the published register at read time in
`apps/api/src/municipalities/ranks.ts`, so importing them would give two
answers to one question. The `national_rank`, `provincial_rank`, `type_rank`
and `national_cohort_size` columns on `sci_score` are still there and still
unwritten; anything that starts filling them has to say which of the two
wins.

---

## 6. Build order

### Step 0: a seed script, before any endpoint

Every table these endpoints read from is empty. `GET /api/municipalities`
against an empty database returns `[]` whether the query is correct or
badly broken, so there is no way to tell the two apart. Building read
endpoints against nothing is building blind.

The seed inserts the nine provinces, the 257 municipalities with their
types, districts and seat towns (all public record), a scorecard model, the
pillar and metric definitions, and plausible scores across three reporting
periods.

This is not the import, and the two should not be confused. The seed is
roughly a day, depends on nothing, and doubles as the test fixture and as
how a new developer gets a working local database in one command. The
import is weeks.

The seed does have one dependency: it must choose a pillar and metric
taxonomy, and three incompatible ones currently exist. That is question 12,
and it needs answering first, or the seed bakes in the wrong shape and every
endpoint built on it inherits the mistake.

### Then the endpoints

| #   | Endpoint                                           | Why here                                                                                              |
| --- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | `GET /api/lookups`                                 | Nothing depends on it, everything uses it. Half a day.                                                |
| 2   | `GET /api/municipalities`                          | The card query. Four later screens reuse it.                                                          |
| 3   | `GET /api/municipalities/:code/stats`              | The overview tab and the public profile.                                                              |
| 4   | `GET /api/provinces/stats`                         | Provincial reports and awards together.                                                               |
| 5   | `GET /api/municipalities/:code/metrics/:metricKey` | The evidence tab. Reuses averages from step 3.                                                        |
| 6   | `POST /api/contact-enquiries`                      | Small and independent. Good filler while waiting on answers.                                          |
| 7   | `GET /api/publications`                            | Also small and independent.                                                                           |
| 8   | `GET /api/municipalities/geo`                      | Pins only, using data already in the table.                                                           |
| 9   | `GET /api/content/pages/:slug`                     | Editorial pages.                                                                                      |
| 10  | The import                                         | Largest piece. Sample workbooks in hand, but questions 12 to 16 decide whether it is weeks or months. |

Not in the list: `GET /api/me/dashboards`, the action plan, the national
dashboard, citizen feedback and pillars. Each is blocked on a question
below, and the first four trace back to the same one, which is how
ownership and purchasing work.

---

## 7. Conventions these endpoints must follow

The auth work set every one of these precedents. None is optional.

- **Shared types.** Every request and response shape goes in
  `../libs/shared/api-types`, as `auth-api-design.md` section 5 does. Nothing
  crossing the web and api boundary is defined twice.
- **Pagination.** Use the existing `Page<T>`, `PageMeta` and `PageQuery`
  from `../libs/shared/api-types/src/lib/pagination.ts`, with
  `DEFAULT_PAGE_SIZE` (25) and `MAX_PAGE_SIZE` (100). Not a bespoke total
  count.
- **Validation.** Query parameters get Zod schemas exactly as bodies do.
  Every filter on the municipalities endpoint is user input.
- **Caching.** The public read endpoints are where all the traffic lands,
  and published scores only change when a reporting period is published. So
  they are highly cacheable: ETags plus a sensible `Cache-Control`,
  invalidated on publish.
- **Bruno.** A request per endpoint under
  `../bruno-collections/social-contracts`, in a folder per resource, as Auth
  does.

---

## 8. Open questions

Numbers are stable. Where one is answered it keeps its number rather than
being deleted, because they get referenced by number in review.

### Answered

**3. Publications.** The ERD's `publication` table, with
`requires_purchase`, cover asset and file asset. This plan previously
proposed a worse design and has been corrected.

**4. Score scale.** 0 to 10, everywhere in the database and the API.
Display multiplication is a front-end concern. Section 1 has the detail.
An earlier revision of this plan called `score_band` and
`overall_score numeric(4,2)` bugs needing a migration. They are not, and
no migration is needed. Retracted.

**5. Chart granularity.** Annual, by financial year. Kouga's progression
sheet runs 2020/21 to 2024/25 with a score per pillar per year, and notes
that 2021 to 2023 are evidence-calibrated backcasts rather than published
scores. The dashboard's Jan-to-Dec chart has no data behind it. The period
label is a financial year, `2024/25`, which `reporting_period` must carry.

**11. A sample workbook.** Received, two of them. They raise more than they
close; see 12 to 16.

**17. Coordinates.** Not blocked. `municipality` has `latitude`,
`longitude` and `map_url` already, so a pin per municipality needs no new
data. This plan previously claimed the opposite in one place and has been
fixed.

### Still open

**1. The cart, entitlements and ownership.** The prototype has a working
[cart drawer](https://www.figma.com/proto/ac4oGBivuHsTnWWj0DrKLS/Final-UI---Social-Contract?page-id=11530%3A372239&node-id=11567-95193)
with priced products: municipal dashboard R 1,500, provincial R 2,500,
national R 3,500. The ERD models `entitlement` and `product`, so this is
Phase 2 rather than unmodelled. What is undecided is how buying actually
works: whether access is perpetual or bounded by `product.access_days`, who
takes the payment, and whether buying a provincial dashboard includes the
municipalities inside it. Those answers change what gets built.

**10. Citizen feedback.** Modelled as `citizen_survey` and friends. Neither
workbook contains survey data, so it is a separate pipeline from the
import. Undefined: whether responses feed the Citizen Score metric raw or
pass through analyst review first.

### Raised by the workbooks(Here is just the discrepancy from the 2 workbooks)

**12. Which metric taxonomy is real?** Three exist and none reconcile. The
prototype shows ten chips: Audit Outcomes, Financial Management,
Procurement, Supply Chain Management, ICT, Wasteful Spending, Social
Stability, Public Scandals, Livability, Citizen Score. Kouga has six
weighted pillars plus a 50-metric evidence sheet. Cape Town has eight
pillars plus its own 50. Four of the UI chips appear in neither workbook,
and three workbook pillars appear nowhere in the UI. This blocks the seed
script, which has to pick one, so it is the first thing to settle.
