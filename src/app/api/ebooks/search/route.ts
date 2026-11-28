/**
 * Component: Ebook Search API Route
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Searches the configured ebook indexers (MyAnonamouse via Prowlarr) rather
 * than a metadata catalogue, so results are books that can actually be
 * downloaded. Releases are parsed and collapsed into books; covers are a
 * best-effort Open Library lookup. If no indexer answers, falls back to the
 * catalogue so the page still works.
 */

import { NextRequest, NextResponse } from 'next/server';
import { searchEbookIndexers, IndexerEbookBook } from '@/lib/services/ebook-indexer-search.service';
import { searchEbookMetadata } from '@/lib/services/ebook-metadata.service';
import { findCoverUrl } from '@/lib/integrations/open-library.service';
import { getCurrentUserAsync } from '@/lib/middleware/auth';
import { prisma } from '@/lib/db';
import {
  ACTIVE_EBOOK_STATUSES,
  getUsersSharingEbookDestination,
} from '@/lib/services/ebook-visibility.service';
import { RMABLogger } from '@/lib/utils/logger';

const logger = RMABLogger.create('API.Ebooks.Search');

const PAGE_SIZE = 20;
/** Cap the cover fan-out: one upstream call per book, best-effort. */
const COVER_LOOKUP_LIMIT = 20;

interface SearchResult {
  sourceKey: string;
  title: string;
  author: string;
  coverArtUrl?: string;
  year?: number;
  formats?: string[];
  languages?: string[];
  seeders?: number;
  sizeBytes?: number;
  indexer?: string;
}

function toSearchResult(book: IndexerEbookBook): SearchResult {
  return {
    sourceKey: book.sourceKey,
    title: book.title,
    author: book.author,
    formats: book.formats,
    languages: book.languages,
    seeders: book.seeders,
    sizeBytes: book.sizeBytes,
    indexer: book.indexer,
  };
}

/** Covers are decoration: a failure or timeout must not fail the search. */
async function attachCovers(results: SearchResult[]): Promise<SearchResult[]> {
  const lookups = await Promise.allSettled(
    results.slice(0, COVER_LOOKUP_LIMIT).map((r) => findCoverUrl(r.title, r.author))
  );

  return results.map((result, index) => {
    const lookup = lookups[index];
    if (lookup && lookup.status === 'fulfilled' && lookup.value) {
      return { ...result, coverArtUrl: lookup.value };
    }
    return result;
  });
}

/**
 * Mark results the caller already requested, scoped to users sharing their
 * ebook destination. One query for the whole page rather than one per result.
 */
async function annotateRequestStatus(results: SearchResult[], userId: string | undefined) {
  if (!userId || results.length === 0) {
    return results.map((result) => ({ ...result, isRequested: false, requestStatus: null }));
  }

  const userIds = await getUsersSharingEbookDestination(userId);
  const sourceKeys = results.map((result) => result.sourceKey);

  const requests = await prisma.request.findMany({
    where: {
      type: 'ebook',
      deletedAt: null,
      userId: { in: userIds },
      status: { in: ACTIVE_EBOOK_STATUSES },
      audiobook: { sourceKey: { in: sourceKeys } },
    },
    select: { status: true, audiobook: { select: { sourceKey: true } } },
  });

  const statusBySourceKey = new Map<string, string>();
  for (const request of requests) {
    const key = request.audiobook?.sourceKey;
    if (key && !statusBySourceKey.has(key)) statusBySourceKey.set(key, request.status);
  }

  return results.map((result) => ({
    ...result,
    isRequested: statusBySourceKey.has(result.sourceKey),
    requestStatus: statusBySourceKey.get(result.sourceKey) ?? null,
  }));
}

/**
 * GET /api/ebooks/search?q=query&page=1
 */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const query = searchParams.get('q') || searchParams.get('query');
    const pageParam = parseInt(searchParams.get('page') || '1', 10);
    const page = Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;

    if (!query) {
      return NextResponse.json(
        { error: 'ValidationError', message: 'Search query is required' },
        { status: 400 }
      );
    }

    const books = await searchEbookIndexers(query);

    let results: SearchResult[];
    let totalResults: number;
    let hasMore: boolean;
    let source: 'indexer' | 'catalogue';

    if (books.length > 0) {
      source = 'indexer';
      totalResults = books.length;
      // The indexer returns the whole set at once; paginate in memory.
      const start = (page - 1) * PAGE_SIZE;
      results = books.slice(start, start + PAGE_SIZE).map(toSearchResult);
      hasMore = start + results.length < totalResults;
    } else {
      // No indexer hit: fall back to the metadata catalogue so a book with no
      // current release is still findable (it just may not be grabbable).
      source = 'catalogue';
      const catalogue = await searchEbookMetadata(query, page);
      results = catalogue.results.map((item) => ({
        sourceKey: item.sourceKey,
        title: item.title,
        author: item.author,
        coverArtUrl: item.coverArtUrl,
        year: item.year,
      }));
      totalResults = catalogue.totalResults;
      hasMore = catalogue.hasMore;
    }

    const withCovers = source === 'indexer' ? await attachCovers(results) : results;

    const currentUser = await getCurrentUserAsync(request);
    const annotated = await annotateRequestStatus(withCovers, currentUser?.sub);

    return NextResponse.json({
      success: true,
      query,
      source,
      results: annotated,
      totalResults,
      page,
      hasMore,
    });
  } catch (error) {
    logger.error('Failed to search ebooks', {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { error: 'SearchError', message: 'Failed to search ebooks' },
      { status: 500 }
    );
  }
}
