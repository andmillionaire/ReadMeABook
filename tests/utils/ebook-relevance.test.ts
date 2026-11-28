/**
 * Component: Ebook Search Relevance Tests
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Fixtures are real MyAnonamouse titles taken from a live "the lord of the
 * rings" and "dune" search, which is what exposed seeder-ordering as useless:
 * a 103-seeder cookbook sat above everything else.
 */

import { describe, expect, it } from 'vitest';
import { scoreTitleRelevance, seederBoost, scoreBook } from '@/lib/utils/ebook-relevance';

describe('scoreTitleRelevance', () => {
  it('scores an exact title above everything else', () => {
    const exact = scoreTitleRelevance('dune', 'Dune');
    const saga = scoreTitleRelevance('dune', 'The Complete Dune Saga - With Bonuses');
    expect(exact).toBeGreaterThan(1);
    expect(exact).toBeGreaterThan(saga);
  });

  it('prefers the queried title plus a subtitle over an unrelated long title', () => {
    const withSubtitle = scoreTitleRelevance('project hail mary', 'Project Hail Mary: A Novel');
    const unrelated = scoreTitleRelevance(
      'project hail mary',
      'The Mary Shelley Project: Essays on Hail and Storm in Gothic Fiction'
    );
    expect(withSubtitle).toBeGreaterThan(unrelated);
  });

  it('demotes a well-padded title that merely contains the query', () => {
    const sketchbook = scoreTitleRelevance('the lord of the rings', 'The Lord of the Rings Sketchbook');
    const cookbook = scoreTitleRelevance(
      'the lord of the rings',
      'The Unofficial Lord of the Rings Cookbook: From Hobbiton to Mordor, Over 60 Recipes'
    );
    expect(sketchbook).toBeGreaterThan(cookbook);
  });

  it('ignores stopwords so "the" does not earn coverage', () => {
    expect(scoreTitleRelevance('the lord of the rings', 'The Hobbit')).toBe(0);
  });

  it('returns 0 when nothing matches', () => {
    expect(scoreTitleRelevance('dune', 'Pride and Prejudice')).toBe(0);
  });

  it('handles empty input without throwing', () => {
    expect(scoreTitleRelevance('', 'Dune')).toBe(0);
    expect(scoreTitleRelevance('dune', '')).toBe(0);
  });

  it('is case and punctuation insensitive', () => {
    expect(scoreTitleRelevance('project hail mary', 'PROJECT HAIL MARY')).toBe(
      scoreTitleRelevance('project hail mary', 'Project: Hail Mary')
    );
  });
});

describe('seederBoost', () => {
  it('is zero for a dead release', () => {
    expect(seederBoost(0)).toBe(0);
  });

  it('grows with seeders but stays capped', () => {
    expect(seederBoost(10)).toBeLessThan(seederBoost(1000));
    expect(seederBoost(100000)).toBeLessThanOrEqual(0.12);
  });
});

describe('scoreBook', () => {
  it('never lets seeders rescue an irrelevant title', () => {
    expect(scoreBook('dune', 'Pride and Prejudice', 99999)).toBe(0);
  });

  it('keeps a relevant low-seed book above an irrelevant high-seed one', () => {
    const relevant = scoreBook('the lord of the rings', 'The Lord of the Rings', 2);
    const padded = scoreBook(
      'the lord of the rings',
      'The Unofficial Lord of the Rings Cookbook: From Hobbiton to Mordor, Over 60 Recipes',
      103
    );
    expect(relevant).toBeGreaterThan(padded);
  });

  it('uses seeders to separate equally relevant books', () => {
    const healthy = scoreBook('dune', 'Dune', 500);
    const sickly = scoreBook('dune', 'Dune', 1);
    expect(healthy).toBeGreaterThan(sickly);
  });
});
