/**
 * Component: Ebook Metadata Provider Facade
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Picks the provider for ebook search so callers never hardcode one.
 *
 * Open Library is the default because it needs no API key. Keyless Google
 * Books returns a blanket HTTP 429 from most IPs, so it is only used when
 * GOOGLE_BOOKS_API_KEY is set — and even then Open Library covers a failed or
 * empty response, so search degrades rather than breaking.
 */

import * as googleBooks from '@/lib/integrations/google-books.service';
import * as openLibrary from '@/lib/integrations/open-library.service';
import { EbookSearchResults, EbookSearchResultItem } from '@/lib/integrations/ebook-provider.types';
import { RMABLogger } from '@/lib/utils/logger';

const logger = RMABLogger.create('EbookMetadata');

/** Accepted sourceKey shapes. Keep in sync with the providers' prefixes. */
export const SOURCE_KEY_PATTERN =
  /^(indexer:[a-z0-9-]+|openlibrary:OL\d+W|google:[A-Za-z0-9_-]+)$/;

export type { EbookSearchResultItem, EbookSearchResults };

function googleKeyConfigured(): boolean {
  return Boolean(process.env.GOOGLE_BOOKS_API_KEY);
}

/**
 * Search the active provider, falling back to Open Library when Google Books
 * is configured but answers with nothing.
 */
export async function searchEbookMetadata(query: string, page = 1): Promise<EbookSearchResults> {
  if (googleKeyConfigured()) {
    const googleResults = await googleBooks.searchEbooks(query, page);
    if (googleResults.results.length > 0) return googleResults;
    logger.warn('Google Books returned no results; falling back to Open Library');
  }

  return openLibrary.searchEbooks(query, page);
}

/** Re-fetch one book from whichever provider minted its sourceKey. */
export async function getEbookMetadataBySourceKey(
  sourceKey: string
): Promise<EbookSearchResultItem | null> {
  if (sourceKey.startsWith('openlibrary:')) {
    return openLibrary.getEbookBySourceKey(sourceKey);
  }
  if (sourceKey.startsWith('google:')) {
    return googleBooks.getEbookBySourceKey(sourceKey);
  }
  return null;
}
