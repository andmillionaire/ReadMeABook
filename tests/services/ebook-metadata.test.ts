/**
 * Component: Ebook Metadata Facade Tests
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Open Library is the default because keyless Google Books answers HTTP 429
 * from most IPs. Google is used only when a key is configured, and even then
 * an empty answer must fall through rather than surfacing zero results.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/utils/logger', () => ({
  RMABLogger: {
    create: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  },
}));

const googleSearch = vi.hoisted(() => vi.fn());
const googleByKey = vi.hoisted(() => vi.fn());
vi.mock('@/lib/integrations/google-books.service', () => ({
  searchEbooks: googleSearch,
  getEbookBySourceKey: googleByKey,
}));

const olSearch = vi.hoisted(() => vi.fn());
const olByKey = vi.hoisted(() => vi.fn());
vi.mock('@/lib/integrations/open-library.service', () => ({
  searchEbooks: olSearch,
  getEbookBySourceKey: olByKey,
}));

const EMPTY = { results: [], totalResults: 0, hasMore: false };
const hit = (sourceKey: string) => ({
  results: [{ sourceKey, title: 'T', author: 'A' }],
  totalResults: 1,
  hasMore: false,
});

const load = () => import('@/lib/services/ebook-metadata.service');

describe('searchEbookMetadata', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GOOGLE_BOOKS_API_KEY;
    googleSearch.mockResolvedValue(hit('google:g1'));
    olSearch.mockResolvedValue(hit('openlibrary:OL1W'));
  });
  afterEach(() => { delete process.env.GOOGLE_BOOKS_API_KEY; });

  it('uses Open Library and never calls Google when no key is set', async () => {
    const { searchEbookMetadata } = await load();

    const { results } = await searchEbookMetadata('hobbit');

    expect(results[0].sourceKey).toBe('openlibrary:OL1W');
    expect(googleSearch).not.toHaveBeenCalled();
  });

  it('prefers Google when a key is configured', async () => {
    process.env.GOOGLE_BOOKS_API_KEY = 'test-key';
    const { searchEbookMetadata } = await load();

    const { results } = await searchEbookMetadata('hobbit');

    expect(results[0].sourceKey).toBe('google:g1');
    expect(olSearch).not.toHaveBeenCalled();
  });

  it('falls back to Open Library when Google answers empty', async () => {
    process.env.GOOGLE_BOOKS_API_KEY = 'test-key';
    googleSearch.mockResolvedValue(EMPTY);
    const { searchEbookMetadata } = await load();

    const { results } = await searchEbookMetadata('hobbit');

    expect(googleSearch).toHaveBeenCalled();
    expect(results[0].sourceKey).toBe('openlibrary:OL1W');
  });

  it('passes the page through', async () => {
    const { searchEbookMetadata } = await load();
    await searchEbookMetadata('hobbit', 4);
    expect(olSearch).toHaveBeenCalledWith('hobbit', 4);
  });
});

describe('getEbookMetadataBySourceKey', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    googleByKey.mockResolvedValue({ sourceKey: 'google:g1' });
    olByKey.mockResolvedValue({ sourceKey: 'openlibrary:OL1W' });
  });

  it('routes by prefix', async () => {
    const { getEbookMetadataBySourceKey } = await load();

    await getEbookMetadataBySourceKey('openlibrary:OL1W');
    expect(olByKey).toHaveBeenCalledWith('openlibrary:OL1W');
    expect(googleByKey).not.toHaveBeenCalled();

    await getEbookMetadataBySourceKey('google:g1');
    expect(googleByKey).toHaveBeenCalledWith('google:g1');
  });

  it('returns null for an unknown provider', async () => {
    const { getEbookMetadataBySourceKey } = await load();
    expect(await getEbookMetadataBySourceKey('hardcover:123')).toBeNull();
  });
});

describe('SOURCE_KEY_PATTERN', () => {
  it('accepts both providers and rejects anything else', async () => {
    const { SOURCE_KEY_PATTERN } = await load();

    expect(SOURCE_KEY_PATTERN.test('openlibrary:OL27482W')).toBe(true);
    expect(SOURCE_KEY_PATTERN.test('google:zyTCAlFPjgYC')).toBe(true);
    expect(SOURCE_KEY_PATTERN.test('openlibrary:OL27482M')).toBe(false);
    expect(SOURCE_KEY_PATTERN.test('hardcover:1')).toBe(false);
    expect(SOURCE_KEY_PATTERN.test('google:bad key')).toBe(false);
  });
});
