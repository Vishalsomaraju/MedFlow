import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/app/App';

describe('App shell & accessibility baseline', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders MedFlow identity, simulated notice, 4 navigation destinations, and SVG screen-reader twins', () => {
    render(<App />);

    expect(screen.getByRole('heading', { level: 1, name: /MedFlow/i })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: /Simulation notice/i })).toHaveTextContent(
      /Simulated Supply-Chain Demo/i,
    );
    expect(screen.getByRole('contentinfo')).toHaveTextContent(/not a clinical system/i);

    const nav = screen.getByRole('navigation', { name: /Primary destinations/i });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Overview$/i })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: /^Facilities$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Medicines$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Decisions/i })).toBeInTheDocument();

    expect(
      screen.getByRole('table', { name: /Stock runway versus supplier lead time table/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('tabindex', '-1');
  });
});
