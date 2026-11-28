/**
 * Component: Ebook Card
 * Documentation: documentation/frontend/components.md
 *
 * Visual twin of AudiobookCard for ebook-search results. Kept separate because
 * these books have no Audible ASIN: there is no details modal, no Plex
 * availability and no narrator — only "request this as an ebook".
 */

'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { useAuth } from '@/contexts/AuthContext';
import { EbookSearchResult, useRequestEbook } from '@/lib/hooks/useEbookSearch';

const PLACEHOLDER_COVER = '/placeholder_cover.svg';

interface EbookCardProps {
  ebook: EbookSearchResult;
  onRequestSuccess?: () => void;
  squareCovers?: boolean;
}

const PROCESSING_STATUSES = ['searching', 'downloading', 'processing'];
const PENDING_STATUSES = ['pending', 'awaiting_approval', 'awaiting_search', 'awaiting_import'];

function getStatusConfig(ebook: EbookSearchResult, localStatus: string | null) {
  const status = localStatus ?? ebook.requestStatus ?? null;
  if (!status) return null;
  if (status === 'downloaded' || status === 'available') {
    return { type: 'available' as const, label: 'In Your Library' };
  }
  if (PROCESSING_STATUSES.includes(status)) return { type: 'processing' as const, label: 'Processing' };
  if (PENDING_STATUSES.includes(status)) return { type: 'pending' as const, label: 'Requested' };
  return null;
}

export function EbookCard({ ebook, onRequestSuccess, squareCovers = false }: EbookCardProps) {
  const { user } = useAuth();
  const { requestEbook, isLoading } = useRequestEbook();
  const [coverError, setCoverError] = useState(false);
  const [localStatus, setLocalStatus] = useState<string | null>(null);
  const [showToast, setShowToast] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const status = getStatusConfig(ebook, localStatus);
  const canRequest = !status;

  const handleRequest = async () => {
    if (!user) return;
    setError(null);
    try {
      const result = await requestEbook(ebook.sourceKey);
      setLocalStatus(result.status || 'pending');
      setShowToast(true);
      setTimeout(() => setShowToast(false), 3000);
      onRequestSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create request');
      setTimeout(() => setError(null), 4000);
    }
  };

  return (
    <article className="group rounded-2xl">
      <div className="relative">
        <div
          className={`
            relative overflow-hidden rounded-2xl
            shadow-lg shadow-black/20 dark:shadow-black/40
            group-hover:shadow-xl group-hover:shadow-black/25 dark:group-hover:shadow-black/50
            transform group-hover:scale-[1.02] group-hover:-translate-y-1
            transition-all duration-300 ease-out
            ${squareCovers ? 'aspect-square' : 'aspect-[2/3]'}
            ${status?.type === 'available' ? 'ring-2 ring-emerald-400/60 dark:ring-emerald-500/50' : ''}
            ${status?.type === 'processing' ? 'ring-2 ring-amber-400/60 dark:ring-amber-500/50' : ''}
          `}
        >
          <Image
            src={ebook.coverArtUrl && !coverError ? ebook.coverArtUrl : PLACEHOLDER_COVER}
            alt=""
            fill
            className="object-cover"
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
            onError={() => setCoverError(true)}
            unoptimized
          />

          <div className="
            absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent
            opacity-0 pointer-events-none
            [@media(hover:hover)]:group-hover:opacity-100
            [@media(hover:hover)]:group-hover:pointer-events-auto
            transition-opacity duration-300
          ">
            <div className="absolute inset-x-0 bottom-0 p-4 flex flex-col gap-2">
              {canRequest ? (
                <button
                  onClick={handleRequest}
                  disabled={isLoading || !user}
                  className={`
                    w-full py-2.5 px-4 rounded-xl font-semibold text-sm
                    backdrop-blur-md transition-all duration-200
                    ${isLoading
                      ? 'bg-white/20 text-white/70 cursor-wait'
                      : 'bg-white text-gray-900 hover:bg-blue-500 hover:text-white hover:scale-[1.02] hover:shadow-lg hover:shadow-blue-500/25 active:scale-[0.98]'
                    }
                  `}
                >
                  {isLoading ? 'Requesting...' : !user ? 'Sign in to Request' : 'Request Ebook'}
                </button>
              ) : (
                <div className={`
                  w-full py-2.5 px-4 rounded-xl font-semibold text-sm text-center backdrop-blur-md
                  ${status.type === 'available' ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/25' : ''}
                  ${status.type === 'processing' ? 'bg-amber-500 text-white shadow-lg shadow-amber-500/25' : ''}
                  ${status.type === 'pending' ? 'bg-blue-500 text-white shadow-lg shadow-blue-500/25' : ''}
                `}>
                  {status.label}
                </div>
              )}
            </div>
          </div>

          {/* Mobile has no hover: surface state as a persistent badge */}
          {status && (
            <div className={`
              absolute top-3 right-3 px-2 py-1 rounded-lg text-xs font-semibold backdrop-blur-md
              transition-opacity duration-300 group-hover:opacity-0
              ${status.type === 'available' ? 'bg-emerald-500/90 text-white' : ''}
              ${status.type === 'processing' ? 'bg-amber-500/90 text-white' : ''}
              ${status.type === 'pending' ? 'bg-blue-500/90 text-white' : ''}
            `}>
              {status.label}
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 px-1">
        <h3 className="font-semibold text-[15px] leading-snug text-gray-900 dark:text-gray-100 line-clamp-2">
          {ebook.title}
        </h3>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400 truncate">{ebook.author}</p>
        {ebook.formats && ebook.formats.length > 0 ? (
          <p className="mt-1 flex flex-wrap gap-1">
            {ebook.formats.slice(0, 4).map((format) => (
              <span
                key={format}
                className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400"
              >
                {format}
              </span>
            ))}
          </p>
        ) : ebook.year ? (
          <p className="mt-0.5 text-xs text-gray-400 dark:text-gray-500">{ebook.year}</p>
        ) : null}
      </div>

      {(showToast || error) && (
        <div className={`
          fixed bottom-6 left-1/2 -translate-x-1/2 z-50
          px-4 py-3 rounded-xl shadow-2xl backdrop-blur-md animate-slide-in-right
          ${showToast ? 'bg-emerald-500/95 text-white' : 'bg-red-500/95 text-white'}
        `}>
          <p className="text-sm font-medium">{showToast ? 'Ebook requested!' : error}</p>
        </div>
      )}
    </article>
  );
}
