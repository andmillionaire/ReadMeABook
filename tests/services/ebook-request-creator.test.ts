/**
 * Component: Ebook Request Creator Tests
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Covers standalone ("ebook only") creation, source gating, duplicate
 * suppression and approval resolution.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaMock } from '../helpers/prisma';

const prismaMock = createPrismaMock();

vi.mock('@/lib/db', () => ({ prisma: prismaMock }));

vi.mock('@/lib/utils/logger', () => ({
  RMABLogger: {
    create: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  },
}));

const addSearchEbookJob = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const addNotificationJob = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('@/lib/services/job-queue.service', () => ({
  getJobQueueService: () => ({ addSearchEbookJob, addNotificationJob }),
}));

const configServiceGet = vi.hoisted(() => vi.fn());
vi.mock('@/lib/services/config.service', () => ({
  getConfigService: () => ({ get: configServiceGet }),
}));

const AUDIOBOOK = { id: 'book-1', title: 'Test Book', author: 'Test Author', audibleAsin: 'B000000001' };

/** Enable indexer search as the ebook source. */
const enableSources = () => {
  configServiceGet.mockImplementation((key: string) =>
    Promise.resolve(key === 'ebook_indexer_search_enabled' ? 'true' : null)
  );
};

describe('createEbookRequestForUser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    addNotificationJob.mockResolvedValue(undefined);
    addSearchEbookJob.mockResolvedValue(undefined);
    prismaMock.audiobook.findUnique.mockResolvedValue(AUDIOBOOK);
    prismaMock.request.findFirst.mockResolvedValue(null);
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      role: 'user',
      autoApproveRequests: true,
      plexUsername: 'andmill10',
    });
    prismaMock.request.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ id: 'ebook-req-1', ...data })
    );
    enableSources();
  });

  it('creates a standalone ebook request with a null parent', async () => {
    const result = await (await import('@/lib/services/ebook-request-creator.service')).createEbookRequestForUser({ userId: 'user-1', audiobookId: 'book-1' });

    expect(result.success).toBe(true);
    const created = prismaMock.request.create.mock.calls[0][0].data;
    expect(created.type).toBe('ebook');
    expect(created.parentRequestId).toBeNull();
    expect(created.status).toBe('pending');
    expect(addSearchEbookJob).toHaveBeenCalledTimes(1);
  });

  it('links the request to a parent when one is supplied', async () => {
    await (await import('@/lib/services/ebook-request-creator.service')).createEbookRequestForUser({
      userId: 'user-1',
      audiobookId: 'book-1',
      parentRequestId: 'audio-req-1',
    });

    expect(prismaMock.request.create.mock.calls[0][0].data.parentRequestId).toBe('audio-req-1');
  });

  it('refuses when no ebook source is enabled', async () => {
    configServiceGet.mockResolvedValue(null);

    const result = await (await import('@/lib/services/ebook-request-creator.service')).createEbookRequestForUser({ userId: 'user-1', audiobookId: 'book-1' });

    expect(result.success).toBe(false);
    expect(result).toMatchObject({ reason: 'sources_disabled' });
    expect(prismaMock.request.create).not.toHaveBeenCalled();
  });

  it('suppresses a duplicate live ebook request', async () => {
    prismaMock.request.findFirst.mockResolvedValue({ id: 'existing', status: 'pending' });

    const result = await (await import('@/lib/services/ebook-request-creator.service')).createEbookRequestForUser({ userId: 'user-1', audiobookId: 'book-1' });

    expect(result.success).toBe(false);
    expect(result).toMatchObject({ reason: 'duplicate' });
    expect(prismaMock.request.create).not.toHaveBeenCalled();
  });

  it('awaits approval and does not search when the user requires approval', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-2',
      role: 'user',
      autoApproveRequests: false,
      plexUsername: 'becca',
    });

    const result = await (await import('@/lib/services/ebook-request-creator.service')).createEbookRequestForUser({ userId: 'user-2', audiobookId: 'book-1' });

    expect(result).toMatchObject({ success: true, needsApproval: true });
    expect(prismaMock.request.create.mock.calls[0][0].data.status).toBe('awaiting_approval');
    expect(addSearchEbookJob).not.toHaveBeenCalled();
  });

  it('never requires approval for admins', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      role: 'admin',
      autoApproveRequests: null,
      plexUsername: 'andmill10',
    });

    const result = await (await import('@/lib/services/ebook-request-creator.service')).createEbookRequestForUser({ userId: 'user-1', audiobookId: 'book-1' });

    expect(result).toMatchObject({ success: true, needsApproval: false });
  });

  it('falls back to the global auto-approve setting when the user has no override', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-3',
      role: 'user',
      autoApproveRequests: null,
      plexUsername: 'carmen',
    });
    prismaMock.configuration.findUnique.mockResolvedValue({ key: 'auto_approve_requests', value: 'false' });

    const result = await (await import('@/lib/services/ebook-request-creator.service')).createEbookRequestForUser({ userId: 'user-3', audiobookId: 'book-1' });

    expect(result).toMatchObject({ success: true, needsApproval: true });
  });

  it('reports when the book record is missing', async () => {
    prismaMock.audiobook.findUnique.mockResolvedValue(null);

    const result = await (await import('@/lib/services/ebook-request-creator.service')).createEbookRequestForUser({ userId: 'user-1', audiobookId: 'missing' });

    expect(result).toMatchObject({ success: false, reason: 'book_not_found' });
  });
});
