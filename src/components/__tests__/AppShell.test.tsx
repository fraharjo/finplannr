// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AppShell } from '../AppShell';

const mockUsePathname = vi.fn(() => '/');

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
  }),
}));

vi.mock('@/lib/actions/transactions', () => ({
  getTransactionSheetContext: vi.fn().mockResolvedValue({
    wallets: [],
    cashflowCategories: [],
    cashflowEntries: [],
  }),
  recordTransaction: vi.fn().mockResolvedValue({ ok: true }),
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

afterEach(() => {
  cleanup();
  mockUsePathname.mockReturnValue('/');
});

describe('AppShell, BottomNav & AddTransactionSheet', () => {
  it('renders header title, optional subtitle, /keluarga link, and 5-slot BottomNav', () => {
    mockUsePathname.mockReturnValue('/cashflow');

    render(
      <AppShell title="Cashflow" subtitle="Desember 2026">
        <p>Konten utama</p>
      </AppShell>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Cashflow' })).toBeTruthy();
    expect(screen.getByText('Desember 2026')).toBeTruthy();
    expect(screen.getByRole('main').className).toContain(
      'pb-[calc(6rem+env(safe-area-inset-bottom))]',
    );

    const keluargaLink = screen.getByRole('link', {
      name: 'Akun dan profil',
    });
    expect(keluargaLink.getAttribute('href')).toBe('/keluarga');

    const mobileNav = within(
      screen.getByRole('navigation', { name: 'Navigasi utama' }),
    );
    const beranda = mobileNav.getByRole('link', { name: 'Beranda' });
    const budget = mobileNav.getByRole('link', { name: 'Budget' });
    const dompet = mobileNav.getByRole('link', { name: 'Dompet' });
    const target = mobileNav.getByRole('link', { name: 'Target' });
    const addButton = mobileNav.getByRole('button', {
      name: 'Catat transaksi baru',
    });

    expect(
      screen.getByRole('navigation', { name: 'Menu utama desktop' }),
    ).toBeTruthy();

    expect(beranda.getAttribute('href')).toBe('/');
    expect(budget.getAttribute('href')).toBe('/cashflow');
    expect(dompet.getAttribute('href')).toBe('/kekayaan');
    expect(target.getAttribute('href')).toBe('/goals');
    expect(addButton).toBeTruthy();

    expect(budget.getAttribute('aria-current')).toBe('page');
    expect(budget.className).toContain('text-accent');
    expect(budget.className).toContain('font-bold');
    expect(beranda.getAttribute('aria-current')).toBeNull();
  });

  it('opens AddTransactionSheet from center + button and closes on Escape', () => {
    render(
      <AppShell title="Beranda">
        <p>Ringkasan</p>
      </AppShell>,
    );

    expect(screen.queryByRole('dialog')).toBeNull();

    const addButton = screen.getByRole('button', { name: 'Catat transaksi baru' });
    fireEvent.click(addButton);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();

    expect(
      screen.getByRole('tab', { name: 'Catat Cepat' }),
    ).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Manual' })).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: 'Pindah Saldo' }),
    ).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
