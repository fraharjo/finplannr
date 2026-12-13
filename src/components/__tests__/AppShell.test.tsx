// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AppShell } from '../AppShell';

const mockUsePathname = vi.fn(() => '/');

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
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
      name: 'Keluarga dan pengaturan',
    });
    expect(keluargaLink.getAttribute('href')).toBe('/keluarga');

    const mobileNav = within(
      screen.getByRole('navigation', { name: 'Navigasi utama' }),
    );
    const beranda = mobileNav.getByRole('link', { name: 'Beranda' });
    const cashflow = mobileNav.getByRole('link', { name: 'Cashflow' });
    const kekayaan = mobileNav.getByRole('link', { name: 'Kekayaan' });
    const checkUp = mobileNav.getByRole('link', { name: 'Check Up' });
    const addButton = mobileNav.getByRole('button', {
      name: 'Catat transaksi baru',
    });

    expect(
      screen.getByRole('navigation', { name: 'Menu utama desktop' }),
    ).toBeTruthy();

    expect(beranda.getAttribute('href')).toBe('/');
    expect(cashflow.getAttribute('href')).toBe('/cashflow');
    expect(kekayaan.getAttribute('href')).toBe('/kekayaan');
    expect(checkUp.getAttribute('href')).toBe('/check-up');
    expect(addButton).toBeTruthy();

    expect(cashflow.getAttribute('aria-current')).toBe('page');
    expect(cashflow.className).toContain('text-accent');
    expect(cashflow.className).toContain('font-bold');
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
      screen.getByRole('link', { name: /Input manual/i }).getAttribute('href'),
    ).toBe('/transaksi/baru?mode=manual');
    expect(
      screen.getByRole('link', { name: /Tarik tunai/i }).getAttribute('href'),
    ).toBe('/transaksi/baru?mode=tarik-tunai');
    expect(
      screen.getByRole('link', { name: /Bayar Kartu Kredit/i }).getAttribute('href'),
    ).toBe('/transaksi/baru?mode=bayar-cc');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
