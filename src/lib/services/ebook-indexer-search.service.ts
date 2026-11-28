/**
 * Component: Ebook Indexer Search Service
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Free-text ebook search against the configured indexers (MyAnonamouse via
 * Prowlarr), parsed into books rather than releases.
 *
 * This is what the ebook search mode uses: a metadata catalogue lists books
 * that may not be obtainable, whereas an indexer lists exactly what can
 * actually be downloaded. Many releases map to one book (languages, formats,
 * re-ups), so releases are grouped by parsed author+title.
 *
 * Two indexer facts drive the shape of this file:
 *  - MyAnonamouse caps a search page at 20 hits no matter what `limit` says,
 *    so pages are fetched by offset and in parallel.
 *  - Its Books tree includes sheet music, tabs and radio recordings, which
 *    are not ebooks and are dropped rather than ranked.
 */

import { getConfigService } from '@/lib/services/config.service';
import { getProwlarrService } from '@/lib/integrations/prowlarr.service';
import { groupIndexersByCategories } from '@/lib/utils/indexer-grouping';
import { parseEbookRelease, toIndexerSourceKey } from '@/lib/utils/ebook-release-parser';
import { scoreBook } from '@/lib/utils/ebook-relevance';
import { RMABLogger } from '@/lib/utils/logger';

const logger = RMABLogger.create('EbookIndexerSearch');

const MAX_RESULTS_PER_GROUP = 100;
/** MyAnonamouse returns 20 hits per page; three pages covers any sane query. */
const PAGE_SIZE = 20;
const MAX_PAGES = 3;

export interface IndexerEbookBook {
  /** "indexer:<author>-<title>" */
  sourceKey: string;
  title: string;
  author: string;
  formats: string[];
  languages: string[];
  /** How many releases collapsed into this book */
  releaseCount: number;
  seeders: number;
  sizeBytes: number;
  indexer: string;
}

/** Books whose best release has no ebook format are almost always noise. */
const EBOOK_FORMATS = new Set(['EPUB', 'MOBI', 'AZW3', 'AZW', 'PDF', 'CBR', 'CBZ', 'FB2', 'DJVU']);

/**
 * MyAnonamouse categories that live under Books but are not ebooks: sheet
 * music, guitar tabs, music instruction and radio recordings. They match
 * common title words ("Lord of the Rings ... Full Orchestral Score") and
 * would otherwise crowd out real results.
 */
const NON_EBOOK_CATEGORIES = new Set([
  100017, 100019, 100020, 100022, 100024, 100026, 100027, 100030, 100031,
  100113, 100114, 100126, // music / tabs / instructional media
  100127, 100128, 100130, 100132, // radio
]);

/** Newznab Books tree. Anything outside it in an ebook search is audio. */
function isBookCategory(id: number): boolean {
  return id >= 7000 && id < 8000;
}

/**
 * Drop releases that are audio or sheet music rather than ebooks.
 * Releases that report no categories at all are kept — the format filter
 * downstream still applies.
 */
function isEbookRelease(categories: number[] | undefined): boolean {
  if (!categories || categories.length === 0) return true;
  if (categories.some((id) => NON_EBOOK_CATEGORIES.has(id))) return false;

  const standard = categories.filter((id) => id < 10000);
  if (standard.length === 0) return true; // indexer-native ids only
  return standard.some(isBookCategory);
}

export async function searchEbookIndexers(query: string): Promise<IndexerEbookBook[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const configService = getConfigService();
  const indexersConfigStr = await configService.get('prowlarr_indexers');
  if (!indexersConfigStr) {
    logger.warn('No indexers configured');
    return [];
  }

  let indexersConfig;
  try {
    indexersConfig = JSON.parse(indexersConfigStr);
  } catch {
    logger.error('prowlarr_indexers is not valid JSON');
    return [];
  }
  if (!Array.isArray(indexersConfig) || indexersConfig.length === 0) return [];

  const { groups, skippedIndexers } = groupIndexersByCategories(indexersConfig, 'ebook');
  if (skippedIndexers.length > 0) {
    logger.info(`Skipping ${skippedIndexers.length} indexer(s) with no ebook categories`);
  }
  if (groups.length === 0) {
    logger.warn('No indexers have ebook categories configured');
    return [];
  }

  const prowlarr = await getProwlarrService();

  const fetchPage = (group: (typeof groups)[number], page: number) =>
    prowlarr
      .search(trimmed, {
        categories: group.categories,
        indexerIds: group.indexerIds,
        minSeeders: 0, // Ebooks legitimately have few seeders
        maxResults: MAX_RESULTS_PER_GROUP,
        offset: page * PAGE_SIZE,
      })
      .catch((error) => {
        logger.error(
          `Indexer search failed (offset ${page * PAGE_SIZE}): ${
            error instanceof Error ? error.message : String(error)
          }`
        );
        return [];
      });

  // Page 1 first, then the rest only if it came back full. Every page is a
  // live round trip to the tracker, and most queries answer in well under one
  // page -- speculatively fetching 2 and 3 tripled the latency of a narrow
  // search for nothing.
  const firstPages = await Promise.all(groups.map((group) => fetchPage(group, 0)));

  const deeper = groups.flatMap((group, index) =>
    (firstPages[index]?.length ?? 0) >= PAGE_SIZE
      ? Array.from({ length: MAX_PAGES - 1 }, (_, i) => fetchPage(group, i + 1))
      : []
  );

  const pages = [...firstPages, ...(deeper.length > 0 ? await Promise.all(deeper) : [])];

  // Pages overlap when an indexer ignores offset, so dedupe by guid.
  const byGuid = new Map<string, (typeof pages)[number][number]>();
  for (const page of pages) {
    for (const release of page) {
      const key = release.guid || `${release.indexer}:${release.title}`;
      if (!byGuid.has(key)) byGuid.set(key, release);
    }
  }

  const releases = Array.from(byGuid.values()).filter((r) => isEbookRelease(r.categories));

  logger.info(
    `"${trimmed}": ${releases.length} ebook release(s) from ${pages.length} indexer page(s)`
  );

  return collapseReleasesToBooks(releases, trimmed);
}

interface ReleaseLike {
  title: string;
  size?: number;
  seeders?: number;
  indexer?: string;
}

/**
 * Group releases by parsed author+title, keeping the healthiest release.
 * When a query is supplied, order by relevance to it rather than by seeders.
 */
export function collapseReleasesToBooks(
  releases: ReleaseLike[],
  query?: string
): IndexerEbookBook[] {
  const byBook = new Map<string, IndexerEbookBook>();

  for (const release of releases) {
    const parsed = parseEbookRelease(release.title);
    if (!parsed.title) continue;

    const seeders = release.seeders ?? 0;
    const existing = byBook.get(parsed.bookKey);

    if (!existing) {
      byBook.set(parsed.bookKey, {
        sourceKey: toIndexerSourceKey(parsed.bookKey),
        title: parsed.title,
        author: parsed.author || 'Unknown Author',
        formats: [...parsed.formats],
        languages: parsed.language ? [parsed.language] : [],
        releaseCount: 1,
        seeders,
        sizeBytes: release.size ?? 0,
        indexer: release.indexer || 'unknown',
      });
      continue;
    }

    existing.releaseCount += 1;
    for (const format of parsed.formats) {
      if (!existing.formats.includes(format)) existing.formats.push(format);
    }
    if (parsed.language && !existing.languages.includes(parsed.language)) {
      existing.languages.push(parsed.language);
    }
    // Surface the best-seeded release's size and indexer
    if (seeders > existing.seeders) {
      existing.seeders = seeders;
      existing.sizeBytes = release.size ?? existing.sizeBytes;
      existing.indexer = release.indexer || existing.indexer;
    }
  }

  const books = Array.from(byBook.values()).filter(
    (book) => book.formats.length === 0 || book.formats.some((f) => EBOOK_FORMATS.has(f))
  );

  if (!query) return books.sort((a, b) => b.seeders - a.seeders);

  return books
    .map((book) => ({ book, score: scoreBook(query, book.title, book.seeders) }))
    .sort((a, b) => b.score - a.score || b.book.seeders - a.book.seeders)
    .map(({ book }) => book);
}
