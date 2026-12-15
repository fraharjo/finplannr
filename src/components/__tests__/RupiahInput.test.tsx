// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RupiahInput } from '../RupiahInput';

afterEach(() => {
  cleanup();
});

describe('RupiahInput', () => {
  it('formats numeric value with Indonesian dot thousand separators and tabular-nums', () => {
    render(
      <RupiahInput
        id="gaji"
        label="Gaji Suami"
        value={12000000}
        onChange={vi.fn()}
      />,
    );

    const input = screen.getByLabelText('Gaji Suami') as HTMLInputElement;
    expect(input.value).toBe('12.000.000');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.type).toBe('text');
    expect(input.className).toContain('tabular-nums');
    expect(screen.getByText('Rp')).toBeTruthy();
  });

  it('renders empty input with placeholder "0" when value is 0', () => {
    render(
      <RupiahInput
        id="nominal"
        label="Nominal"
        value={0}
        onChange={vi.fn()}
      />,
    );

    const input = screen.getByLabelText('Nominal') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('0');
  });

  it('parses formatted or raw digits and calls onChange with integer Rupiah amount', () => {
    const handleChange = vi.fn();
    render(
      <RupiahInput
        id="nominal"
        label="Nominal"
        value={0}
        onChange={handleChange}
      />,
    );

    const input = screen.getByLabelText('Nominal') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '12000000' } });
    expect(handleChange).toHaveBeenLastCalledWith(12000000);

    fireEvent.change(input, { target: { value: 'Rp 3.500.000' } });
    expect(handleChange).toHaveBeenLastCalledWith(3500000);

    fireEvent.change(input, { target: { value: 'abc' } });
    expect(handleChange).toHaveBeenLastCalledWith(0);
  });

  it('displays validation error and links aria-describedby when error prop is provided', () => {
    render(
      <RupiahInput
        id="jumlah"
        label="Jumlah"
        value={0}
        onChange={vi.fn()}
        error="Nominal harus lebih dari 0"
      />,
    );

    const input = screen.getByLabelText('Jumlah') as HTMLInputElement;
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Nominal harus lebih dari 0');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(alert.id);
  });

  it('blocks minus and alphabet keys and clamps excessive digits', () => {
    const handleChange = vi.fn();
    render(
      <RupiahInput
        id="nominal-guard"
        label="Nominal Guard"
        value={0}
        onChange={handleChange}
      />,
    );

    const input = screen.getByLabelText('Nominal Guard') as HTMLInputElement;
    const minusBlocked = !fireEvent.keyDown(input, { key: '-' });
    const letterBlocked = !fireEvent.keyDown(input, { key: 'a' });
    const digitAllowed = fireEvent.keyDown(input, { key: '5' });

    expect(minusBlocked).toBe(true);
    expect(letterBlocked).toBe(true);
    expect(digitAllowed).toBe(true);

    fireEvent.change(input, { target: { value: '-5000abc' } });
    expect(handleChange).toHaveBeenLastCalledWith(5000);

    fireEvent.change(input, { target: { value: '99999999999999999999' } });
    expect(handleChange).toHaveBeenLastCalledWith(999_999_999_999_999);
  });
});
