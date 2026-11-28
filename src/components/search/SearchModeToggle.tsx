/**
 * Component: Search Mode Toggle
 * Documentation: documentation/frontend/components.md
 *
 * Switches the search page between Audible (audiobooks) and Google Books
 * (ebooks). Ebook mode exists because Audible only lists titles that were
 * published as audiobooks.
 */

'use client';

import React from 'react';

export type SearchMode = 'audiobooks' | 'ebooks';

interface SearchModeToggleProps {
  value: SearchMode;
  onChange: (mode: SearchMode) => void;
  disabled?: boolean;
}

const MODES: Array<{ id: SearchMode; label: string }> = [
  { id: 'audiobooks', label: 'Audiobooks' },
  { id: 'ebooks', label: 'Ebooks' },
];

export function SearchModeToggle({ value, onChange, disabled = false }: SearchModeToggleProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Search type"
      className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700"
    >
      {MODES.map((mode) => {
        const active = value === mode.id;
        return (
          <button
            key={mode.id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(mode.id)}
            className={`
              px-5 py-2 rounded-lg text-sm font-semibold transition-all duration-200
              disabled:opacity-50 disabled:cursor-not-allowed
              ${active
                ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
              }
            `}
          >
            {mode.label}
          </button>
        );
      })}
    </div>
  );
}
