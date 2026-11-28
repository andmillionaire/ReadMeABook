/**
 * Component: Ebook Indexer Search Tests
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Release fixtures are real MyAnonamouse names captured from the live indexer.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/utils/logger', () => ({
  RMABLogger: {
    create: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  },
}));

const configGet = vi.hoisted(() => vi.fn());
vi.mock('@/lib/services/config.service', () => ({
  getConfigService: () => ({ get: configGet }),
}));

const prowlarrSearch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/integrations/prowlarr.service', () => ({
  getProwlarrService: async () => ({ search: prowlarrSearch }),
}));

const INDEXERS = JSON.stringify([{ id: 1, name: 'MyAnonamouse', ebookCategories: [7020], priority: 10 }]);

const rel = (title: string, seeders = 10, size = 1_000_000) => ({
  title, seeders, size, indexer: 'MyAnonamouse',
});

const load = () => import('@/lib/services/ebook-indexer-search.service');

describe('searchEbookIndexers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configGet.mockImplementation((key: string) =>
      Promise.resolve(key === 'prowlarr_indexers' ? INDEXERS : null)
    );
    prowlarrSearch.mockResolvedValue([]);
  });

  it('returns nothing for a blank query without hitting Prowlarr', async () => {
    const { searchEbookIndexers } = await load();
    expect(await searchEbookIndexers('   ')).toEqual([]);
    expect(prowlarrSearch).not.toHaveBeenCalled();
  });

  it('returns nothing when no indexers are configured', async () => {
    configGet.mockResolvedValue(null);
    const { searchEbookIndexers } = await load();
    expect(await searchEbookIndexers('hobbit')).toEqual([]);
  });

  it('survives malformed indexer config', async () => {
    configGet.mockImplementation((k: string) => Promise.resolve(k === 'prowlarr_indexers' ? '{not json' : null));
    const { searchEbookIndexers } = await load();
    expect(await searchEbookIndexers('hobbit')).toEqual([]);
  });

  it('collapses releases into books and ranks by seeders', async () => {
    prowlarrSearch.mockResolvedValue([
      rel('Dungeon Crawler Carl by Matt Dinniman [ENG / EPUB]', 2539),
      rel('Dungeon Crawler Carl by Matt Dinniman [POL / EPUB]', 59),
      rel('Dungeon Crawler Carl by Matt Dinniman [ENG / AZW3 EPUB MOBI]', 4717),
      rel('Dungeon Crawler Carl RPG: Starter Set by Ben Wolf, Luciano Fleitas, Matt Hyra [ENG / PDF]', 376),
    ]);
    const { searchEbookIndexers } = await load();

    const books = await searchEbookIndexers('dungeon crawler carl');

    expect(books).toHaveLength(2);
    expect(books[0]).toMatchObject({
      sourceKey: 'indexer:matt-dinniman-dungeon-crawler-carl',
      title: 'Dungeon Crawler Carl',
      author: 'Matt Dinniman',
      releaseCount: 3,
      seeders: 4717,
    });
    expect(books[0].formats.sort()).toEqual(['AZW3', 'EPUB', 'MOBI']);
    expect(books[0].languages.sort()).toEqual(['ENG', 'POL']);
    expect(books[1].title).toBe('Dungeon Crawler Carl RPG: Starter Set');
  });

  it('keeps a group search failure from killing the whole search', async () => {
    prowlarrSearch.mockRejectedValue(new Error('indexer down'));
    const { searchEbookIndexers } = await load();
    expect(await searchEbookIndexers('hobbit')).toEqual([]);
  });
});

describe('collapseReleasesToBooks', () => {
  it('drops non-ebook releases such as audio rips', async () => {
    const { collapseReleasesToBooks } = await load();
    const books = collapseReleasesToBooks([
      rel('Some Book by An Author [ENG / MP3]'),
      rel('Real Book by An Author [ENG / EPUB]'),
    ]);
    expect(books.map((b) => b.title)).toEqual(['Real Book']);
  });

  it('keeps releases whose tags it could not parse', async () => {
    const { collapseReleasesToBooks } = await load();
    expect(collapseReleasesToBooks([rel('Odd Scene Release 2024')])).toHaveLength(1);
  });

  it('skips releases with no parseable title', async () => {
    const { collapseReleasesToBooks } = await load();
    expect(collapseReleasesToBooks([rel('')])).toEqual([]);
  });
});

describe('searchEbookIndexers — paging and category filtering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configGet.mockImplementation((key: string) =>
      Promise.resolve(key === 'prowlarr_indexers' ? INDEXERS : null)
    );
    prowlarrSearch.mockResolvedValue([]);
  });

  it('stops after one page when the first page is not full', async () => {
    prowlarrSearch.mockResolvedValue([{ ...rel('Dune by Frank Herbert [ENG / EPUB]'), guid: 'a' }]);

    const { searchEbookIndexers } = await load();
    await searchEbookIndexers('dune');

    expect(prowlarrSearch).toHaveBeenCalledTimes(1);
    expect(prowlarrSearch.mock.calls[0][1].offset).toBe(0);
  });

  it('fetches deeper pages by offset when the first page comes back full', async () => {
    const full = Array.from({ length: 20 }, (_, i) => ({
      ...rel(`Book ${i} by Someone [ENG / EPUB]`),
      guid: `g${i}`,
    }));
    prowlarrSearch.mockResolvedValueOnce(full).mockResolvedValue([]);

    const { searchEbookIndexers } = await load();
    await searchEbookIndexers('dune');

    expect(prowlarrSearch).toHaveBeenCalledTimes(3);
    const offsets = prowlarrSearch.mock.calls.map((c: any[]) => c[1].offset).sort((a, b) => a - b);
    expect(offsets).toEqual([0, 20, 40]);
  });

  it('deduplicates releases repeated across pages', async () => {
    const dup = { ...rel('Dune by Frank Herbert [ENG / EPUB]', 100), guid: 'g1' };
    prowlarrSearch.mockResolvedValue([dup]);

    const { searchEbookIndexers } = await load();
    const books = await searchEbookIndexers('dune');

    expect(books).toHaveLength(1);
    expect(books[0].releaseCount).toBe(1);
  });

  it('keeps going when a deeper page fails', async () => {
    const full = Array.from({ length: 20 }, (_, i) => ({
      ...rel(`Filler ${i} by Someone [ENG / EPUB]`),
      guid: `f${i}`,
    }));
    full[0] = { ...rel('Dune by Frank Herbert [ENG / EPUB]', 50), guid: 'a' };

    prowlarrSearch
      .mockResolvedValueOnce(full)
      .mockRejectedValueOnce(new Error('indexer timeout'))
      .mockResolvedValueOnce([{ ...rel('Dune Messiah by Frank Herbert [ENG / EPUB]', 20), guid: 'b' }]);

    const { searchEbookIndexers } = await load();
    const books = await searchEbookIndexers('dune');

    expect(books.map((b) => b.title)).toContain('Dune');
    expect(books.map((b) => b.title)).toContain('Dune Messiah');
  });

  it('drops sheet music and radio releases that live under Books', async () => {
    prowlarrSearch.mockResolvedValueOnce([
      { ...rel('Dune by Frank Herbert [ENG / EPUB]', 50), guid: 'a', categories: [7020, 100063] },
      { ...rel('Dune For Concert Band Score by Hans Zimmer [ENG / PDF]', 90), guid: 'b', categories: [7020, 100020] },
      { ...rel('Dune Radio Drama [ENG / PDF]', 80), guid: 'c', categories: [7020, 100130] },
    ]);

    const { searchEbookIndexers } = await load();
    const titles = (await searchEbookIndexers('dune')).map((b) => b.title);

    expect(titles).toEqual(['Dune']);
  });

  it('drops audiobook-category releases from an ebook search', async () => {
    prowlarrSearch.mockResolvedValueOnce([
      { ...rel('Dune by Frank Herbert [ENG / EPUB]', 10), guid: 'a', categories: [7020] },
      { ...rel('Dune by Frank Herbert [ENG / M4B]', 900), guid: 'b', categories: [3030, 100041] },
    ]);

    const { searchEbookIndexers } = await load();
    const books = await searchEbookIndexers('dune');

    expect(books).toHaveLength(1);
    expect(books[0].formats).toEqual(['EPUB']);
  });

  it('keeps releases that report no categories at all', async () => {
    prowlarrSearch.mockResolvedValueOnce([
      { ...rel('Dune by Frank Herbert [ENG / EPUB]', 10), guid: 'a' },
    ]);

    const { searchEbookIndexers } = await load();
    expect(await searchEbookIndexers('dune')).toHaveLength(1);
  });

  it('ranks by relevance to the query, not by seeders', async () => {
    prowlarrSearch.mockResolvedValueOnce([
      {
        ...rel('The Unofficial Lord of the Rings Cookbook: From Hobbiton to Mordor by Tom Grimm [ENG / EPUB]', 103),
        guid: 'cookbook',
      },
      { ...rel('The Lord of the Rings by J R R Tolkien [ENG / EPUB]', 4), guid: 'novel' },
    ]);

    const { searchEbookIndexers } = await load();
    const books = await searchEbookIndexers('the lord of the rings');

    expect(books[0].title).toBe('The Lord of the Rings');
    expect(books[0].seeders).toBe(4);
  });
});
