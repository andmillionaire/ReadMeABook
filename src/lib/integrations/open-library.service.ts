/**
 * Component: Open Library Integration
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Default ebook metadata provider. Unlike Google Books it needs no API key and
 * does not rate-limit anonymous clients, which matters because keyless Google
 * Books returns a blanket HTTP 429 from most residential IPs.
 *
 * Metadata only. Acquisition is unchanged: the ebook pipeline searches
 * indexers by title, falling back to title + author.
 */

import { RMABLogger } from '@/lib/utils/logger';
import {
  EBOOK_CLIENT_USER_AGENT,
  EBOOK_REQUEST_TIMEOUT_MS,
  EbookSearchResultItem,
  EbookSearchResults,
} from './ebook-provider.types';

const logger = RMABLogger.create('Integrations.OpenLibrary');

const SEARCH_URL = 'https://openlibrary.org/search.json';
const BASE_URL = 'https://openlibrary.org';
const COVER_URL = 'https://covers.openlibrary.org/b/id';
const PAGE_SIZE = 20;

// `publisher` is deliberately excluded: Open Library returns every edition's
// publisher, which can be hundreds of entries per work.
const SEARCH_FIELDS = 'key,title,author_name,first_publish_year,cover_i,isbn,number_of_pages_median';

interface OpenLibraryDoc {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  isbn?: string[];
  number_of_pages_median?: number;
}

/** "/works/OL27482W" -> "openlibrary:OL27482W" */
function toSourceKey(key: string | undefined): string | null {
  if (!key) return null;
  const match = key.match(/^\/works\/(OL\d+W)$/);
  return match ? `openlibrary:${match[1]}` : null;
}

export function sourceKeyToWorkId(sourceKey: string): string | null {
  const match = sourceKey.match(/^openlibrary:(OL\d+W)$/);
  return match ? match[1] : null;
}

function coverUrl(coverId: number | undefined): string | undefined {
  return coverId ? `${COVER_URL}/${coverId}-L.jpg` : undefined;
}

function toResult(doc: OpenLibraryDoc): EbookSearchResultItem | null {
  const sourceKey = toSourceKey(doc.key);
  if (!sourceKey || !doc.title) return null;

  return {
    sourceKey,
    title: doc.title,
    author: doc.author_name?.length ? doc.author_name.join(', ') : 'Unknown Author',
    coverArtUrl: coverUrl(doc.cover_i),
    year: doc.first_publish_year,
    pageCount: doc.number_of_pages_median,
    isbn: doc.isbn?.[0],
  };
}

async function getJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), EBOOK_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': EBOOK_CLIENT_USER_AGENT },
    });
    if (!response.ok) {
      logger.warn(`Open Library responded ${response.status} for ${url}`);
      return null;
    }
    return (await response.json()) as T;
  } catch (error) {
    logger.error(
      `Open Library request failed: ${error instanceof Error ? error.message : String(error)}`
    );
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/** @param page 1-based. */
export async function searchEbooks(query: string, page = 1): Promise<EbookSearchResults> {
  const trimmed = query.trim();
  if (!trimmed) return { results: [], totalResults: 0, hasMore: false };

  const safePage = Math.max(1, page);
  const params = new URLSearchParams({
    q: trimmed,
    page: String(safePage),
    limit: String(PAGE_SIZE),
    fields: SEARCH_FIELDS,
  });

  const data = await getJson<{ numFound?: number; docs?: OpenLibraryDoc[] }>(
    `${SEARCH_URL}?${params.toString()}`
  );
  if (!data) return { results: [], totalResults: 0, hasMore: false };

  const results = (data.docs || [])
    .map(toResult)
    .filter((item): item is EbookSearchResultItem => item !== null);

  const totalResults = data.numFound || 0;

  return {
    results,
    totalResults,
    hasMore: safePage * PAGE_SIZE < totalResults && results.length > 0,
  };
}

interface WorkJson {
  title?: string;
  covers?: number[];
  description?: string | { value?: string };
  authors?: Array<{ author?: { key?: string } }>;
}

/** Fetch one work. Authors are references, so the first one costs a second call. */
export async function getEbookBySourceKey(
  sourceKey: string
): Promise<EbookSearchResultItem | null> {
  const workId = sourceKeyToWorkId(sourceKey);
  if (!workId) return null;

  const work = await getJson<WorkJson>(`${BASE_URL}/works/${workId}.json`);
  if (!work?.title) return null;

  let author = 'Unknown Author';
  const authorKey = work.authors?.[0]?.author?.key;
  if (authorKey) {
    const authorDoc = await getJson<{ name?: string }>(`${BASE_URL}${authorKey}.json`);
    if (authorDoc?.name) author = authorDoc.name;
  }

  const description =
    typeof work.description === 'string' ? work.description : work.description?.value;

  return {
    sourceKey,
    title: work.title,
    author,
    description,
    coverArtUrl: coverUrl(work.covers?.[0]),
  };
}

/**
 * Best-effort cover lookup for a book we already identified elsewhere
 * (e.g. an indexer release). Returns undefined rather than throwing: a
 * missing cover must never fail a search.
 */
export async function findCoverUrl(title: string, author?: string): Promise<string | undefined> {
  const query = [title, author].filter(Boolean).join(' ').trim();
  if (!query) return undefined;

  const params = new URLSearchParams({ q: query, limit: '1', fields: 'cover_i' });
  const data = await getJson<{ docs?: Array<{ cover_i?: number }> }>(
    `${SEARCH_URL}?${params.toString()}`
  );
  return coverUrl(data?.docs?.[0]?.cover_i);
}
