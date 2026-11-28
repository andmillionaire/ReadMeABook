/**
 * Component: Ebook Metadata Provider Types
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Shared shape for every ebook metadata provider, so the search page and the
 * request route do not care which one answered.
 */

export interface EbookSearchResultItem {
  /** Stable identity: "<provider>:<id>", e.g. "openlibrary:OL27482W" */
  sourceKey: string;
  title: string;
  author: string;
  description?: string;
  coverArtUrl?: string;
  year?: number;
  publisher?: string;
  pageCount?: number;
  isbn?: string;
}

export interface EbookSearchResults {
  results: EbookSearchResultItem[];
  totalResults: number;
  hasMore: boolean;
}

/** Open Library asks clients to identify themselves; deliberately generic. */
export const EBOOK_CLIENT_USER_AGENT = 'ReadMeABook/1.0';

export const EBOOK_REQUEST_TIMEOUT_MS = 10_000;
