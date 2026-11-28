# Ebook Metadata Providers (Ebook Search)

**Status:** ✅ Implemented | Open Library (default) + Google Books (optional)

## Overview
Audible only lists titles published as audiobooks, so ebook-only books are unfindable through audiobook search. Ebook search queries a book-metadata provider instead. Metadata only — acquisition is unchanged (indexer search by title, falling back to title + author).

## Provider Selection
`src/lib/services/ebook-metadata.service.ts`

| Condition | Provider |
|---|---|
| `GOOGLE_BOOKS_API_KEY` unset (default) | Open Library |
| `GOOGLE_BOOKS_API_KEY` set | Google Books, falling back to Open Library on an empty result |

**Why Open Library is the default:** keyless Google Books returns a blanket **HTTP 429** from most IPs — verified from the Unraid host, which got 429 in 0.08s on every attempt, i.e. rejection rather than throttling. Open Library needs no key and does not rate-limit anonymous clients.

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
| `SOURCE_KEY_PATTERN` | `/^(openlibrary:OL\d+W\|google:[A-Za-z0-9_-]+)$/` |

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
- Provider metadata is looser than Audible's; `customSearchTerms` on the request covers titles the indexer cannot match.
- Cover hosts must be listed in `next.config.ts` `images.remotePatterns`: `covers.openlibrary.org`, `books.google.com`, `books.googleusercontent.com`.

## Frontend
- `src/components/search/SearchModeToggle.tsx` — Audiobooks / Ebooks radiogroup
- `src/components/ebooks/EbookGrid.tsx`, `EbookCard.tsx` — share `getGridClasses()` with `AudiobookGrid` so both modes look identical
- `src/lib/hooks/useEbookSearch.ts` — `useEbookSearch(query)`, `useRequestEbook()`
- `src/app/search/page.tsx` — only the active mode receives a non-empty query, so the idle hook never fetches

## Related: [ebook-sidecar.md](ebook-sidecar.md), [audible.md](audible.md), [../backend/database.md](../backend/database.md)
