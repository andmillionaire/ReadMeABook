/**
 * Component: Ebook Grid
 * Documentation: documentation/frontend/components.md
 *
 * Same layout and skeletons as AudiobookGrid (grid classes are shared) so the
 * two search modes are visually identical; only the card differs.
 */

'use client';

import React from 'react';
import { getGridClasses } from '@/components/audiobooks/AudiobookGrid';
import { EbookCard } from './EbookCard';
import { EbookSearchResult } from '@/lib/hooks/useEbookSearch';

interface EbookGridProps {
  ebooks: EbookSearchResult[];
  isLoading?: boolean;
  emptyMessage?: string;
  onRequestSuccess?: () => void;
  cardSize?: number;
  squareCovers?: boolean;
}

export function EbookGrid({
  ebooks,
  isLoading = false,
  emptyMessage = 'No ebooks found',
  onRequestSuccess,
  cardSize = 5,
  squareCovers = false,
}: EbookGridProps) {
  const gridClasses = getGridClasses(cardSize);

  if (isLoading) {
    return (
      <div className={`grid ${gridClasses} gap-5 sm:gap-6 lg:gap-8`}>
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="animate-pulse" style={{ animationDelay: `${i * 50}ms` }}>
            <div
              className={`
                relative overflow-hidden rounded-2xl
                bg-gradient-to-br from-gray-200 to-gray-300 dark:from-gray-700 dark:to-gray-800
                ${squareCovers ? 'aspect-square' : 'aspect-[2/3]'}
              `}
            >
              <div className="absolute inset-0 -translate-x-full animate-[shimmer_2s_infinite] bg-gradient-to-r from-transparent via-white/20 to-transparent" />
            </div>
            <div className="mt-3 px-1 space-y-2">
              <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded-lg w-4/5" />
              <div className="h-3.5 bg-gray-200 dark:bg-gray-700 rounded-lg w-3/5" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (ebooks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="w-20 h-20 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center mb-6">
          <svg className="w-10 h-10 text-gray-400 dark:text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
        </div>
        <p className="text-gray-500 dark:text-gray-400 text-lg">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className={`grid ${gridClasses} gap-5 sm:gap-6 lg:gap-8`}>
      {ebooks.map((ebook) => (
        <EbookCard
          key={ebook.sourceKey}
          ebook={ebook}
          onRequestSuccess={onRequestSuccess}
          squareCovers={squareCovers}
        />
      ))}
    </div>
  );
}
