/**
 * Component: Ebook Search API Route
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Searches Google Books rather than Audible, so titles published as ebooks
 * only are findable. Results are enriched with the caller's existing ebook
 * request status (destination-scoped, see ebook-visibility.service).
 */

import { NextRequest, NextResponse } from 'next/server';
import { searchEbookMetadata } from '@/lib/services/ebook-metadata.service';
import { getCurrentUserAsync } from '@/lib/middleware/auth';
import { prisma } from '@/lib/db';
import {
  ACTIVE_EBOOK_STATUSES,
  getUsersSharingEbookDestination,
} from '@/lib/services/ebook-visibility.service';
import { RMABLogger } from '@/lib/utils/logger';

const logger = RMABLogger.create('API.Ebooks.Search');

/**
 * Mark results the caller has already requested, scoped to users sharing their
 * ebook destination. One query for the whole page rather than one per result.
 */
async function annotateRequestStatus<T extends { sourceKey: string }>(
  results: T[],
  userId: string | undefined
) {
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

    const { results, totalResults, hasMore } = await searchEbookMetadata(query, page);

    const currentUser = await getCurrentUserAsync(request);
    const annotated = await annotateRequestStatus(results, currentUser?.sub);

    return NextResponse.json({
      success: true,
      query,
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
