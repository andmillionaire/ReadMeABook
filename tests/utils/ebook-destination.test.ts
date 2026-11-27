/**
 * Component: Ebook Destination Utility Tests
 * Documentation: documentation/integrations/ebook-sidecar.md
 */

import { describe, expect, it } from 'vitest';
import {
  resolveEbookDestination,
  validateEbookDestinationPath,
} from '@/lib/utils/ebook-destination';

describe('validateEbookDestinationPath', () => {
  it('treats null, undefined and empty string as "inherit global"', () => {
    for (const input of [null, undefined, '', '   ']) {
      const result = validateEbookDestinationPath(input);
      expect(result.ok).toBe(true);
      expect(result.value).toBeNull();
    }
  });

  it('accepts an absolute path and trims whitespace', () => {
    const result = validateEbookDestinationPath('  /ebooks/andrew  ');
    expect(result.ok).toBe(true);
    expect(result.value).toBe('/ebooks/andrew');
  });

  it('strips trailing slashes but preserves root', () => {
    expect(validateEbookDestinationPath('/ebooks/andrew//').value).toBe('/ebooks/andrew');
    expect(validateEbookDestinationPath('/').value).toBe('/');
  });

  it('rejects relative paths', () => {
    const result = validateEbookDestinationPath('ebooks/andrew');
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/absolute/i);
  });

  it('rejects traversal segments', () => {
    const result = validateEbookDestinationPath('/ebooks/../etc');
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/\.\./);
  });

  it('allows ".." as a substring inside a legitimate name', () => {
    const result = validateEbookDestinationPath('/ebooks/my..books');
    expect(result.ok).toBe(true);
    expect(result.value).toBe('/ebooks/my..books');
  });

  it('rejects null bytes', () => {
    const result = validateEbookDestinationPath('/ebooks/\0bad');
    expect(result.ok).toBe(false);
  });

  it('rejects non-string input', () => {
    expect(validateEbookDestinationPath(42).ok).toBe(false);
    expect(validateEbookDestinationPath({}).ok).toBe(false);
  });
});

describe('resolveEbookDestination', () => {
  it('returns null when the user has no override', () => {
    expect(resolveEbookDestination(null)).toBeNull();
    expect(resolveEbookDestination(undefined)).toBeNull();
    expect(resolveEbookDestination({ ebookDestinationPath: null })).toBeNull();
    expect(resolveEbookDestination({ ebookDestinationPath: '' })).toBeNull();
  });

  it('returns the normalized override when set', () => {
    expect(resolveEbookDestination({ ebookDestinationPath: '/ebooks/andrew/' })).toBe(
      '/ebooks/andrew'
    );
  });

  it('falls back to null when a stored value is somehow invalid', () => {
    // Defensive: a relative path must never be handed to the organizer
    expect(resolveEbookDestination({ ebookDestinationPath: 'relative/path' })).toBeNull();
  });
});
