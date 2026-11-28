/**
 * Component: Ebook Search Relevance
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Ranks indexer books against the query the user actually typed.
 *
 * Seeders alone are a terrible proxy for relevance on a general tracker: a
 * well-seeded cookbook or RPG sourcebook outranks the novel whose title was
 * searched for. Scoring is therefore coverage-of-the-query first (does the
 * title contain what was asked for?), concision second (how much unrelated
 * text surrounds it?), with seeders only breaking near-ties.
 */

import { normalizeForKey } from './ebook-release-parser';

/** Words that carry no discriminating weight in a title match. */
const STOPWORDS = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'for']);

function tokenize(value: string): string[] {
  return normalizeForKey(value).split(' ').filter(Boolean);
}

function contentTokens(tokens: string[]): string[] {
  const content = tokens.filter((t) => !STOPWORDS.has(t));
  // A query that is nothing but stopwords still has to match something
  return content.length > 0 ? content : tokens;
}

/**
 * How much of the query the title covers, penalised by surrounding noise.
 *
 * Returns 0..2 — above 1 only for an exact or leading title match.
 */
export function scoreTitleRelevance(query: string, title: string): number {
  const queryTokens = contentTokens(tokenize(query));
  const titleTokens = tokenize(title);
  if (queryTokens.length === 0 || titleTokens.length === 0) return 0;

  const titleSet = new Set(titleTokens);
  const matched = queryTokens.filter((t) => titleSet.has(t)).length;
  const coverage = matched / queryTokens.length;
  if (coverage === 0) return 0;

  // Words in the title that the query did not ask for. "The Lord of the Rings
  // Sketchbook" carries one; a 12-word cookbook subtitle carries many.
  const titleContent = contentTokens(titleTokens);
  const querySet = new Set(queryTokens);
  const extra = titleContent.filter((t) => !querySet.has(t)).length;
  const concision = queryTokens.length / (queryTokens.length + extra);

  let score = coverage * concision;

  const normalizedQuery = contentTokens(tokenize(query)).join(' ');
  const normalizedTitle = contentTokens(titleTokens).join(' ');
  if (normalizedTitle === normalizedQuery) {
    score += 1; // exact title
  } else if (coverage === 1 && normalizedTitle.startsWith(normalizedQuery)) {
    score += 0.35; // the queried title, plus a subtitle or edition
  }

  return score;
}

/**
 * Seeders as a tie-breaker only: capped well below the gap between a relevant
 * and an irrelevant title, so health never outranks what was asked for.
 */
export function seederBoost(seeders: number): number {
  if (!seeders || seeders <= 0) return 0;
  return Math.min(0.12, Math.log10(1 + seeders) / 30);
}

export function scoreBook(query: string, title: string, seeders: number): number {
  const relevance = scoreTitleRelevance(query, title);
  if (relevance === 0) return 0;
  return relevance + seederBoost(seeders);
}
