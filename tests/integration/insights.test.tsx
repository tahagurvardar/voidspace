import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { VoidspaceDB } from '@/lib/storage/db';
import { InsightsPanel } from '@/features/insights/InsightsPanel';
import { usePreferencesStore } from '@/store/preferencesStore';
import { DEFAULT_PREFERENCES } from '@/types';
import { freshDb } from '../helpers';

let db: VoidspaceDB;
beforeEach(async () => {
  db = await freshDb();
  usePreferencesStore.setState({ prefs: { ...DEFAULT_PREFERENCES }, loaded: true });
});

describe('Insights', () => {
  it('shows a meaningful empty state instead of placeholder numbers', async () => {
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    render(<InsightsPanel onNavigate={onNavigate} />);
    expect(await screen.findByText('Nothing to measure yet.')).toBeInTheDocument();
    expect(screen.queryByTestId('insights-total')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start a focus session' }));
    expect(onNavigate).toHaveBeenCalledWith('focus');
  });

  it('derives totals, history, categories and accessible tables from stored records', async () => {
    const now = Date.now();
    await db.focusSessions.bulkAdd([
      { id: 'a', plannedDurationSeconds: 1500, actualFocusedSeconds: 1500, startedAt: now - 1_600_000, endedAt: now - 60_000, status: 'completed' },
      { id: 'b', plannedDurationSeconds: 1500, actualFocusedSeconds: 900, startedAt: now - 3_000_000, endedAt: now - 2_000_000, status: 'canceled' },
      { id: 'c', plannedDurationSeconds: 300, actualFocusedSeconds: 300, startedAt: now - 400_000, endedAt: now - 70_000, status: 'completed', kind: 'short-break' },
    ]);
    await db.thoughts.bulkAdd([
      { id: 't1', content: 'one', category: 'idea', createdAt: now - 5000, updatedAt: now - 5000 },
      { id: 't2', content: 'two', category: 'idea', createdAt: now - 4000, updatedAt: now - 4000 },
      { id: 't3', content: 'three', category: 'task', createdAt: now - 3000, updatedAt: now - 3000 },
    ]);
    render(<InsightsPanel onNavigate={() => {}} />);
    expect(await screen.findByTestId('insights-total')).toHaveTextContent('40m');
    expect(screen.getByText(/1 completed · 1 partial · 1 breaks/)).toBeInTheDocument();
    const table = screen.getByTestId('session-table');
    expect(within(table).getAllByRole('row')).toHaveLength(4); // header + 3
    expect(within(table).getByText('Short break')).toBeInTheDocument();
    expect(within(screen.getByTestId('category-distribution')).getByText('2 · 67%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Focus activity over the last 18 weeks: 1 active days/ })).toBeInTheDocument();
    // Screen-reader tables carry the chart data.
    expect(screen.getByRole('table', { name: /Focus time per day/ })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Focus time per month' })).toBeInTheDocument();
  });

  it('filters by date range, including a custom range', async () => {
    const now = Date.now();
    await db.focusSessions.add({ id: 'old', plannedDurationSeconds: 1800, actualFocusedSeconds: 1800, startedAt: now - 20 * 86_400_000, endedAt: now - 20 * 86_400_000 + 1_800_000, status: 'completed' });
    const user = userEvent.setup();
    render(<InsightsPanel onNavigate={() => {}} />);
    expect(await screen.findByTestId('insights-total')).toHaveTextContent('0m');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Period' }), 'Last 30 days');
    expect(screen.getByTestId('insights-total')).toHaveTextContent('30m');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Period' }), 'Custom range');
    expect(screen.getByLabelText('From')).toBeInTheDocument();
    expect(screen.getByLabelText('To')).toBeInTheDocument();
  });
});
