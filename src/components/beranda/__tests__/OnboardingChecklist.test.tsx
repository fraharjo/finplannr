// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { OnboardingChecklist } from '../OnboardingChecklist';

const { refreshMock, copyPreviousMonthSnapshotMock } = vi.hoisted(() => ({
  refreshMock: vi.fn(),
  copyPreviousMonthSnapshotMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: refreshMock,
  }),
}));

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

vi.mock('@/lib/actions/snapshots', () => ({
  copyPreviousMonthSnapshot: copyPreviousMonthSnapshotMock,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('OnboardingChecklist & CopyPreviousMonthButton', () => {
  it('renders the 3 onboarding steps linking to /cashflow, /kekayaan, and /check-up', () => {
    render(
      <OnboardingChecklist
        householdName="Keluarga Budi"
        year={2026}
        month={12}
        canCopyPreviousMonth={false}
        previousPeriod={{ year: 2026, month: 11 }}
      />,
    );

    expect(screen.getByText('Selamat datang, Keluarga Budi')).toBeTruthy();

    const step1 = screen.getByRole('link', {
      name: /1\. Isi penghasilan & pengeluaran/i,
    });
    const step2 = screen.getByRole('link', {
      name: /2\. Isi aset & utang/i,
    });
    const step3 = screen.getByRole('link', {
      name: /3\. Lihat hasil check up/i,
    });

    expect(step1.getAttribute('href')).toBe('/cashflow');
    expect(step2.getAttribute('href')).toBe('/kekayaan');
    expect(step3.getAttribute('href')).toBe('/check-up');
    expect(
      screen.queryByRole('button', { name: /Salin dari bulan lalu/i }),
    ).toBeNull();
  });

  it('calls copyPreviousMonthSnapshot and refreshes router when Salin dari bulan lalu is clicked', async () => {
    copyPreviousMonthSnapshotMock.mockResolvedValue({
      ok: true,
      copiedCount: 5,
      updatedCount: 2,
    });

    render(
      <OnboardingChecklist
        householdName="Keluarga Budi"
        year={2026}
        month={12}
        canCopyPreviousMonth={true}
        previousPeriod={{ year: 2026, month: 11 }}
      />,
    );

    const copyButton = screen.getByRole('button', {
      name: /Salin dari bulan lalu/i,
    });
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(copyPreviousMonthSnapshotMock).toHaveBeenCalledWith(2026, 12);
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });

    expect(
      screen.getByText(/7 pos dari November 2026 berhasil disalin/i),
    ).toBeTruthy();
  });
});
