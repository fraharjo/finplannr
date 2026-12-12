// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { GuidedOnboardingFlow } from '../GuidedOnboardingFlow';

const { pushMock, refreshMock, createGuidedHouseholdMock } = vi.hoisted(
  () => ({
    pushMock: vi.fn(),
    refreshMock: vi.fn(),
    createGuidedHouseholdMock: vi.fn(),
  }),
);

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
  }),
}));

vi.mock('@/lib/actions/household', () => ({
  createGuidedHouseholdAction: createGuidedHouseholdMock,
}));

beforeEach(() => {
  vi.clearAllMocks();
  createGuidedHouseholdMock.mockResolvedValue({
    ok: true,
    householdId: '22222222-2222-4222-8222-222222222222',
  });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('GuidedOnboardingFlow', () => {
  it('supports "Lewati / Atur manual" skip path immediately', async () => {
    render(<GuidedOnboardingFlow userLabel="Fadli" />);

    fireEvent.click(
      screen.getByRole('button', { name: /lewati \/ atur manual/i }),
    );

    await waitFor(() => {
      expect(createGuidedHouseholdMock).toHaveBeenCalledWith({
        mode: 'explore',
        skipped: true,
      });
    });
    expect(pushMock).toHaveBeenCalledWith('/');
  });

  it('walks through Solo mode 5 steps and submits structured onboarding profile', async () => {
    render(<GuidedOnboardingFlow userLabel="Fadli" />);

    // Step 1: Solo
    fireEvent.click(screen.getByRole('button', { name: /diri sendiri dulu/i }));

    // Step 2: Multi-select goals
    fireEvent.click(
      screen.getByRole('button', { name: /rapihin pengeluaran bulanan/i }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /bangun dana darurat/i }),
    );
    fireEvent.click(screen.getByRole('button', { name: /lanjut/i }));

    // Step 3: Cadence
    fireEvent.click(
      screen.getByRole('button', { name: /seminggu sekali pas santai/i }),
    );

    // Step 4: Optional estimate
    fireEvent.click(
      screen.getByRole('button', { name: /rp5 juta - rp15 juta/i }),
    );

    // Step 5: Summary & Confirm
    expect(screen.getByText('Keuangan Pribadi')).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: /gas, masuk ke aplikasi/i }),
    );

    await waitFor(() => {
      expect(createGuidedHouseholdMock).toHaveBeenCalledWith({
        mode: 'solo',
        name: 'Keuangan Pribadi',
        primaryGoals: ['cashflow', 'emergency_fund'],
        trackingCadence: 'weekly',
        monthlyEstimateRange: '5m_to_15m',
        skipped: false,
      });
    });
    expect(pushMock).toHaveBeenCalledWith('/');
  });

  it('transitions CatMascot to yawning and lounging when user is idle', () => {
    vi.useFakeTimers();
    const { container } = render(<GuidedOnboardingFlow userLabel="Fadli" />);

    expect(
      container.querySelector('[data-mascot-state="greeting"]'),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(16000);
    });
    expect(
      container.querySelector('[data-mascot-state="yawning"]'),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(20000);
    });
    expect(
      container.querySelector('[data-mascot-state="lounging"]'),
    ).toBeTruthy();
  });
});
