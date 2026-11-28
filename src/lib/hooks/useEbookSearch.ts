/**
 * Component: Ebook Search Hooks
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Mirrors useSearch() for the ebook search mode, which queries Google Books
 * instead of Audible so ebook-only titles are findable.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import useSWRInfinite from 'swr/infinite';
import { authenticatedFetcher, fetchJSON } from '@/lib/utils/api';

export interface EbookSearchResult {
  sourceKey: string;
  title: string;
  author: string;
  description?: string;
  coverArtUrl?: string;
  year?: number;
  publisher?: string;
  pageCount?: number;
  isbn?: string;
  // Present on indexer-sourced results
  formats?: string[];
  languages?: string[];
  seeders?: number;
  sizeBytes?: number;
  indexer?: string;
  isRequested?: boolean;
  requestStatus?: string | null;
}

/** Google can return the same volume across page boundaries. */
function dedupeBySourceKey(results: EbookSearchResult[]): EbookSearchResult[] {
  const seen = new Set<string>();
  return results.filter((result) => {
    if (seen.has(result.sourceKey)) return false;
    seen.add(result.sourceKey);
    return true;
  });
}

export function useEbookSearch(query: string) {
  const prevQueryRef = useRef(query);

  const { data, error, size, setSize, isValidating } = useSWRInfinite(
    (pageIndex, prevPageData) => {
      if (!query || query.length === 0) return null;
      if (pageIndex === 0) return `/api/ebooks/search?q=${encodeURIComponent(query)}&page=1`;
      if (!prevPageData?.hasMore) return null;
      return `/api/ebooks/search?q=${encodeURIComponent(query)}&page=${pageIndex + 1}`;
    },
    authenticatedFetcher,
    { revalidateOnFocus: false, dedupingInterval: 30000, revalidateFirstPage: false }
  );

  useEffect(() => {
    if (query !== prevQueryRef.current) {
      prevQueryRef.current = query;
      setSize(1);
    }
  }, [query, setSize]);

  const results: EbookSearchResult[] = data
    ? dedupeBySourceKey(data.flatMap((page) => page?.results || []))
    : [];
  const totalResults = data?.[0]?.totalResults || 0;
  const hasMore = !!(data && data.length > 0 && data[data.length - 1]?.hasMore);
  const isLoading = !data && !error && !!query;
  const isLoadingMore = !!(data && typeof data[size - 1] === 'undefined' && isValidating);

  const loadMore = useCallback(() => setSize((prev) => prev + 1), [setSize]);

  return { results, totalResults, hasMore, isLoading, isLoadingMore, loadMore, error };
}

export function useRequestEbook() {
  const [isLoading, setIsLoading] = useState(false);

  const requestEbook = useCallback(async (sourceKey: string) => {
    setIsLoading(true);
    try {
      return await fetchJSON('/api/ebooks/request', {
        method: 'POST',
        body: JSON.stringify({ sourceKey }),
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { requestEbook, isLoading };
}
