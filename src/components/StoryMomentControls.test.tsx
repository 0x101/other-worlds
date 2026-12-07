// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import StoryMomentControls from './StoryMomentControls';

afterEach(cleanup);

describe('authored story moment controls', () => {
  it('moves explicitly from the Sun to Barnard without automatic playback', () => {
    const onStep = vi.fn();
    render(<StoryMomentControls step={1} onStep={onStep} onShare={vi.fn()} onHome={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /play/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Shift to Barnard’s Star' }));
    expect(onStep).toHaveBeenCalledWith(2);
  });

  it('supports direct moment selection, previous, and the return home', () => {
    const onStep = vi.fn();
    const onHome = vi.fn();
    const { rerender } = render(<StoryMomentControls step={2} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Moment 3: Home again' }));
    expect(onStep).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole('button', { name: 'Previous moment' }));
    expect(onStep).toHaveBeenCalledWith(1);
    rerender(<StoryMomentControls step={3} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Return to Earth' }));
    expect(onHome).toHaveBeenCalledOnce();
  });

  it('opens sharing for the current moment', () => {
    const onShare = vi.fn();
    render(<StoryMomentControls step={2} onStep={vi.fn()} onShare={onShare} onHome={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Share this moment' }));
    expect(onShare).toHaveBeenCalledOnce();
  });
});
