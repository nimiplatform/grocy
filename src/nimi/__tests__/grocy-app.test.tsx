import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../App';
import { GROCY_STORAGE_KEY } from '../../grocy/storage';

describe('Grocy Nimi App UI & non-intrusive shell contract', () => {
  beforeEach(() => {
    window.localStorage.removeItem(GROCY_STORAGE_KEY);
    document.body.querySelectorAll('nimi-shell').forEach((el) => el.remove());
  });

  it('opens immediately in guest preview with starter expiring stock and zero permanent Nimi model pills', () => {
    const { container } = render(<App />);

    expect(screen.getByTestId('grocy-stock-overview')).toBeInTheDocument();
    expect(screen.getByText('Organic Baby Spinach')).toBeInTheDocument();
    expect(screen.getByText('Fresh Salmon Fillets')).toBeInTheDocument();

    // Zero <nimi-model-pill> outside the on-demand AI Kitchen drawer
    expect(container.querySelector('nimi-model-pill')).toBeNull();

    // Opening AI Kitchen drawer mounts <nimi-model-pill slot-id="chef">
    fireEvent.click(screen.getByTestId('grocy-open-ai-kitchen'));
    expect(screen.getByTestId('grocy-ai-drawer')).toBeInTheDocument();
    expect(container.querySelector('nimi-model-pill[slot-id="chef"]')).not.toBeNull();
  });

  it('preserves local pantry stock intact on transient nimi:scope-change({ scope: null, retained: true })', () => {
    const shell = document.createElement('nimi-shell');
    document.body.prepend(shell);

    render(<App />);
    expect(screen.getByTestId('grocy-stock-row-prod-spinach')).toBeInTheDocument();

    // Dispatch transient disconnect event
    shell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'transient-disconnect' },
      }),
    );

    // Local pantry stock must remain completely intact
    expect(screen.getByTestId('grocy-stock-row-prod-spinach')).toBeInTheDocument();
    expect(screen.getByTestId('grocy-stock-row-prod-salmon')).toBeInTheDocument();
  });

  it('supports interactive quick consume, shopping list switching, and chore tracking', () => {
    render(<App />);

    // Quick consume 1 salmon fillet (starts at 2 Pieces)
    const salmonRow = screen.getByTestId('grocy-stock-row-prod-salmon');
    expect(salmonRow).toHaveTextContent('2 Pieces');
    fireEvent.click(screen.getByTestId('grocy-consume-btn-prod-salmon'));
    expect(screen.getByTestId('grocy-stock-row-prod-salmon')).toHaveTextContent('1 Piece');

    // Navigate to Shopping List and add an item
    fireEvent.click(screen.getByTestId('grocy-nav-shopping'));
    expect(screen.getByTestId('grocy-shopping-view')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('grocy-shopping-add-name'), {
      target: { value: 'Avocados' },
    });
    fireEvent.click(screen.getByTestId('grocy-shopping-add-submit'));
    expect(screen.getByText('Avocados')).toBeInTheDocument();

    // Navigate to Chores & Batteries and track overdue espresso descaling
    fireEvent.click(screen.getByTestId('grocy-nav-chores'));
    expect(screen.getByTestId('grocy-chores-view')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('grocy-chore-track-chore-espresso'));
    expect(screen.getByText('Descale Espresso Machine')).toBeInTheDocument();
  });
});
