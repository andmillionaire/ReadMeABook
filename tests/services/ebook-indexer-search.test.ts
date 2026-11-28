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
