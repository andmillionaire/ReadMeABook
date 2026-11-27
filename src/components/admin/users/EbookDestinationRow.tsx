/**
 * Component: Per-User Ebook Destination Row
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Admin control for User.ebookDestinationPath. Empty = inherit global media_dir.
 */

'use client';

import { useEffect, useState } from 'react';
import { validateEbookDestinationPath } from '@/lib/utils/ebook-destination';

interface EbookDestinationRowProps {
  /** Current stored value (null = inherit global media_dir) */
  value: string | null;
  /** Global media_dir, shown as placeholder so admins know the inherited default */
  globalMediaDir: string;
  onSave: (value: string | null) => Promise<void> | void;
}

export default function EbookDestinationRow({ value, globalMediaDir, onSave }: EbookDestinationRowProps) {
  const [draft, setDraft] = useState(value ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Re-sync when the admin switches to a different user
  useEffect(() => {
    setDraft(value ?? '');
    setError(null);
  }, [value]);

  const isDirty = (draft.trim() || null) !== (value ?? null);

  const handleSave = async () => {
    const validation = validateEbookDestinationPath(draft);
    if (!validation.ok) {
      setError(validation.error ?? 'Invalid path');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await onSave(validation.value ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-start gap-4 p-3 border border-gray-200 dark:border-gray-700 rounded-lg">
      <div className="flex-1">
        <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
          Ebook Destination
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
          Where this user&apos;s ebooks are organized. Leave empty to use the global library path.
          Audiobooks are unaffected.
        </p>

        <div className="flex items-center gap-2 mt-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={globalMediaDir}
            aria-label="Ebook destination path"
            spellCheck={false}
            className="flex-1 px-2 py-1 text-sm font-mono rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            onClick={handleSave}
            disabled={!isDirty || saving}
            className="px-3 py-1 text-sm rounded bg-blue-600 text-white disabled:opacity-50 disabled:cursor-not-allowed hover:bg-blue-700 transition-colors"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>

        {error && (
          <p className="text-xs text-red-600 dark:text-red-400 mt-1">{error}</p>
        )}
      </div>
    </div>
  );
}
