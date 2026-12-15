'use client';

import {
  type ChangeEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  useId,
} from 'react';
import {
  formatRupiah,
  MAX_RUPIAH_AMOUNT,
  parseRupiahInput,
} from '@/lib/format/rupiah';

export interface RupiahInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'value' | 'onChange' | 'type' | 'prefix'
  > {
  /** Integer Rupiah amount. Zero renders empty with placeholder "0". */
  value: number;
  /** Called with the parsed non-negative integer Rupiah amount. */
  onChange: (value: number) => void;
  /** Maximum allowed Rupiah amount (defaults to 999.999.999.999.999). */
  maxAmount?: number;
  label?: string;
  helperText?: string;
  error?: string;
  prefix?: string;
  showPrefix?: boolean;
  containerClassName?: string;
}

/**
 * Controlled Rupiah currency input formatted with Indonesian dot thousand
 * separators and a mobile numeric keyboard.
 */
export function RupiahInput({
  value,
  onChange,
  maxAmount = MAX_RUPIAH_AMOUNT,
  label,
  helperText,
  error,
  prefix = 'Rp',
  showPrefix = true,
  containerClassName,
  className,
  id,
  placeholder = '0',
  disabled,
  onKeyDown,
  ...inputProps
}: RupiahInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const helperId = `${inputId}-helper`;

  const displayValue = value > 0 ? formatRupiah(value) : '';
  const describedBy =
    [error ? errorId : null, helperText ? helperId : null]
      .filter(Boolean)
      .join(' ') || undefined;

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key.length === 1 && !/^\d$/.test(event.key)) {
      event.preventDefault();
    }
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const parsed = parseRupiahInput(event.target.value, maxAmount);
    onChange(parsed);
  }

  return (
    <div className={containerClassName}>
      {label && (
        <label
          htmlFor={inputId}
          className="mb-1.5 block text-xs font-medium text-text-secondary"
        >
          {label}
        </label>
      )}

      <div
        className={[
          'flex min-h-[44px] items-center rounded-[var(--radius-control)] border px-3 transition-colors',
          'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent has-[:focus-visible]:outline-offset-2',
          disabled
            ? 'cursor-not-allowed border-border bg-canvas opacity-60'
            : error
              ? 'border-status-danger bg-surface'
              : 'border-border bg-surface focus-within:border-accent',
        ].join(' ')}
      >
        {showPrefix && (
          <span
            aria-hidden="true"
            className="mr-2 select-none text-xs font-semibold text-text-secondary"
          >
            {prefix}
          </span>
        )}

        <input
          {...inputProps}
          id={inputId}
          type="text"
          inputMode="numeric"
          pattern="[0-9.]*"
          autoComplete="off"
          value={displayValue}
          placeholder={placeholder}
          disabled={disabled}
          onKeyDown={handleKeyDown}
          onChange={handleChange}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={[
            'min-h-[44px] w-full min-w-0 bg-transparent text-sm font-medium text-text-primary tabular-nums placeholder:text-text-secondary/70 focus:outline-none disabled:cursor-not-allowed',
            className ?? '',
          ]
            .filter(Boolean)
            .join(' ')}
        />
      </div>

      {error && (
        <p
          id={errorId}
          role="alert"
          className="mt-1.5 text-xs font-medium text-[#991B1B]"
        >
          {error}
        </p>
      )}

      {helperText && (
        <p id={helperId} className="mt-1.5 text-xs text-text-secondary">
          {helperText}
        </p>
      )}
    </div>
  );
}
