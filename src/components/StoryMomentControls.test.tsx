// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import StoryMomentControls from './StoryMomentControls';

afterEach(cleanup);

describe('authored story moment controls', () => {
  it('moves explicitly from the Sun to Barnard without automatic playback', () => {
    const onStep = vi.fn();
    render(<StoryMomentControls story="end-of-constellations" step={1} onStep={onStep} onShare={vi.fn()} onHome={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /play/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Shift to Barnard’s Star' }));
    expect(onStep).toHaveBeenCalledWith(2);
  });

  it('supports direct moment selection, previous, and the return home', () => {
    const onStep = vi.fn();
    const onHome = vi.fn();
    const { rerender } = render(<StoryMomentControls story="end-of-constellations" step={2} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Moment 3: Home again' }));
    expect(onStep).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole('button', { name: 'Previous moment' }));
    expect(onStep).toHaveBeenCalledWith(1);
    rerender(<StoryMomentControls story="end-of-constellations" step={3} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Return to Earth' }));
    expect(onHome).toHaveBeenCalledOnce();
  });

  it('opens sharing for the current moment', () => {
    const onShare = vi.fn();
    render(<StoryMomentControls story="end-of-constellations" step={2} onStep={vi.fn()} onShare={onShare} onHome={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Share this moment' }));
    expect(onShare).toHaveBeenCalledOnce();
  });

  it('moves from the archive system into the imagined portrait before looking home', () => {
    const onStep = vi.fn();
    const onHome = vi.fn();
    const { rerender } = render(<StoryMomentControls story="a-world-around-another-star" step={1} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    expect(screen.getByRole('navigation', { name: 'A World Around Another Star moments' }).querySelectorAll('button')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Approach TRAPPIST-1 e' }));
    expect(onStep).toHaveBeenCalledWith(2);
    rerender(<StoryMomentControls story="a-world-around-another-star" step={2} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn toward home' }));
    expect(onStep).toHaveBeenCalledWith(3);
    rerender(<StoryMomentControls story="a-world-around-another-star" step={3} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Return to Earth' }));
    expect(onHome).toHaveBeenCalledOnce();
    expect(onStep).toHaveBeenCalledTimes(2);
  });

  it('moves explicitly through deep past, reference epoch, and future without playback', () => {
    const onStep = vi.fn();
    const onHome = vi.fn();
    const { rerender } = render(<StoryMomentControls story="the-moving-sky" step={1} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    expect(screen.getByRole('navigation', { name: 'The Moving Sky moments' }).querySelectorAll('button')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /play/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Return to the reference epoch' }));
    expect(onStep).toHaveBeenCalledWith(2);
    rerender(<StoryMomentControls story="the-moving-sky" step={2} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Travel 10,000 years forward' }));
    expect(onStep).toHaveBeenCalledWith(3);
    rerender(<StoryMomentControls story="the-moving-sky" step={3} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Return to Earth' }));
    expect(onHome).toHaveBeenCalledOnce();
    expect(onStep).toHaveBeenCalledTimes(2);
  });

  it('moves Looking Back explicitly from Earth through two derived home perspectives', () => {
    const onStep = vi.fn();
    const onHome = vi.fn();
    const { rerender } = render(<StoryMomentControls story="looking-back" step={1} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    expect(screen.getByRole('navigation', { name: 'Looking Back moments' }).querySelectorAll('button')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Look back from Barnard’s Star' }));
    expect(onStep).toHaveBeenCalledWith(2);
    rerender(<StoryMomentControls story="looking-back" step={2} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Previous moment' }));
    expect(onStep).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Look back from TRAPPIST-1' }));
    expect(onStep).toHaveBeenCalledWith(3);
    rerender(<StoryMomentControls story="looking-back" step={3} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Return to Earth' }));
    expect(onHome).toHaveBeenCalledOnce();
    expect(onStep).toHaveBeenCalledTimes(3);
  });

  it('navigates all five You Are Here moments and returns home only at look-back', () => {
    const onStep = vi.fn();
    const onHome = vi.fn();
    const { rerender } = render(<StoryMomentControls story="you-are-here" step={1} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    expect(screen.getByRole('navigation', { name: 'You Are Here moments' }).querySelectorAll('button')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'See our Solar System' }));
    expect(onStep).toHaveBeenCalledWith(2);
    rerender(<StoryMomentControls story="you-are-here" step={4} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Moment 5: Looking home' }));
    expect(onStep).toHaveBeenCalledWith(5);
    rerender(<StoryMomentControls story="you-are-here" step={5} onStep={onStep} onShare={vi.fn()} onHome={onHome} />);
    fireEvent.click(screen.getByRole('button', { name: 'Return to Earth' }));
    expect(onHome).toHaveBeenCalledOnce();
    expect(onStep).toHaveBeenCalledTimes(2);
  });
});
