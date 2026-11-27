/**
 * Component: Request Creator — Request Type Tests
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Covers requestType 'audiobook' (default), 'ebook' (standalone) and 'both'
 * (audiobook + linked ebook child), including the audiobook-availability gates
 * that must NOT block an ebook-only request.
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

const findPlexMatchMock = vi.hoisted(() => vi.fn().mockResolvedValue(null));
vi.mock('@/lib/utils/audiobook-matcher', () => ({ findPlexMatch: findPlexMatchMock }));

const audibleServiceMock = vi.hoisted(() => ({
  getAudiobookDetails: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/lib/integrations/audible.service', () => ({
  getAudibleService: () => audibleServiceMock,
}));

const addSearchJob = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const addNotificationJob = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('@/lib/services/job-queue.service', () => ({
  getJobQueueService: () => ({ addSearchJob, addNotificationJob }),
}));

const configServiceGet = vi.hoisted(() => vi.fn());
vi.mock('@/lib/services/config.service', () => ({
  getConfigService: () => ({ get: configServiceGet }),
}));

const getSiblingAsins = vi.hoisted(() => vi.fn());
const seedAsin = vi.hoisted(() => vi.fn());
vi.mock('@/lib/services/works.service', () => ({ getSiblingAsins, seedAsin }));

const checkIgnoreList = vi.hoisted(() => vi.fn());
vi.mock('@/lib/services/ignore-list.service', () => ({ checkIgnoreList }));

const createEbookRequestForUser = vi.hoisted(() => vi.fn());
vi.mock('@/lib/services/ebook-request-creator.service', () => ({
  createEbookRequestForUser,
  areEbookSourcesEnabled: vi.fn().mockResolvedValue(true),
}));

const TEST_AUDIOBOOK = { asin: 'B00TEST001', title: 'Test Book', author: 'Test Author' };
const TEST_USER_ID = 'user-123';

const loadService = () => import('@/lib/services/request-creator.service');

describe('createRequestForUser — request types', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    addSearchJob.mockResolvedValue(undefined);
    addNotificationJob.mockResolvedValue(undefined);
    findPlexMatchMock.mockResolvedValue(null);
    audibleServiceMock.getAudiobookDetails.mockResolvedValue(null);
    configServiceGet.mockResolvedValue(null);
    getSiblingAsins.mockResolvedValue(new Map());
    seedAsin.mockResolvedValue(undefined);
    checkIgnoreList.mockResolvedValue(false);
    createEbookRequestForUser.mockResolvedValue({
      success: true,
      request: { id: 'ebook-req-1', status: 'pending' },
      needsApproval: false,
    });

    prismaMock.request.findFirst.mockResolvedValue(null);
    prismaMock.audiobook.findFirst.mockResolvedValue(null);
    prismaMock.audiobook.create.mockResolvedValue({
      id: 'audiobook-1',
      audibleAsin: TEST_AUDIOBOOK.asin,
      title: TEST_AUDIOBOOK.title,
      author: TEST_AUDIOBOOK.author,
      narrator: null,
    });
    prismaMock.request.create.mockResolvedValue({
      id: 'request-1',
      userId: TEST_USER_ID,
      audiobookId: 'audiobook-1',
      status: 'pending',
      audiobook: { id: 'audiobook-1', title: 'Test Book' },
      user: { id: TEST_USER_ID, plexUsername: 'testuser' },
    });
    prismaMock.user.findUnique.mockResolvedValue({
      role: 'user',
      autoApproveRequests: true,
      plexUsername: 'testuser',
    });
  });

  it('defaults to audiobook and does not create an ebook request', async () => {
    const { createRequestForUser } = await loadService();
    const result = await createRequestForUser(TEST_USER_ID, TEST_AUDIOBOOK);

    expect(result.success).toBe(true);
    expect(prismaMock.request.create.mock.calls[0][0].data.type).toBe('audiobook');
    expect(createEbookRequestForUser).not.toHaveBeenCalled();
    expect(addSearchJob).toHaveBeenCalledTimes(1);
  });

  it('ebook-only delegates to the ebook creator with a null parent', async () => {
    const { createRequestForUser } = await loadService();
    const result = await createRequestForUser(TEST_USER_ID, TEST_AUDIOBOOK, {
      requestType: 'ebook',
    });

    expect(result.success).toBe(true);
    // No audiobook request row, and no audiobook search job
    expect(prismaMock.request.create).not.toHaveBeenCalled();
    expect(addSearchJob).not.toHaveBeenCalled();
    expect(createEbookRequestForUser).toHaveBeenCalledWith({
      userId: TEST_USER_ID,
      audiobookId: 'audiobook-1',
      parentRequestId: null,
    });
  });

  it('ebook-only is NOT blocked when the audiobook is already in the library', async () => {
    findPlexMatchMock.mockResolvedValue({ id: 'plex-1', title: 'Test Book' });

    const { createRequestForUser } = await loadService();
    const result = await createRequestForUser(TEST_USER_ID, TEST_AUDIOBOOK, {
      requestType: 'ebook',
    });

    expect(result.success).toBe(true);
    expect(createEbookRequestForUser).toHaveBeenCalledTimes(1);
  });

  it('audiobook request IS still blocked when already in the library', async () => {
    findPlexMatchMock.mockResolvedValue({ id: 'plex-1', title: 'Test Book' });

    const { createRequestForUser } = await loadService();
    const result = await createRequestForUser(TEST_USER_ID, TEST_AUDIOBOOK);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.reason).toBe('already_available');
  });

  it('both creates the audiobook request and links the ebook child to it', async () => {
    const { createRequestForUser } = await loadService();
    const result = await createRequestForUser(TEST_USER_ID, TEST_AUDIOBOOK, {
      requestType: 'both',
    });

    expect(result.success).toBe(true);
    expect(prismaMock.request.create.mock.calls[0][0].data.type).toBe('audiobook');
    expect(createEbookRequestForUser).toHaveBeenCalledWith({
      userId: TEST_USER_ID,
      audiobookId: 'audiobook-1',
      parentRequestId: 'request-1',
    });
    if (result.success) expect(result.ebook).toMatchObject({ created: true });
  });

  it('both still succeeds when the ebook companion cannot be created', async () => {
    createEbookRequestForUser.mockResolvedValue({
      success: false,
      reason: 'sources_disabled',
      message: 'Ebook downloads are disabled (no ebook sources enabled)',
    });

    const { createRequestForUser } = await loadService();
    const result = await createRequestForUser(TEST_USER_ID, TEST_AUDIOBOOK, {
      requestType: 'both',
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.ebook).toMatchObject({ created: false });
  });

  it('ebook-only propagates a failure from the ebook creator', async () => {
    createEbookRequestForUser.mockResolvedValue({
      success: false,
      reason: 'duplicate',
      message: 'You already have an ebook request for this book',
    });

    const { createRequestForUser } = await loadService();
    const result = await createRequestForUser(TEST_USER_ID, TEST_AUDIOBOOK, {
      requestType: 'ebook',
    });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.reason).toBe('duplicate');
  });
});
