# Google Books Integration (Ebook Search)

**Status:** ✅ Implemented | Metadata source for the ebook search mode

## Overview
Audible only lists titles published as audiobooks, so books released as ebooks only are unfindable through audiobook search. Ebook search queries Google Books instead. Metadata only — acquisition is unchanged (indexer search by title, falling back to title + author).

## Key Details
- **Service:** `src/lib/integrations/google-books.service.ts`
- **API:** `https://www.googleapis.com/books/v1/volumes` — no key required; `GOOGLE_BOOKS_API_KEY` (env, optional) only raises the rate limit
- **Page size:** 20. Google paginates by `startIndex`, not page number
- **Timeout:** 10s via `AbortController`; all failures degrade to empty results, never throw
- **Identity:** `sourceKey` = `"google:<volumeId>"`
- **Normalization:** `http:` → `https:` and `&edge=curl` stripped from cover URLs; `subtitle` appended as `"Title: Subtitle"`; authors joined with `", "`; ISBN_13 preferred over ISBN_10
- **No licence/country filtering** — out-of-print and region-locked titles still surface

## API/Interfaces

| Function | Returns |
|---|---|
| `searchEbooks(query, page=1)` | `{ results, totalResults, hasMore }` |
| `getEbookBySourceKey(sourceKey)` | `EbookSearchResultItem \| null` |

`EbookSearchResultItem`: `sourceKey, title, author, description?, coverArtUrl?, year?, publisher?, pageCount?, isbn?`

### Routes
- `GET /api/ebooks/search?q=<query>&page=<n>` → `{ success, query, results, totalResults, page, hasMore }`. Results carry `isRequested` / `requestStatus`, scoped to users sharing the caller's ebook destination.
- `POST /api/ebooks/request` body `{ sourceKey }` → `201 { success, requestId, status, needsApproval }`.
  Errors: `400` validation, `404` `book_not_found`/`user_not_found`, `409` `duplicate`, `503` `sources_disabled`.

## Data Model
`Audiobook.sourceKey String? @unique @map("source_key")` — identity for books not sourced from Audible. Audible rows keep `audibleAsin` and leave this NULL (Postgres permits many NULLs under a unique index).

**Why a new column:** `createRequestForUser` finds books with `findFirst({ audibleAsin })`. Passing `null` there matches *any* ASIN-less row, binding requests to an arbitrary book.

## Critical Issues
- `POST /api/ebooks/request` re-fetches metadata from the provider instead of trusting the request body, so a forged body cannot create arbitrary catalogue rows.
- Ebook-search books do **not** appear on Authors or Series pages — those are ASIN-keyed.
- Google Books metadata is looser than Audible's; `customSearchTerms` on the request covers titles the indexer cannot match.

## Frontend
- `src/components/search/SearchModeToggle.tsx` — Audiobooks / Ebooks radiogroup
- `src/components/ebooks/EbookGrid.tsx`, `EbookCard.tsx` — share `getGridClasses()` with `AudiobookGrid` so both modes look identical
- `src/lib/hooks/useEbookSearch.ts` — `useEbookSearch(query)`, `useRequestEbook()`
- `src/app/search/page.tsx` — only the active mode receives a non-empty query, so the idle hook never fetches

## Related: [ebook-sidecar.md](ebook-sidecar.md), [audible.md](audible.md), [../backend/database.md](../backend/database.md)
