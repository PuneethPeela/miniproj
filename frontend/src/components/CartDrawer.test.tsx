import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { CartItem } from '../types';
import { CartDrawer } from './CartDrawer';

function makeItem(id: string, name: string, price: number, quantity: number): CartItem {
  return {
    quantity,
    menuItem: {
      id,
      name,
      price,
      category: 'Snacks',
      available: true,
      quantityAvailable: 50,
      avgPrepSeconds: 300,
    },
  };
}

function renderDrawer(
  items: CartItem[],
  overrides: Partial<{
    open: boolean;
    onClose: () => void;
    onUpdateQuantity: (id: string, quantity: number) => void;
    onRemoveItem: (id: string) => void;
  }> = {}
) {
  const props = {
    open: true,
    onClose: vi.fn(),
    onUpdateQuantity: vi.fn(),
    onRemoveItem: vi.fn(),
    ...overrides,
  };

  render(
    <MemoryRouter initialEntries={['/menu']}>
      <Routes>
        <Route path="/menu" element={<CartDrawer items={items} {...props} />} />
        <Route path="/checkout" element={<div>checkout-page</div>} />
      </Routes>
    </MemoryRouter>
  );

  return props;
}

describe('CartDrawer', () => {
  it('displays the cart total and item count', () => {
    renderDrawer([makeItem('m1', 'Samosa', 50, 2), makeItem('m2', 'Chai', 30, 1)]);

    expect(screen.getByText('₹130')).toBeInTheDocument();
    expect(screen.getByText('3 items')).toBeInTheDocument();
    expect(screen.getByText('Proceed to Checkout')).toBeInTheDocument();
  });

  it('shows the empty state with no checkout button', () => {
    renderDrawer([]);

    expect(screen.getByText('Your cart is empty')).toBeInTheDocument();
    expect(screen.queryByText('Proceed to Checkout')).not.toBeInTheDocument();
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument();
  });

  it('navigates to /checkout with the cart state when proceeding', () => {
    const props = renderDrawer([makeItem('m1', 'Samosa', 50, 2)]);

    fireEvent.click(screen.getByText('Proceed to Checkout'));

    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByText('checkout-page')).toBeInTheDocument();
  });

  it('increments quantity through the plus button', () => {
    const props = renderDrawer([makeItem('m1', 'Samosa', 50, 2)]);

    const itemRow = screen.getByText('Samosa').parentElement!.parentElement!;
    const buttons = within(itemRow).getAllByRole('button');
    fireEvent.click(buttons[1]);

    expect(props.onUpdateQuantity).toHaveBeenCalledWith('m1', 3);
    expect(props.onRemoveItem).not.toHaveBeenCalled();
  });

  it('removes the item when decrementing at quantity 1', () => {
    const props = renderDrawer([makeItem('m1', 'Samosa', 50, 1)]);

    const itemRow = screen.getByText('Samosa').parentElement!.parentElement!;
    const [decrement] = within(itemRow).getAllByRole('button');
    fireEvent.click(decrement);

    expect(props.onRemoveItem).toHaveBeenCalledWith('m1');
    expect(props.onUpdateQuantity).not.toHaveBeenCalled();
  });
});
