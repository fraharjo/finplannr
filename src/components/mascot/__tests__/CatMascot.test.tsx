// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CatMascot } from '../CatMascot';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CatMascot', () => {
  it('renders accessible image for each state', () => {
    const states = [
      'greeting',
      'walking',
      'stretching',
      'yawning',
      'lounging',
      'sleeping',
    ] as const;

    for (const state of states) {
      const { unmount } = render(<CatMascot state={state} />);
      const img = screen.getByRole('img');
      expect(img.getAttribute('src')).toMatch(/^\/mascot\/.+\.webp$/);
      expect(img.getAttribute('alt')).toBeTruthy();
      unmount();
    }
  });

  it('shows interactive encouraging speech bubble when tapped', () => {
    render(<CatMascot state="greeting" interactive />);
    const btn = screen.getByRole('button', { name: /sapa maskot finplannr/i });
    fireEvent.click(btn);
    expect(screen.getByRole('status').textContent).toBeTruthy();
  });

  it('renders patrol container for walking state', () => {
    const { container } = render(<CatMascot state="walking" />);
    expect(container.querySelector('[data-mascot-state="walking"]')).toBeTruthy();
  });

  it('supports floating bottom placement and hold-to-drag without triggering poke bubble', () => {
    const { container } = render(
      <CatMascot state="greeting" interactive floating />,
    );
    const wrapper = container.querySelector(
      '[data-mascot-floating="true"]',
    ) as HTMLElement;
    expect(wrapper).toBeTruthy();
    expect(wrapper.className).toContain('fixed');

    fireEvent.pointerDown(wrapper, {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 300,
      clientY: 700,
    });
    fireEvent.pointerMove(wrapper, {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 220,
      clientY: 620,
    });
    fireEvent.pointerUp(wrapper, {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 220,
      clientY: 620,
    });
    fireEvent.click(
      screen.getByRole('button', { name: /sapa atau geser maskot finplannr/i }),
    );

    expect(wrapper.style.transform).not.toBe('translate3d(0px, 0px, 0)');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('cycles autonomously through walking, stretching, yawning, lounging, and sleeping when idle', () => {
    vi.useFakeTimers();
    const { container } = render(<CatMascot state="greeting" autonomous />);

    expect(
      container.querySelector('[data-mascot-state="greeting"]'),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(3600);
    });
    expect(
      container.querySelector('[data-mascot-state="walking"]'),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(5200);
    });
    expect(
      container.querySelector('[data-mascot-state="stretching"]'),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2200);
    });
    expect(
      container.querySelector('[data-mascot-state="yawning"]'),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2600);
    });
    expect(
      container.querySelector('[data-mascot-state="lounging"]'),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(3800);
    });
    expect(
      container.querySelector('[data-mascot-state="sleeping"]'),
    ).toBeTruthy();

    vi.useRealTimers();
  });
});
