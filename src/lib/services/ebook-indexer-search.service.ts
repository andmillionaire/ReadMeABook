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
 */

import { getConfigService } from '@/lib/services/config.service';
import { getProwlarrService } from '@/lib/integrations/prowlarr.service';
import { groupIndexersByCategories } from '@/lib/utils/indexer-grouping';
import { parseEbookRelease, toIndexerSourceKey } from '@/lib/utils/ebook-release-parser';
import { RMABLogger } from '@/lib/utils/logger';

const logger = RMABLogger.create('EbookIndexerSearch');

const MAX_RESULTS_PER_GROUP = 100;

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
  const releases = [];

  for (const group of groups) {
    try {
      const groupResults = await prowlarr.search(trimmed, {
        categories: group.categories,
        indexerIds: group.indexerIds,
        minSeeders: 0, // Ebooks legitimately have few seeders
        maxResults: MAX_RESULTS_PER_GROUP,
      });
      releases.push(...groupResults);
    } catch (error) {
      logger.error(
        `Indexer group search failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  logger.info(`"${trimmed}": ${releases.length} release(s) from indexers`);

  return collapseReleasesToBooks(releases);
}

interface ReleaseLike {
  title: string;
  size?: number;
  seeders?: number;
  indexer?: string;
}

/** Group releases by parsed author+title, keeping the healthiest release. */
export function collapseReleasesToBooks(releases: ReleaseLike[]): IndexerEbookBook[] {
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

  return Array.from(byBook.values())
    .filter((book) => book.formats.length === 0 || book.formats.some((f) => EBOOK_FORMATS.has(f)))
    .sort((a, b) => b.seeders - a.seeders);
}
