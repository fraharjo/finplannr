// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AppError from '../error';

describe('AppError boundary', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders accessible retry and home recovery controls and triggers retry/reset', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const retryMock = vi.fn();
    const resetMock = vi.fn();

    render(
      <AppError
        error={Object.assign(new Error('Database unavailable'), {
          digest: 'ERR-1234',
        })}
        retry={retryMock}
        reset={resetMock}
      />,
    );

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('ERR-1234')).toBeTruthy();

    const retryBtn = screen.getByRole('button', { name: 'Coba lagi' });
    expect(retryBtn.className).toContain('min-h-[44px]');
    fireEvent.click(retryBtn);
    expect(retryMock).toHaveBeenCalledTimes(1);

    const homeLink = screen.getByRole('link', { name: 'Kembali ke Beranda' });
    expect(homeLink.getAttribute('href')).toBe('/');
    expect(homeLink.className).toContain('min-h-[44px]');

    consoleSpy.mockRestore();
  });

  it('falls back to reset when retry is omitted', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const resetMock = vi.fn();

    render(<AppError error={new Error('Client error')} reset={resetMock} />);
    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(resetMock).toHaveBeenCalledTimes(1);

    consoleSpy.mockRestore();
  });
});
