/**
 * Component: Google Books Integration
 * Documentation: documentation/integrations/google-books.md
 *
 * Metadata source for the ebook search mode. Audible only lists titles that
 * exist as audiobooks, so books published as ebooks only are invisible to it.
 * Google Books covers those and needs no API key for basic search (a key only
 * raises the rate limit).
 *
 * Results are metadata only. Acquisition is unchanged: the ebook pipeline
 * searches indexers by title, falling back to title + author.
 */

import { RMABLogger } from '@/lib/utils/logger';

const logger = RMABLogger.create('Integrations.GoogleBooks');

const API_URL = 'https://www.googleapis.com/books/v1/volumes';
const PAGE_SIZE = 20;
const REQUEST_TIMEOUT_MS = 10_000;

export interface EbookSearchResultItem {
  /** Stable identity: "google:<volumeId>" */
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

interface GoogleVolume {
  id?: string;
  volumeInfo?: {
    title?: string;
    subtitle?: string;
    authors?: string[];
    description?: string;
    publishedDate?: string;
    publisher?: string;
    pageCount?: number;
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    industryIdentifiers?: Array<{ type?: string; identifier?: string }>;
  };
}

/** Google serves http thumbnails and a curled-page edge; prefer https and a flat cover. */
function normalizeCover(url: string | undefined): string | undefined {
  if (!url) return undefined;
  return url.replace(/^http:/, 'https:').replace(/&edge=curl/g, '');
}

function parseYear(publishedDate: string | undefined): number | undefined {
  if (!publishedDate) return undefined;
  const match = publishedDate.match(/^(\d{4})/);
  if (!match) return undefined;
  const year = parseInt(match[1], 10);
  return Number.isFinite(year) ? year : undefined;
}

function pickIsbn(
  identifiers: Array<{ type?: string; identifier?: string }> | undefined
): string | undefined {
  if (!identifiers?.length) return undefined;
  const isbn13 = identifiers.find((id) => id.type === 'ISBN_13')?.identifier;
  return isbn13 || identifiers.find((id) => id.type === 'ISBN_10')?.identifier;
}

function toResult(volume: GoogleVolume): EbookSearchResultItem | null {
  const info = volume.volumeInfo;
  if (!volume.id || !info?.title) return null;

  const title = info.subtitle ? `${info.title}: ${info.subtitle}` : info.title;

  return {
    sourceKey: `google:${volume.id}`,
    title,
    author: info.authors?.length ? info.authors.join(', ') : 'Unknown Author',
    description: info.description,
    coverArtUrl: normalizeCover(info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail),
    year: parseYear(info.publishedDate),
    publisher: info.publisher,
    pageCount: info.pageCount,
    isbn: pickIsbn(info.industryIdentifiers),
  };
}

/**
 * Search Google Books.
 *
 * @param page 1-based. Google paginates by startIndex, not page number.
 */
export async function searchEbooks(query: string, page = 1): Promise<EbookSearchResults> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { results: [], totalResults: 0, hasMore: false };
  }

  const startIndex = Math.max(0, (page - 1) * PAGE_SIZE);
  const params = new URLSearchParams({
    q: trimmed,
    startIndex: String(startIndex),
    maxResults: String(PAGE_SIZE),
    printType: 'books',
    // Metadata only: no country/licence filtering, so out-of-print and
    // region-locked titles still surface.
    fields: 'totalItems,items(id,volumeInfo(title,subtitle,authors,description,publishedDate,publisher,pageCount,imageLinks,industryIdentifiers))',
  });

  const apiKey = process.env.GOOGLE_BOOKS_API_KEY;
  if (apiKey) params.set('key', apiKey);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${API_URL}?${params.toString()}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      logger.warn(`Google Books responded ${response.status} for "${trimmed}"`);
      return { results: [], totalResults: 0, hasMore: false };
    }

    const data = (await response.json()) as { totalItems?: number; items?: GoogleVolume[] };
    const results = (data.items || [])
      .map(toResult)
      .filter((item): item is EbookSearchResultItem => item !== null);

    const totalResults = data.totalItems || 0;

    return {
      results,
      totalResults,
      hasMore: startIndex + results.length < totalResults && results.length > 0,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`Google Books search failed for "${trimmed}": ${message}`);
    return { results: [], totalResults: 0, hasMore: false };
  } finally {
    clearTimeout(timeout);
  }
}

/** Fetch a single volume by its "google:<id>" source key. */
export async function getEbookBySourceKey(
  sourceKey: string
): Promise<EbookSearchResultItem | null> {
  const volumeId = sourceKey.startsWith('google:') ? sourceKey.slice('google:'.length) : null;
  if (!volumeId) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const apiKey = process.env.GOOGLE_BOOKS_API_KEY;
    const suffix = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';
    const response = await fetch(`${API_URL}/${encodeURIComponent(volumeId)}${suffix}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return toResult((await response.json()) as GoogleVolume);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
