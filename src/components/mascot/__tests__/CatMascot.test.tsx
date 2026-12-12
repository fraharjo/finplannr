// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
});
