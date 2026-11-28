/**
 * Component: Ebook Visibility Service
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Decides whether an existing ebook request is visible to (and reusable by)
 * a given user.
 *
 * One downloaded ebook only serves the users whose ebooks land in the same
 * folder. Since per-user ebook destinations were introduced, a globally scoped
 * lookup is wrong: it reports another user's download as "available" and can
 * attach a second user to a request whose file was delivered somewhere they
 * cannot reach. Visibility is therefore scoped to the set of users that resolve
 * to the same destination (all users inheriting the global media_dir share one
 * copy, exactly as before this feature existed).
 */

import { prisma } from '@/lib/db';
import { resolveEbookDestination } from '@/lib/utils/ebook-destination';

/** Statuses that indicate an active/in-progress or completed ebook request. */
export const ACTIVE_EBOOK_STATUSES = [
  'pending',
  'awaiting_approval',
  'searching',
  'downloading',
  'processing',
  'downloaded',
  'available',
];

/**
 * IDs of every user whose ebooks are delivered to the same destination as
 * `userId` (including `userId` itself).
 *
 * Users with no override share the global destination (null) with each other.
 * A missing user resolves to just themselves, so callers never widen scope by
 * accident.
 */
export async function getUsersSharingEbookDestination(userId: string): Promise<string[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, ebookDestinationPath: true },
  });

  if (!user) return [userId];

  const destination = resolveEbookDestination(user);

  const candidates = await prisma.user.findMany({
    select: { id: true, ebookDestinationPath: true },
  });

  const shared = candidates
    .filter((candidate) => resolveEbookDestination(candidate) === destination)
    .map((candidate) => candidate.id);

  return shared.includes(userId) ? shared : [...shared, userId];
}

export interface VisibleEbookRequest {
  id: string;
  userId: string;
  status: string;
  createdAt: Date;
  customSearchTerms: string | null;
  ebookAutoRetryCount: number | null;
}

/**
 * Most recent ebook request for `audiobookId` that `userId` may see or reuse.
 *
 * @param statuses Restrict to these statuses. Omit to match any status.
 */
export async function findVisibleEbookRequest(
  audiobookId: string,
  userId: string,
  statuses?: string[]
): Promise<VisibleEbookRequest | null> {
  const userIds = await getUsersSharingEbookDestination(userId);

  return prisma.request.findFirst({
    where: {
      audiobookId,
      type: 'ebook',
      deletedAt: null,
      userId: { in: userIds },
      ...(statuses ? { status: { in: statuses } } : {}),
    },
    select: {
      id: true,
      userId: true,
      status: true,
      createdAt: true,
      customSearchTerms: true,
      ebookAutoRetryCount: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}
