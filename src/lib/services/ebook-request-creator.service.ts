/**
 * Component: Ebook Request Creator Service
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Shared ebook-request creation used by standalone ("ebook only") requests and by
 * the "both" request type. Encapsulates: source gating, duplicate detection,
 * approval resolution, notification queuing and ebook search triggering.
 *
 * parentRequestId is optional — a null parent is a standalone ebook request.
 */

import { prisma } from '@/lib/db';
import { getJobQueueService } from '@/lib/services/job-queue.service';
import { getConfigService } from '@/lib/services/config.service';
import { RMABLogger } from '@/lib/utils/logger';

const logger = RMABLogger.create('EbookRequestCreator');

export interface CreateEbookRequestInput {
  userId: string;
  audiobookId: string;
  /** Null/undefined = standalone ebook request (no parent audiobook request) */
  parentRequestId?: string | null;
  customSearchTerms?: string | null;
}

export type CreateEbookRequestResult =
  | { success: true; request: { id: string; status: string }; needsApproval: boolean }
  | { success: false; reason: 'sources_disabled' | 'duplicate' | 'user_not_found' | 'book_not_found'; message: string };

/** True when at least one ebook source is enabled (Anna's Archive or indexer search). */
export async function areEbookSourcesEnabled(): Promise<boolean> {
  const configService = getConfigService();
  const [annasArchive, indexerSearch, legacy] = await Promise.all([
    configService.get('ebook_annas_archive_enabled'),
    configService.get('ebook_indexer_search_enabled'),
    configService.get('ebook_sidecar_enabled'),
  ]);

  const annasEnabled = annasArchive === 'true' || (annasArchive === null && legacy === 'true');
  return annasEnabled || indexerSearch === 'true';
}

/** Resolve approval requirement: admin → never, else per-user override, else global. */
async function resolveNeedsApproval(user: { role: string; autoApproveRequests: boolean | null }): Promise<boolean> {
  if (user.role === 'admin') return false;
  if (user.autoApproveRequests === true) return false;
  if (user.autoApproveRequests === false) return true;

  const globalConfig = await prisma.configuration.findUnique({
    where: { key: 'auto_approve_requests' },
  });
  // Default to auto-approve when unconfigured (backward compatibility)
  const globalAutoApprove = globalConfig === null ? true : globalConfig.value === 'true';
  return !globalAutoApprove;
}

/**
 * Create an ebook request. Returns `duplicate` when the user already has a live
 * ebook request for the same book, so "both" cannot double-create.
 */
export async function createEbookRequestForUser(
  input: CreateEbookRequestInput
): Promise<CreateEbookRequestResult> {
  const { userId, audiobookId, parentRequestId = null, customSearchTerms = null } = input;

  if (!(await areEbookSourcesEnabled())) {
    return {
      success: false,
      reason: 'sources_disabled',
      message: 'Ebook downloads are disabled (no ebook sources enabled)',
    };
  }

  const audiobook = await prisma.audiobook.findUnique({ where: { id: audiobookId } });
  if (!audiobook) {
    return { success: false, reason: 'book_not_found', message: 'Book not found' };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, autoApproveRequests: true, plexUsername: true },
  });
  if (!user) {
    return { success: false, reason: 'user_not_found', message: 'User not found' };
  }

  // Duplicate guard: any live ebook request for this book by this user
  const existing = await prisma.request.findFirst({
    where: {
      userId,
      audiobookId,
      type: 'ebook',
      status: { notIn: ['failed', 'warn', 'cancelled'] },
      deletedAt: null,
    },
  });
  if (existing) {
    return {
      success: false,
      reason: 'duplicate',
      message: 'You already have an ebook request for this book',
    };
  }

  const needsApproval = await resolveNeedsApproval(user);
  const jobQueue = getJobQueueService();

  const ebookRequest = await prisma.request.create({
    data: {
      userId,
      audiobookId,
      type: 'ebook',
      parentRequestId,
      status: needsApproval ? 'awaiting_approval' : 'pending',
      progress: 0,
      customSearchTerms,
    },
  });

  await jobQueue
    .addNotificationJob(
      needsApproval ? 'request_pending_approval' : 'request_approved',
      ebookRequest.id,
      `${audiobook.title} (Ebook)`,
      audiobook.author,
      user.plexUsername || 'Unknown User'
    )
    .catch((error) => {
      logger.error('Failed to queue ebook notification', {
        error: error instanceof Error ? error.message : String(error),
      });
    });

  if (!needsApproval) {
    await jobQueue.addSearchEbookJob(ebookRequest.id, {
      id: audiobook.id,
      title: audiobook.title,
      author: audiobook.author,
      asin: audiobook.audibleAsin || undefined,
    });
  }

  logger.info(
    `Created ${parentRequestId ? 'linked' : 'standalone'} ebook request ${ebookRequest.id} for "${audiobook.title}"`
  );

  return {
    success: true,
    request: { id: ebookRequest.id, status: ebookRequest.status },
    needsApproval,
  };
}
