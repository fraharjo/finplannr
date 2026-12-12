// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { RatioResult } from '@/lib/finance/types';
import { CheckUpRatioCard } from '../CheckUpRatioCard';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
});

const KURANG_RATIO: RatioResult = {
  id: 'liquidity',
  order: 1,
  name: 'Likuiditas (Dana darurat)',
  unit: 'multiplier',
  value: 2.5,
  displayValue: '2,5x',
  benchmarkLabel: '6-12 kali',
  status: 'kurang',
  statusLabel: 'Gas benerin',
  commentary: 'Baru kuat 2,5 bulan nih. Tambah dikit-dikit sampai 6 ya.',
};

const AMAN_RATIO: RatioResult = {
  ...KURANG_RATIO,
  id: 'savings',
  order: 3,
  name: 'Tabungan',
  unit: 'percent',
  value: 20,
  displayValue: '20%',
  benchmarkLabel: 'Min 10%',
  status: 'aman',
  statusLabel: 'Aman',
  commentary: 'Mantap! Future you bilang makasih.',
};

describe('CheckUpRatioCard', () => {
  it('toggles formula transparency info panel when (i) button is clicked', () => {
    render(<CheckUpRatioCard ratio={KURANG_RATIO} year={2026} month={12} />);

    const infoBtn = screen.getByRole('button', {
      name: /rumus likuiditas/i,
    });
    expect(infoBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/Aset lancar \/ Pengeluaran/i)).toBeNull();

    fireEvent.click(infoBtn);
    expect(infoBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Aset lancar \/ Pengeluaran/i)).toBeTruthy();
  });

  it('renders contextual CTA link for kurang ratios and hides it for aman ratios', () => {
    const { rerender } = render(
      <CheckUpRatioCard ratio={KURANG_RATIO} year={2026} month={12} />,
    );
    const cta = screen.getByRole('link', { name: /atur dana darurat/i });
    expect(cta.getAttribute('href')).toBe(
      '/kekayaan?year=2026&month=12&from=checkup',
    );

    rerender(<CheckUpRatioCard ratio={AMAN_RATIO} year={2026} month={12} />);
    expect(screen.queryByRole('link', { name: /atur/i })).toBeNull();
  });
});
