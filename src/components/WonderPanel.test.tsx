// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import WonderPanel from './WonderPanel';
import { makePlanet } from '../test/fixtures';

const trappist = () => makePlanet({
  pl_name: 'TRAPPIST-1 e', hostname: 'TRAPPIST-1',
  pl_rade: 0.92, pl_bmasse: 0.692, pl_orbper: 6.101013, pl_insol: 0.646,
});

afterEach(cleanup);

describe('TRAPPIST-1 e Earth comparison', () => {
  it('opens a source-bound comparison and restores the ordinary facts without remounting the trigger', () => {
    const onOpenEvidence = vi.fn();
    render(<WonderPanel planet={trappist()} onOpenEvidence={onOpenEvidence} />);
    const trigger = screen.getByRole('button', { name: 'Compare with Earth' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'TRAPPIST-1 e compared with Earth' })).toBeNull();
    expect(document.querySelector('.wonder-facts')).not.toBeNull();

    trigger.focus();
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('region', { name: 'TRAPPIST-1 e compared with Earth' })).not.toBeNull();
    expect(screen.getByRole('table', { name: 'TRAPPIST-1 e beside Earth' })).not.toBeNull();
    expect(screen.getByText('≈ 59.9 orbits in one Earth year')).not.toBeNull();
    expect(screen.getByText('0.92 R⊕')).not.toBeNull();
    expect(screen.getByText('0.82 g')).not.toBeNull();
    expect(screen.getByText('0.65 × Earth')).not.toBeNull();
    expect(document.querySelector('.earth-comparison-unknown')?.textContent).toContain('Unknown from these fields');
    expect(document.querySelector('.earth-comparison-unknown')?.textContent).toContain('Atmosphere, surface conditions, oceans, and life');
    expect(document.querySelector('.wonder-facts')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(onOpenEvidence).not.toHaveBeenCalled();

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'TRAPPIST-1 e compared with Earth' })).toBeNull();
    expect(document.querySelector('.wonder-facts')).not.toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('does not offer the bounded comparison at another world', () => {
    render(<WonderPanel planet={makePlanet({ pl_name: 'K2-18 b', hostname: 'K2-18' })} onOpenEvidence={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Compare with Earth' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to world evidence' })).toBeNull();
  });

  it('resets the transient lens when the selected world changes', () => {
    const { rerender } = render(<WonderPanel planet={trappist()} onOpenEvidence={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Compare with Earth' }));
    expect(screen.getByRole('region', { name: 'TRAPPIST-1 e compared with Earth' })).not.toBeNull();
    rerender(<WonderPanel planet={makePlanet({ pl_name: 'TRAPPIST-1 f', hostname: 'TRAPPIST-1' })} onOpenEvidence={vi.fn()} />);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Compare with Earth' })).toBeNull();
    rerender(<WonderPanel planet={trappist()} onOpenEvidence={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Compare with Earth' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'TRAPPIST-1 e compared with Earth' })).toBeNull();
  });
});
