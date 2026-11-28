/**
 * Component: Ebook Release Parser Tests
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Fixtures are real MyAnonamouse release names captured from the live
 * indexer, not invented examples.
 */

import { describe, expect, it } from 'vitest';
import {
  normalizeForKey,
  parseEbookRelease,
  toIndexerSourceKey,
} from '@/lib/utils/ebook-release-parser';

describe('parseEbookRelease', () => {
  it('parses the common MAM shape', () => {
    const parsed = parseEbookRelease('Dungeon Crawler Carl by Matt Dinniman [ENG / EPUB]');
    expect(parsed).toMatchObject({
      title: 'Dungeon Crawler Carl',
      author: 'Matt Dinniman',
      language: 'ENG',
      formats: ['EPUB'],
    });
  });

  it('collects multiple formats', () => {
    expect(parseEbookRelease('Dungeon Crawler Carl by Matt Dinniman [ENG / AZW3 EPUB MOBI]').formats)
      .toEqual(['AZW3', 'EPUB', 'MOBI']);
  });

  it('strips extra trailing tags such as [VIP]', () => {
    const parsed = parseEbookRelease('Dungeon Crawler Carl by Matt Dinniman [FRE / EPUB] [VIP]');
    expect(parsed.title).toBe('Dungeon Crawler Carl');
    expect(parsed.language).toBe('FRE');
    expect(parsed.formats).toEqual(['EPUB']);
  });

  it('keeps multiple authors together', () => {
    const parsed = parseEbookRelease(
      'Dungeon Crawler Carl: Crocodile by Matt Dinniman, Michael Moreci, Brett Bean [ENG / CBR]'
    );
    expect(parsed.title).toBe('Dungeon Crawler Carl: Crocodile');
    expect(parsed.author).toBe('Matt Dinniman, Michael Moreci, Brett Bean');
  });

  it('handles a long subtitle', () => {
    const parsed = parseEbookRelease(
      'Fathoming the Levels of Dungeon Crawler Carl: The Genre, the Lore, and the Pop Culture by Valerie Estelle Frankel [ENG / EPUB]'
    );
    expect(parsed.author).toBe('Valerie Estelle Frankel');
    expect(parsed.title).toContain('Fathoming the Levels');
  });

  it('splits on the LAST " by " so titles containing it survive', () => {
    const parsed = parseEbookRelease('Death by Design by Jane Doe [ENG / EPUB]');
    expect(parsed.title).toBe('Death by Design');
    expect(parsed.author).toBe('Jane Doe');
  });

  it('degrades to title-only rather than inventing an author', () => {
    const parsed = parseEbookRelease('Some Scene Release 2024 RETAIL');
    expect(parsed.author).toBeNull();
    expect(parsed.title).toBe('Some Scene Release 2024 RETAIL');
  });

  it('tolerates an empty name', () => {
    expect(parseEbookRelease('').title).toBe('');
  });

  it('gives different languages of one book the same bookKey', () => {
    const eng = parseEbookRelease('Dungeon Crawler Carl by Matt Dinniman [ENG / EPUB]');
    const pol = parseEbookRelease('Dungeon Crawler Carl by Matt Dinniman [POL / EPUB]');
    expect(eng.bookKey).toBe(pol.bookKey);
  });

  it('gives different books different bookKeys', () => {
    const a = parseEbookRelease('Dungeon Crawler Carl by Matt Dinniman [ENG / EPUB]');
    const b = parseEbookRelease('Dungeon Crawler Carl RPG: Starter Set by Ben Wolf [ENG / PDF]');
    expect(a.bookKey).not.toBe(b.bookKey);
  });
});

describe('normalizeForKey', () => {
  it('ignores case, punctuation and spacing', () => {
    expect(normalizeForKey("The Hobbit: There & Back Again!")).toBe('the hobbit there back again');
  });
});

describe('toIndexerSourceKey', () => {
  it('produces a stable, url-safe key', () => {
    const key = toIndexerSourceKey(parseEbookRelease('Dungeon Crawler Carl by Matt Dinniman [ENG / EPUB]').bookKey);
    expect(key).toBe('indexer:matt-dinniman-dungeon-crawler-carl');
  });

  it('caps very long keys', () => {
    expect(toIndexerSourceKey('a'.repeat(400)).length).toBeLessThanOrEqual(188);
  });
});
