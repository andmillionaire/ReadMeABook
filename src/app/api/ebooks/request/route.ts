/**
 * Component: Ebook Request API Route
 * Documentation: documentation/integrations/google-books.md
 *
 * Creates an ebook-only request for a book found via ebook search. Such books
 * have no Audible ASIN, so the backing Audiobook row is keyed by sourceKey.
 *
 * Deliberately narrow: no Audnexus lookup, no works seeding, no audiobook
 * availability gates. Ebook search can only ever produce ebook-only requests.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth, AuthenticatedRequest } from '@/lib/middleware/auth';
import { prisma } from '@/lib/db';
import { getEbookBySourceKey } from '@/lib/integrations/google-books.service';
import { createEbookRequestForUser } from '@/lib/services/ebook-request-creator.service';
import { RMABLogger } from '@/lib/utils/logger';

const logger = RMABLogger.create('API.Ebooks.Request');

const requestSchema = z.object({
  // Only Google Books is wired up today; the prefix keeps the column usable
  // for further providers without a migration.
  sourceKey: z.string().regex(/^google:[A-Za-z0-9_-]+$/, 'Unsupported source key'),
});

/** Map service refusals onto HTTP status codes. */
const STATUS_BY_REASON: Record<string, number> = {
  sources_disabled: 503,
  duplicate: 409,
  user_not_found: 404,
  book_not_found: 404,
};

/**
 * POST /api/ebooks/request
 * Body: { sourceKey: "google:<volumeId>" }
 */
export async function POST(request: NextRequest) {
  return requireAuth(request, async (req: AuthenticatedRequest) => {
    try {
      if (!req.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const body = await request.json().catch(() => ({}));
      const parsed = requestSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: 'ValidationError', message: parsed.error.issues[0]?.message || 'Invalid request' },
          { status: 400 }
        );
      }

      const { sourceKey } = parsed.data;

      // Re-fetch metadata from the provider rather than trusting the client,
      // so a forged body cannot create arbitrary catalogue rows.
      const book = await getEbookBySourceKey(sourceKey);
      if (!book) {
        return NextResponse.json(
          { error: 'NotFound', message: 'Book not found at source' },
          { status: 404 }
        );
      }

      let audiobook = await prisma.audiobook.findUnique({ where: { sourceKey } });

      if (!audiobook) {
        audiobook = await prisma.audiobook.create({
          data: {
            sourceKey,
            audibleAsin: null,
            title: book.title,
            author: book.author,
            description: book.description,
            coverArtUrl: book.coverArtUrl,
            year: book.year,
            status: 'requested',
          },
        });
        logger.info(`Created ebook-only audiobook ${audiobook.id} for ${sourceKey}`);
      }

      const result = await createEbookRequestForUser({
        userId: req.user.id,
        audiobookId: audiobook.id,
        parentRequestId: null,
      });

      if (!result.success) {
        return NextResponse.json(
          { error: result.reason, message: result.message },
          { status: STATUS_BY_REASON[result.reason] ?? 400 }
        );
      }

      return NextResponse.json(
        {
          success: true,
          message: result.needsApproval
            ? 'Ebook request submitted for admin approval'
            : 'Ebook requested',
          requestId: result.request.id,
          status: result.request.status,
          needsApproval: result.needsApproval,
        },
        { status: 201 }
      );
    } catch (error) {
      logger.error('Failed to create ebook request', {
        error: error instanceof Error ? error.message : String(error),
      });
      return NextResponse.json(
        { error: 'RequestError', message: 'Failed to create ebook request' },
        { status: 500 }
      );
    }
  });
}
