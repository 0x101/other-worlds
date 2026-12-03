// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import GaiaTimeControls from './GaiaTimeControls';

afterEach(cleanup);

describe('Gaia observer controls', () => {
  it('offers an explicit reversible observer shift without automatic playback', () => {
    const onOffset = vi.fn();
    const onObserver = vi.fn();
    const { rerender } = render(<GaiaTimeControls offset={1000} observer="sun" galacticFrame={false} staticMode={false} onOffset={onOffset} onObserver={onObserver} onGalacticFrame={vi.fn()} />);
    const shift = screen.getByRole('button', { name: 'Observe from Barnard’s Star' });
    expect(shift).toHaveProperty('disabled', false);
    fireEvent.click(shift);
    expect(onObserver).toHaveBeenCalledWith('barnard');
    expect(onOffset).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /play/i })).toBeNull();

    rerender(<GaiaTimeControls offset={1000} observer="barnard" galacticFrame={false} staticMode={false} onOffset={onOffset} onObserver={onObserver} onGalacticFrame={vi.fn()} />);
    expect(screen.getByText('Barnard’s Star', { exact: true })).toBeTruthy();
    expect(screen.getByText(/Observer-relative geometry/).textContent).toContain('illustrative');
    fireEvent.click(screen.getByRole('button', { name: 'Return to the Sun observer' }));
    expect(onObserver).toHaveBeenLastCalledWith('sun');
  });

  it('keeps the same explicit time and still-mode observer semantics', () => {
    render(<GaiaTimeControls offset={-2500} observer="barnard" galacticFrame={false} staticMode onOffset={vi.fn()} onObserver={vi.fn()} onGalacticFrame={vi.fn()} />);
    expect(screen.getByText('J2016.0 − 2,500 Julian years · TCB')).toBeTruthy();
    expect(screen.getByText(/Still reconstruction · same observer-relative derivation/)).toBeTruthy();
  });
});
