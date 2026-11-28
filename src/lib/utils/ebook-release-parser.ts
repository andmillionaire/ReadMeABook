/**
 * Component: Ebook Release Name Parser
 * Documentation: documentation/integrations/ebook-metadata.md
 *
 * Turns indexer release names into book metadata. MyAnonamouse, the ebook
 * indexer this targets, is highly regular:
 *
 *   Dungeon Crawler Carl by Matt Dinniman [ENG / AZW3 EPUB MOBI]
 *   Dungeon Crawler Carl by Matt Dinniman [FRE / EPUB] [VIP]
 *
 * i.e. "<title> by <authors> [<LANG> / <FORMATS>]" with optional trailing
 * tags. Anything that does not match degrades to title-only rather than
 * inventing an author.
 */

export interface ParsedEbookRelease {
  title: string;
  author: string | null;
  language: string | null;
  formats: string[];
  /** Normalized "author::title" identity used to group releases of one book. */
  bookKey: string;
}

const KNOWN_FORMATS = [
  'EPUB', 'MOBI', 'AZW3', 'AZW', 'PDF', 'CBR', 'CBZ', 'DJVU', 'FB2', 'LIT',
  'TXT', 'RTF', 'DOC', 'DOCX', 'HTML', 'M4B', 'MP3',
];

/** Trailing bracket groups: [ENG / EPUB], [VIP], (retail) ... */
const TRAILING_TAG = /\s*[[(]([^\])]*)[\])]\s*$/;

function titleCase(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Lowercase, strip punctuation and collapse spaces, for identity only. */
export function normalizeForKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Pull bracket groups off the end, collecting language and formats.
 * Returns the remaining head plus what was found.
 */
function stripTags(raw: string): { head: string; language: string | null; formats: string[] } {
  let head = raw.trim();
  let language: string | null = null;
  const formats = new Set<string>();

  // Release names carry at most a handful of trailing groups
  for (let i = 0; i < 6; i++) {
    const match = head.match(TRAILING_TAG);
    if (!match) break;

    const inner = match[1];
    const [left, right] = inner.includes('/')
      ? [inner.slice(0, inner.indexOf('/')), inner.slice(inner.indexOf('/') + 1)]
      : [inner, ''];

    const leftToken = left.trim().toUpperCase();
    // A 3-letter code before the slash is the language (ENG, FRE, POL, DAN)
    if (right && /^[A-Z]{2,3}$/.test(leftToken)) {
      language = leftToken;
    }

    for (const token of inner.split(/[\s/,]+/)) {
      const upper = token.trim().toUpperCase();
      if (KNOWN_FORMATS.includes(upper)) formats.add(upper);
    }

    head = head.slice(0, match.index).trim();
  }

  return { head, language, formats: Array.from(formats) };
}

/**
 * Split "<title> by <authors>" on the LAST " by ", so titles containing the
 * word survive (e.g. "Death by Design by Jane Doe").
 */
function splitTitleAuthor(head: string): { title: string; author: string | null } {
  const match = head.match(/^(.*)\sby\s([^-]+)$/i);
  if (!match) return { title: titleCase(head), author: null };

  const title = titleCase(match[1]);
  const author = titleCase(match[2]);

  if (!title || !author) return { title: titleCase(head), author: null };
  return { title, author };
}

export function parseEbookRelease(releaseName: string): ParsedEbookRelease {
  const { head, language, formats } = stripTags(releaseName || '');
  const { title, author } = splitTitleAuthor(head);

  return {
    title,
    author,
    language,
    formats,
    bookKey: `${normalizeForKey(author || '')}::${normalizeForKey(title)}`,
  };
}

/** Stable, URL-safe identity for a parsed book, used as Audiobook.sourceKey. */
export function toIndexerSourceKey(bookKey: string): string {
  const slug = bookKey.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 180);
  return `indexer:${slug}`;
}
