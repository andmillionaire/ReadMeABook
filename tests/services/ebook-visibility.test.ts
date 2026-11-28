/**
 * Component: Ebook Visibility Service Tests
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * One downloaded ebook only serves users whose ebooks land in the same folder.
 * Before per-user destinations this lookup was global, which reported another
 * user's copy as available and could attach a second user to a request whose
 * file they can never reach.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaMock } from '../helpers/prisma';

const prismaMock = createPrismaMock();
vi.mock('@/lib/db', () => ({ prisma: prismaMock }));

const ALL_USERS = [
  { id: 'andrew', ebookDestinationPath: '/ebooks/andrew' },
  { id: 'becca', ebookDestinationPath: null },
  { id: 'carmen', ebookDestinationPath: null },
  { id: 'dana', ebookDestinationPath: '/ebooks/andrew/' }, // same place, trailing slash
];

const load = () => import('@/lib/services/ebook-visibility.service');

describe('getUsersSharingEbookDestination', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.findMany.mockResolvedValue(ALL_USERS);
  });

  it('groups users who inherit the global destination', async () => {
    prismaMock.user.findUnique.mockResolvedValue(ALL_USERS[1]);
    const { getUsersSharingEbookDestination } = await load();

    const ids = await getUsersSharingEbookDestination('becca');
    expect(ids.sort()).toEqual(['becca', 'carmen']);
  });

  it('isolates a user with their own destination', async () => {
    prismaMock.user.findUnique.mockResolvedValue(ALL_USERS[0]);
    const { getUsersSharingEbookDestination } = await load();

    const ids = await getUsersSharingEbookDestination('andrew');
    expect(ids).toContain('andrew');
    expect(ids).not.toContain('becca');
    expect(ids).not.toContain('carmen');
  });

  it('treats paths differing only by a trailing slash as the same destination', async () => {
    prismaMock.user.findUnique.mockResolvedValue(ALL_USERS[0]);
    const { getUsersSharingEbookDestination } = await load();

    expect((await getUsersSharingEbookDestination('andrew')).sort()).toEqual(['andrew', 'dana']);
  });

  it('falls back to the caller alone when the user is missing', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const { getUsersSharingEbookDestination } = await load();

    expect(await getUsersSharingEbookDestination('ghost')).toEqual(['ghost']);
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });
});

describe('findVisibleEbookRequest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.findMany.mockResolvedValue(ALL_USERS);
    prismaMock.request.findFirst.mockResolvedValue(null);
  });

  it('restricts the lookup to users sharing the destination', async () => {
    prismaMock.user.findUnique.mockResolvedValue(ALL_USERS[1]);
    const { findVisibleEbookRequest } = await load();

    await findVisibleEbookRequest('book-1', 'becca');

    const where = prismaMock.request.findFirst.mock.calls[0][0].where;
    expect(where.userId.in.sort()).toEqual(['becca', 'carmen']);
    expect(where.type).toBe('ebook');
    expect(where.deletedAt).toBeNull();
    // No status filter unless the caller asks for one
    expect(where.status).toBeUndefined();
  });

  it("does not surface another destination's request", async () => {
    prismaMock.user.findUnique.mockResolvedValue(ALL_USERS[0]);
    const { findVisibleEbookRequest } = await load();

    await findVisibleEbookRequest('book-1', 'andrew');

    expect(prismaMock.request.findFirst.mock.calls[0][0].where.userId.in).not.toContain('becca');
  });

  it('applies a status filter when given', async () => {
    prismaMock.user.findUnique.mockResolvedValue(ALL_USERS[1]);
    const { findVisibleEbookRequest, ACTIVE_EBOOK_STATUSES } = await load();

    await findVisibleEbookRequest('book-1', 'becca', ACTIVE_EBOOK_STATUSES);

    expect(prismaMock.request.findFirst.mock.calls[0][0].where.status).toEqual({
      in: ACTIVE_EBOOK_STATUSES,
    });
  });

  it('returns the matching request', async () => {
    prismaMock.user.findUnique.mockResolvedValue(ALL_USERS[1]);
    prismaMock.request.findFirst.mockResolvedValue({ id: 'req-1', userId: 'carmen', status: 'downloaded' });
    const { findVisibleEbookRequest } = await load();

    const found = await findVisibleEbookRequest('book-1', 'becca');
    expect(found).toMatchObject({ id: 'req-1', status: 'downloaded' });
  });
});
