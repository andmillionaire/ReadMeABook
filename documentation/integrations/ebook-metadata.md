# Ebook Metadata Providers (Ebook Search)

**Status:** ✅ Implemented | Indexer-first search; catalogue providers are a fallback only

## Overview
Audible only lists titles published as audiobooks, so ebook-only books are unfindable through audiobook search. Ebook search queries a book-metadata provider instead. Metadata only — acquisition is unchanged (indexer search by title, falling back to title + author).

## Search Source

**Ebook search queries the indexers first, not a metadata catalogue.** A catalogue lists books that may not be obtainable; the indexer lists exactly what can be downloaded.

| Order | Source |
|---|---|
| 1 | `ebook-indexer-search.service.ts` — Prowlarr ebook categories (MyAnonamouse), 3 pages, relevance-ranked |
| 2 | Metadata catalogue, only when the indexers return nothing |

The response carries `source: 'indexer' | 'catalogue'` so the caller knows which answered.

### Release parsing
`src/lib/utils/ebook-release-parser.ts`. MyAnonamouse names are regular:

```
Dungeon Crawler Carl by Matt Dinniman [ENG / AZW3 EPUB MOBI]
Dungeon Crawler Carl by Matt Dinniman [FRE / EPUB] [VIP]
```

- Trailing bracket groups are stripped; a 2-3 letter token before `/` is the language, known tokens after it are formats
- Title/author split on the **last** `" by "`, so titles containing the word survive
- Unparseable names degrade to title-only rather than inventing an author
- `bookKey` = normalized `author::title`; `sourceKey` = `indexer:<slug>`

### Paging
**MyAnonamouse caps a search page at 20 hits regardless of `limit`.** Page 1 is fetched per group first; pages 2 and 3 (`offset` 20/40) follow **only if page 1 came back full**, in parallel. Every page is a live round trip to the tracker, so fetching all three unconditionally tripled the latency of a narrow search — "project hail mary" has one result and cost 5.8s that way. Pages are deduplicated by `guid`; a single page failing does not fail the search.

### Category filtering
MAM's Books tree contains things that are not ebooks and match common title words ("... For Concert Band Score"). Dropped before ranking:

| Dropped | Categories |
|---|---|
| Sheet music, tabs, music instruction | 100017, 100019, 100020, 100022, 100024, 100026, 100027, 100030, 100031, 100113, 100114, 100126 |
| Radio recordings | 100127, 100128, 100130, 100132 |
| Anything outside the Newznab Books tree (7000-7999) | e.g. 3030 audiobooks |

Releases reporting no categories are kept; the format filter still applies. Requires `TorrentResult.categories`, populated in `prowlarr.service.ts`.

### Collapsing releases into books
Many releases map to one book (languages, formats, re-ups). They are grouped by `bookKey`, keeping the best-seeded release's size and indexer, unioning formats and languages, and counting `releaseCount`. Books whose formats are all non-ebook (e.g. an MP3 rip) are dropped.

### Ranking — `src/lib/utils/ebook-relevance.ts`
**Seeders alone are a bad proxy for relevance.** A live "the lord of the rings" search put a 103-seeder cookbook first and the ten results after it were RPG sourcebooks and artbooks. Score instead:

| Term | Effect |
|---|---|
| coverage | share of (non-stopword) query tokens present in the title |
| concision | `qLen / (qLen + extraTitleTokens)` — penalises padded titles and long subtitles |
| exact title | +1.0 |
| title starts with the query | +0.35 |
| `seederBoost` | `min(0.12, log10(1+seeders)/30)` — tie-break only, never outranks relevance |

A zero-coverage title scores 0 no matter how well seeded. `collapseReleasesToBooks(releases, query?)` falls back to seeder order when no query is given.

**No cover lookup happens on this path.** Indexer releases carry no cover art, and a per-result metadata call sat on the critical path for ~10s (see Critical Issues). Indexer results render with the placeholder.

## Provider Selection (catalogue fallback)
`src/lib/services/ebook-metadata.service.ts`

| Condition | Provider |
|---|---|
| `GOOGLE_BOOKS_API_KEY` unset (default) | Open Library |
| `GOOGLE_BOOKS_API_KEY` set | Google Books, falling back to Open Library on an empty result |

**Why Open Library is the default:** keyless Google Books returns a blanket **HTTP 429** from most IPs — verified from the Unraid host, which got 429 in 0.08s on every attempt, i.e. rejection rather than throttling. Open Library needs no key.

⚠️ **Both catalogue providers are currently unreachable from the Unraid deployment** (see Critical Issues). The fallback is wired and correct but returns nothing there; indexer search is the only live source. `EBOOK_REQUEST_TIMEOUT_MS` is 5s so a dead provider cannot hold up a page.

## Key Details

### Open Library — `src/lib/integrations/open-library.service.ts`
- **Search:** `https://openlibrary.org/search.json?q=&page=&limit=20&fields=`
- **Work:** `https://openlibrary.org/works/<OLxxxW>.json`; authors are references, so the first author costs a second call to `/authors/<OLxxxA>.json`
- **Covers:** `https://covers.openlibrary.org/b/id/<cover_i>-L.jpg`
- **Identity:** `sourceKey` = `"openlibrary:<OLxxxW>"` — works only; `/books/<OLxxxM>` editions are skipped
- **`publisher` is deliberately excluded from the field list** — a work returns every edition's publisher, often hundreds of entries
- **User-Agent:** `ReadMeABook/1.0` (Open Library asks clients to identify themselves; deliberately generic, no user details)
- Pagination is 1-based `page`

### Google Books — `src/lib/integrations/google-books.service.ts`
- **API:** `https://www.googleapis.com/books/v1/volumes`; `GOOGLE_BOOKS_API_KEY` lifts the rate limit
- **Identity:** `sourceKey` = `"google:<volumeId>"`
- Paginates by `startIndex`, not page number
- Normalization: `http:` → `https:` and `&edge=curl` stripped from covers; `subtitle` appended as `"Title: Subtitle"`; ISBN_13 preferred

Both: 10s `AbortController` timeout; every failure degrades to empty results rather than throwing.

## API/Interfaces
Shared shape in `src/lib/integrations/ebook-provider.types.ts`:
`EbookSearchResultItem { sourceKey, title, author, description?, coverArtUrl?, year?, publisher?, pageCount?, isbn? }`

| Function | Returns |
|---|---|
| `searchEbookMetadata(query, page=1)` | `{ results, totalResults, hasMore }` |
| `getEbookMetadataBySourceKey(sourceKey)` | `EbookSearchResultItem \| null` |
| `SOURCE_KEY_PATTERN` | `/^(indexer:[a-z0-9-]+\|openlibrary:OL\d+W\|google:[A-Za-z0-9_-]+)$/` |

### Routes
- `GET /api/ebooks/search?q=<query>&page=<n>` → `{ success, query, results, totalResults, page, hasMore }`. Results carry `isRequested` / `requestStatus`, scoped to users sharing the caller's ebook destination.
- `POST /api/ebooks/request` body `{ sourceKey }` → `201 { success, requestId, status, needsApproval }`.
  Errors: `400` validation, `404` `book_not_found`/`user_not_found`, `409` `duplicate`, `503` `sources_disabled`.

## Data Model
`Audiobook.sourceKey String? @unique @map("source_key")` — identity for books not sourced from Audible. Audible rows keep `audibleAsin` and leave this NULL (Postgres permits many NULLs under a unique index).

**Why a new column:** `createRequestForUser` finds books with `findFirst({ audibleAsin })`. Passing `null` there matches *any* ASIN-less row, binding requests to an arbitrary book.

## Critical Issues
- **`openlibrary.org` refuses connections from the Unraid host** (instant `ECONNREFUSED` to 207.241.239.14; DNS is fine and a public resolver gives the same IP). `covers.openlibrary.org` is reachable, the search API is not. Combined with the keyless Google 429, **no catalogue provider works there**. This is what made ebook search take ~10.6s and still show placeholder covers: 20 concurrent cover lookups each hanging to the request timeout. Cover lookups were removed from the search path as a result; restoring covers needs a `GOOGLE_BOOKS_API_KEY` or a reachable provider.
- **MyAnonamouse does not carry Tolkien.** "the lord of the rings" returns 55 companions/RPG/art/cookbooks and zero novels; "the silmarillion" returns 0. No ranking change can surface a book the tracker does not list.
- `POST /api/ebooks/request` re-fetches metadata from the source instead of trusting the request body.
  For an `indexer:` key the search query is rebuilt **from the slug itself** and the result is accepted
  only if a returned book hashes back to the same sourceKey, so nothing the client sends is trusted.
- Ebook-search books do **not** appear on Authors or Series pages — those are ASIN-keyed.
- Provider metadata is looser than Audible's; `customSearchTerms` on the request covers titles the indexer cannot match.
- Cover hosts must be listed in `next.config.ts` `images.remotePatterns`: `covers.openlibrary.org`, `books.google.com`, `books.googleusercontent.com`.

## Frontend
- `src/components/search/SearchModeToggle.tsx` — Audiobooks / Ebooks radiogroup
- `src/components/ebooks/EbookGrid.tsx`, `EbookCard.tsx` — share `getGridClasses()` with `AudiobookGrid` so both modes look identical
- `src/lib/hooks/useEbookSearch.ts` — `useEbookSearch(query)`, `useRequestEbook()`
- `src/app/search/page.tsx` — only the active mode receives a non-empty query, so the idle hook never fetches

## Related: [ebook-sidecar.md](ebook-sidecar.md), [audible.md](audible.md), [../backend/database.md](../backend/database.md)
