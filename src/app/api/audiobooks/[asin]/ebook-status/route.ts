/**
 * Component: Ebook Status API Route
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Returns ebook availability status for a specific audiobook
 * Used by AudiobookDetailsModal to determine if ebook buttons should be shown
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthenticatedRequest } from '@/lib/middleware/auth';
import { prisma } from '@/lib/db';
import { ACTIVE_EBOOK_STATUSES, findVisibleEbookRequest } from '@/lib/services/ebook-visibility.service';
import { RMABLogger } from '@/lib/utils/logger';

const logger = RMABLogger.create('API.Audiobooks.EbookStatus');

/**
 * GET /api/audiobooks/[asin]/ebook-status
 * Returns whether ebook sources are enabled and if an active ebook request exists
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ asin: string }> }
) {
  return requireAuth(request, async (req: AuthenticatedRequest) => {
    try {
      const { asin } = await params;

      if (!req.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      if (!asin || asin.length !== 10) {
        return NextResponse.json(
          { error: 'Valid ASIN is required' },
          { status: 400 }
        );
      }

      // Check which ebook sources are enabled
      const [annasArchiveConfig, indexerSearchConfig, legacyConfig] = await Promise.all([
        prisma.configuration.findUnique({ where: { key: 'ebook_annas_archive_enabled' } }),
        prisma.configuration.findUnique({ where: { key: 'ebook_indexer_search_enabled' } }),
        prisma.configuration.findUnique({ where: { key: 'ebook_sidecar_enabled' } }),
      ]);

      // Legacy migration: check old key if new keys don't exist
      const isAnnasArchiveEnabled = annasArchiveConfig?.value === 'true' ||
        (annasArchiveConfig === null && legacyConfig?.value === 'true');
      const isIndexerSearchEnabled = indexerSearchConfig?.value === 'true';
      const ebookSourcesEnabled = isAnnasArchiveEnabled || isIndexerSearchEnabled;

      // If no ebook sources enabled, return early
      if (!ebookSourcesEnabled) {
        return NextResponse.json({
          ebookSourcesEnabled: false,
          hasActiveEbookRequest: false,
          existingEbookStatus: null,
        });
      }

      // Find the audiobook by ASIN
      const audiobook = await prisma.audiobook.findFirst({
        where: { audibleAsin: asin },
        select: { id: true },
      });

      if (!audiobook) {
        // Audiobook not in database - that's fine, just no ebook request possible
        return NextResponse.json({
          ebookSourcesEnabled: true,
          hasActiveEbookRequest: false,
          existingEbookStatus: null,
        });
      }

      // Scoped to users whose ebooks land in the same destination: another
      // user's copy may be delivered somewhere this user cannot reach.
      const existingEbookRequest = await findVisibleEbookRequest(
        audiobook.id,
        req.user.id,
        ACTIVE_EBOOK_STATUSES
      );

      return NextResponse.json({
        ebookSourcesEnabled: true,
        hasActiveEbookRequest: !!existingEbookRequest,
        existingEbookStatus: existingEbookRequest?.status || null,
        existingEbookRequestId: existingEbookRequest?.id || null,
      });

    } catch (error) {
      logger.error('Failed to get ebook status', { error: error instanceof Error ? error.message : String(error) });
      return NextResponse.json(
        { error: 'Failed to fetch ebook status' },
        { status: 500 }
      );
    }
  });
}
