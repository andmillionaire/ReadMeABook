/**
 * Component: Open Library Integration Tests
 * Documentation: documentation/integrations/ebook-metadata.md
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/utils/logger', () => ({
  RMABLogger: {
    create: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  },
}));

const DOC = {
  key: '/works/OL27482W',
  title: 'The Hobbit',
  author_name: ['J.R.R. Tolkien'],
  first_publish_year: 1937,
  cover_i: 14627509,
  isbn: ['0544120027', '000711544X'],
  number_of_pages_median: 310,
};

const ok = (payload: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(payload) });

const load = () => import('@/lib/integrations/open-library.service');

describe('searchEbooks (Open Library)', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it('maps a work onto a search result', async () => {
    vi.stubGlobal('fetch', vi.fn(() => ok({ numFound: 707, docs: [DOC] })));
    const { searchEbooks } = await load();

    const { results, totalResults } = await searchEbooks('hobbit');

    expect(totalResults).toBe(707);
    expect(results[0]).toMatchObject({
      sourceKey: 'openlibrary:OL27482W',
      title: 'The Hobbit',
      author: 'J.R.R. Tolkien',
      year: 1937,
      pageCount: 310,
      isbn: '0544120027',
      coverArtUrl: 'https://covers.openlibrary.org/b/id/14627509-L.jpg',
    });
  });

  it('joins multiple authors', async () => {
    vi.stubGlobal('fetch', vi.fn(() => ok({ numFound: 1, docs: [{ ...DOC, author_name: ['A', 'B'] }] })));
    const { searchEbooks } = await load();
    expect((await searchEbooks('x')).results[0].author).toBe('A, B');
  });

  it('skips docs that are not works', async () => {
    vi.stubGlobal('fetch', vi.fn(() => ok({ numFound: 2, docs: [{ key: '/books/OL1M', title: 'Edition' }, { title: 'No key' }] })));
    const { searchEbooks } = await load();
    expect((await searchEbooks('x')).results).toEqual([]);
  });

  it('omits publisher from the field list (works carry hundreds)', async () => {
    const fetchMock = vi.fn(() => ok({ numFound: 0, docs: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const { searchEbooks } = await load();

    await searchEbooks('hobbit');
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('publisher');
  });

  it('identifies the client, as Open Library asks', async () => {
    const fetchMock = vi.fn(() => ok({ numFound: 0, docs: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const { searchEbooks } = await load();

    await searchEbooks('hobbit');
    expect((fetchMock.mock.calls[0][1] as any).headers['User-Agent']).toBe('ReadMeABook/1.0');
  });

  it('returns empty for a blank query without calling the API', async () => {
    const fetchMock = vi.fn(() => ok({}));
    vi.stubGlobal('fetch', fetchMock);
    const { searchEbooks } = await load();

    expect(await searchEbooks('  ')).toEqual({ results: [], totalResults: 0, hasMore: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('degrades to empty results on a non-OK response', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({}) })));
    const { searchEbooks } = await load();
    expect(await searchEbooks('x')).toEqual({ results: [], totalResults: 0, hasMore: false });
  });
});

describe('getEbookBySourceKey (Open Library)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('resolves the work and its first author', async () => {
    const fetchMock = vi.fn((url: string) =>
      String(url).includes('/authors/')
        ? ok({ name: 'J.R.R. Tolkien' })
        : ok({
            title: 'The Hobbit',
            covers: [14627509],
            description: { value: 'A hobbit goes on an adventure.' },
            authors: [{ author: { key: '/authors/OL26320A' } }],
          })
    );
    vi.stubGlobal('fetch', fetchMock);
    const { getEbookBySourceKey } = await load();

    expect(await getEbookBySourceKey('openlibrary:OL27482W')).toMatchObject({
      sourceKey: 'openlibrary:OL27482W',
      title: 'The Hobbit',
      author: 'J.R.R. Tolkien',
      description: 'A hobbit goes on an adventure.',
    });
  });

  it('handles a plain-string description', async () => {
    vi.stubGlobal('fetch', vi.fn(() => ok({ title: 'X', description: 'plain', authors: [] })));
    const { getEbookBySourceKey } = await load();

    const book = await getEbookBySourceKey('openlibrary:OL1W');
    expect(book?.description).toBe('plain');
    expect(book?.author).toBe('Unknown Author');
  });

  it('rejects a malformed or foreign key without fetching', async () => {
    const fetchMock = vi.fn(() => ok({}));
    vi.stubGlobal('fetch', fetchMock);
    const { getEbookBySourceKey } = await load();

    expect(await getEbookBySourceKey('google:abc')).toBeNull();
    expect(await getEbookBySourceKey('openlibrary:nonsense')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
