/**
 * Component: Google Books Integration Tests
 * Documentation: documentation/integrations/ebook-metadata.md
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/utils/logger', () => ({
  RMABLogger: {
    create: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  },
}));

const VOLUME = {
  id: 'zyTCAlFPjgYC',
  volumeInfo: {
    title: 'The Hobbit',
    subtitle: 'There and Back Again',
    authors: ['J.R.R. Tolkien', 'Someone Else'],
    description: 'A hobbit goes on an adventure.',
    publishedDate: '1937-09-21',
    publisher: 'Allen & Unwin',
    pageCount: 310,
    imageLinks: { thumbnail: 'http://books.google.com/books?id=x&edge=curl' },
    industryIdentifiers: [
      { type: 'ISBN_10', identifier: '0261102214' },
      { type: 'ISBN_13', identifier: '9780261102217' },
    ],
  },
};

const mockFetch = (payload: unknown, ok = true, status = 200) =>
  vi.fn().mockResolvedValue({ ok, status, json: () => Promise.resolve(payload) });

const load = () => import('@/lib/integrations/google-books.service');

describe('searchEbooks', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it('maps a volume onto a search result', async () => {
    vi.stubGlobal('fetch', mockFetch({ totalItems: 1, items: [VOLUME] }));
    const { searchEbooks } = await load();

    const { results } = await searchEbooks('hobbit');

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      sourceKey: 'google:zyTCAlFPjgYC',
      title: 'The Hobbit: There and Back Again',
      author: 'J.R.R. Tolkien, Someone Else',
      year: 1937,
      pageCount: 310,
      isbn: '9780261102217', // ISBN_13 preferred
    });
    // http thumbnails and the curled-page edge break the cover rendering
    expect(results[0].coverArtUrl).toBe('https://books.google.com/books?id=x');
  });

  it('skips volumes with no id or title', async () => {
    vi.stubGlobal('fetch', mockFetch({ totalItems: 2, items: [{ id: 'a' }, { volumeInfo: { title: 'x' } }] }));
    const { searchEbooks } = await load();

    expect((await searchEbooks('junk')).results).toEqual([]);
  });

  it('returns empty for a blank query without calling the API', async () => {
    const fetchMock = mockFetch({});
    vi.stubGlobal('fetch', fetchMock);
    const { searchEbooks } = await load();

    expect(await searchEbooks('   ')).toEqual({ results: [], totalResults: 0, hasMore: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('paginates by startIndex, not page number', async () => {
    const fetchMock = mockFetch({ totalItems: 100, items: [VOLUME] });
    vi.stubGlobal('fetch', fetchMock);
    const { searchEbooks } = await load();

    await searchEbooks('hobbit', 3);

    expect(String(fetchMock.mock.calls[0][0])).toContain('startIndex=40');
  });

  it('reports hasMore only while results remain', async () => {
    vi.stubGlobal('fetch', mockFetch({ totalItems: 1, items: [VOLUME] }));
    const { searchEbooks } = await load();

    expect((await searchEbooks('hobbit')).hasMore).toBe(false);
  });

  it('degrades to empty results on a non-OK response', async () => {
    vi.stubGlobal('fetch', mockFetch({}, false, 429));
    const { searchEbooks } = await load();

    expect(await searchEbooks('hobbit')).toEqual({ results: [], totalResults: 0, hasMore: false });
  });

  it('degrades to empty results when the request throws', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    const { searchEbooks } = await load();

    expect((await searchEbooks('hobbit')).results).toEqual([]);
  });
});

describe('getEbookBySourceKey', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches a single volume', async () => {
    const fetchMock = mockFetch(VOLUME);
    vi.stubGlobal('fetch', fetchMock);
    const { getEbookBySourceKey } = await load();

    const book = await getEbookBySourceKey('google:zyTCAlFPjgYC');

    expect(book?.sourceKey).toBe('google:zyTCAlFPjgYC');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/volumes/zyTCAlFPjgYC');
  });

  it('rejects a key from an unknown provider', async () => {
    const fetchMock = mockFetch(VOLUME);
    vi.stubGlobal('fetch', fetchMock);
    const { getEbookBySourceKey } = await load();

    expect(await getEbookBySourceKey('openlibrary:OL123W')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
