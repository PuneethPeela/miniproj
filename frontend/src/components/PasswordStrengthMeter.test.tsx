import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PasswordStrengthMeter } from './PasswordStrengthMeter';

describe('PasswordStrengthMeter', () => {
  it('renders nothing while the password is empty', () => {
    const { container } = render(<PasswordStrengthMeter password="" />);
    expect(container.firstChild).toBeNull();
  });

  it('shows the Weak label with the red bar class for a weak password', () => {
    render(<PasswordStrengthMeter password="secret" />);

    const label = screen.getByText('Weak');
    expect(label).toBeInTheDocument();
    expect(label.className).toContain('text-red-600');
    expect(screen.getByText('2 more characters needed')).toBeInTheDocument();
  });

  it('uses singular wording when only one character is missing', () => {
    render(<PasswordStrengthMeter password="abcdefg" />);

    expect(screen.getByText('1 more character needed')).toBeInTheDocument();
  });

  it('hides the length hint once the password meets the minimum length', () => {
    render(<PasswordStrengthMeter password="password" />);
    // 8 characters meets the minimum, so no hint is shown even though it is Weak
    expect(screen.queryByText(/more character/)).not.toBeInTheDocument();
  });

  it('shows Very Strong for a long, varied password with no length hint', () => {
    render(<PasswordStrengthMeter password="Abcdefghijklmnop1!" />);

    expect(screen.getByText('Very Strong')).toBeInTheDocument();
    expect(screen.queryByText(/more character/)).not.toBeInTheDocument();
  });

  it('announces updates politely for screen readers', () => {
    render(<PasswordStrengthMeter password="abc" />);

    expect(screen.getByText('Weak').closest('[aria-live="polite"]')).not.toBeNull();
  });
});
