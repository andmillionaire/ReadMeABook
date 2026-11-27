/**
 * Component: Request Type Selector
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Three-way choice shown on the book details modal: audiobook, ebook, or both.
 * Ebook options are disabled when no ebook source is configured.
 */

'use client';

export type RequestType = 'audiobook' | 'ebook' | 'both';

interface RequestTypeSelectorProps {
  value: RequestType;
  onChange: (value: RequestType) => void;
  /** False when neither Anna's Archive nor indexer search is enabled */
  ebookSourcesEnabled: boolean;
  disabled?: boolean;
}

const OPTIONS: { value: RequestType; label: string; needsEbook: boolean }[] = [
  { value: 'audiobook', label: 'Audiobook', needsEbook: false },
  { value: 'ebook', label: 'Ebook', needsEbook: true },
  { value: 'both', label: 'Both', needsEbook: true },
];

export default function RequestTypeSelector({
  value,
  onChange,
  ebookSourcesEnabled,
  disabled = false,
}: RequestTypeSelectorProps) {
  return (
    <div>
      <div
        role="radiogroup"
        aria-label="Request type"
        className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-gray-100 dark:bg-gray-800"
      >
        {OPTIONS.map((option) => {
          const isDisabled = disabled || (option.needsEbook && !ebookSourcesEnabled);
          const isSelected = value === option.value;

          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={option.label}
              disabled={isDisabled}
              title={
                option.needsEbook && !ebookSourcesEnabled
                  ? 'No ebook source is enabled. Configure one in Settings → E-book Sidecar.'
                  : undefined
              }
              onClick={() => {
                if (!isDisabled) onChange(option.value);
              }}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                isSelected
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
              } ${isDisabled ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {!ebookSourcesEnabled && (
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1.5">
          Ebook options need a source enabled in Settings → E-book Sidecar.
        </p>
      )}
    </div>
  );
}
