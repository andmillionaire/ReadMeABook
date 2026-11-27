/**
 * Component: Ebook Destination Resolution
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Per-user ebook destination override. Audiobook organization is unaffected —
 * only the ebook branch of organize-files consults these helpers.
 */

export interface EbookDestinationValidation {
  ok: boolean;
  /** Normalized value when ok: absolute path, or null meaning "use global media_dir" */
  value?: string | null;
  error?: string;
}

/**
 * Validate and normalize an admin-supplied ebook destination path.
 *
 * Accepts: null / undefined / '' → null (use global media_dir)
 *          absolute POSIX path   → trimmed, trailing slashes stripped
 *
 * Rejects: non-strings, relative paths, '..' traversal segments, NUL bytes.
 */
export function validateEbookDestinationPath(input: unknown): EbookDestinationValidation {
  if (input === null || input === undefined) {
    return { ok: true, value: null };
  }

  if (typeof input !== 'string') {
    return { ok: false, error: 'ebookDestinationPath must be a string or null' };
  }

  const trimmed = input.trim();
  if (trimmed === '') {
    return { ok: true, value: null };
  }

  if (trimmed.includes('\0')) {
    return { ok: false, error: 'ebookDestinationPath must not contain null bytes' };
  }

  if (!trimmed.startsWith('/')) {
    return { ok: false, error: 'ebookDestinationPath must be an absolute path (start with /)' };
  }

  const segments = trimmed.split('/');
  if (segments.some((segment) => segment === '..')) {
    return { ok: false, error: 'ebookDestinationPath must not contain ".." segments' };
  }

  // Strip trailing slashes, but never reduce the value below root
  const normalized = trimmed.replace(/\/+$/, '') || '/';

  return { ok: true, value: normalized };
}

/**
 * Resolve the media directory to organize an ebook into.
 * Returns null when the user has no override (caller falls back to global media_dir).
 */
export function resolveEbookDestination(
  user: { ebookDestinationPath?: string | null } | null | undefined
): string | null {
  const raw = user?.ebookDestinationPath;
  if (!raw) return null;

  const validation = validateEbookDestinationPath(raw);
  return validation.ok ? validation.value ?? null : null;
}
