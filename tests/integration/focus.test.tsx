import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { VoidspaceDB } from '@/lib/storage/db';
import { FocusPanel } from '@/features/focus/FocusPanel';
import { focusStore } from '@/features/focus/focusInstance';
import { createIdle } from '@/features/focus/timerMachine';
import { usePreferencesStore } from '@/store/preferencesStore';
import { DEFAULT_PREFERENCES } from '@/types';
import { freshDb } from '../helpers';

let db: VoidspaceDB;
let now = Date.UTC(2026, 9, 15, 9, 0, 0);

beforeEach(async () => {
  db = await freshDb();
  now = Date.UTC(2026, 9, 15, 9, 0, 0);
  // Mock only the clock; timers and IndexedDB keep working normally.
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  usePreferencesStore.setState({ prefs: { ...DEFAULT_PREFERENCES }, loaded: true });
  focusStore.setState({ timer: createIdle(25 * 60), row: null, hydrated: false });
  await focusStore.getState().hydrate(25);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Focus panel', () => {
  it('offers 15/25/50/90 presets and a validated custom length', async () => {
    const user = userEvent.setup();
    render(<FocusPanel onNavigate={() => {}} />);
    await user.click(screen.getByRole('button', { name: '50 min' }));
    await waitFor(() => expect(screen.getByTestId('focus-remaining')).toHaveTextContent('50:00'));
    await user.click(screen.getByRole('button', { name: 'Custom' }));
    const input = screen.getByLabelText('Custom length in minutes');
    await user.clear(input);
    await user.type(input, '500');
    await user.click(screen.getByRole('button', { name: 'Set' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Maximum is 180/);
    await user.clear(input);
    await user.type(input, '40');
    await user.click(screen.getByRole('button', { name: 'Set' }));
    await waitFor(() => expect(screen.getByTestId('focus-remaining')).toHaveTextContent('40:00'));
  });

  it('start, pause, resume and reset drive the timer and record a canceled session', async () => {
    const user = userEvent.setup();
    render(<FocusPanel onNavigate={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('In progress'));

    now += 30_000;
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('Paused'));
    await waitFor(() => expect(screen.getByTestId('focus-remaining')).toHaveTextContent('24:30'));

    now += 10 * 60_000; // paused: no change
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(screen.getByTestId('focus-remaining')).toHaveTextContent('24:30'));

    now += 20_000;
    // Under a minute focused: reset needs no confirmation.
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('Ready'));
    await waitFor(async () => {
      const sessions = await db.focusSessions.toArray();
      expect(sessions).toEqual([expect.objectContaining({ status: 'canceled', actualFocusedSeconds: 50 })]);
    });
  });

  it('returns focus to Reset when the browser does not focus clicked buttons (Safari)', async () => {
    const user = userEvent.setup();
    render(<FocusPanel onNavigate={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('In progress'));
    now += 5 * 60_000;
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Reset' })).toHaveFocus();
  });

  it('asks before resetting a session with more than a minute of focus', async () => {
    const user = userEvent.setup();
    render(<FocusPanel onNavigate={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('In progress'));
    now += 5 * 60_000;
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('dialog', { name: 'Reset this session?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('In progress'));
  });

  it('shows a clear completion state and derives totals from the stored record', async () => {
    const user = userEvent.setup();
    render(<FocusPanel onNavigate={() => {}} />);
    await user.click(screen.getByRole('button', { name: '15 min' }));
    await waitFor(() => expect(screen.getByTestId('focus-remaining')).toHaveTextContent('15:00'));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('In progress'));
    now += 15 * 60_000;
    await act(async () => { await focusStore.getState().tick(); });
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('Complete'));
    expect(screen.getByText(/You focused for 15 min/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('daily-goal')).toHaveTextContent('Today 15 / 120 min'));
    expect(screen.getByRole('button', { name: 'Start short break' })).toBeInTheDocument();
    expect((await db.focusState.get('focus'))?.timer.status).toBe('completed');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('Ready'));
  });

  it('runs breaks through the same timer, records them as breaks and never counts them as focus', async () => {
    const user = userEvent.setup();
    render(<FocusPanel onNavigate={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Short break' }));
    await waitFor(() => expect(screen.getByTestId('focus-remaining')).toHaveTextContent('05:00'));
    expect(screen.getByTestId('focus-kind')).toHaveTextContent('Short break');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('In progress'));
    // The session type cannot change mid-session.
    expect(screen.getByRole('button', { name: 'Focus' })).toBeDisabled();
    now += 5 * 60_000;
    await act(async () => {
      await focusStore.getState().tick();
    });
    await waitFor(() => expect(screen.getByTestId('focus-complete')).toHaveTextContent('Break complete'));
    const [record] = await db.focusSessions.toArray();
    expect(record).toMatchObject({ kind: 'short-break', status: 'completed', plannedDurationSeconds: 300 });
    expect(screen.getByTestId('daily-goal')).toHaveTextContent('Today 0 / 120 min');
    await user.click(screen.getByRole('button', { name: 'Start focus' }));
    await waitFor(() => expect(screen.getByTestId('focus-kind')).toHaveTextContent('Focus'));
    await waitFor(() => expect(screen.getByTestId('focus-status')).toHaveTextContent('In progress'));
    expect(focusStore.getState().timer.plannedSeconds).toBe(25 * 60);
  });

  it('applies a Pomodoro rhythm to focus and break lengths', async () => {
    const user = userEvent.setup();
    render(<FocusPanel onNavigate={() => {}} />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rhythm' }), 'Deep 50 · 10 · 20');
    await waitFor(() => expect(screen.getByTestId('focus-remaining')).toHaveTextContent('50:00'));
    await waitFor(() =>
      expect(usePreferencesStore.getState().prefs).toMatchObject({ defaultFocusDuration: 50, shortBreakMinutes: 10, longBreakMinutes: 20 }),
    );
    await user.click(screen.getByRole('button', { name: 'Long break' }));
    await waitFor(() => expect(screen.getByTestId('focus-remaining')).toHaveTextContent('20:00'));
  });

  it('shows the daily goal from stored focus, including partial sessions', async () => {
    await db.focusSessions.bulkAdd([
      { id: 'c1', plannedDurationSeconds: 1500, actualFocusedSeconds: 1500, startedAt: now - 3_000_000, endedAt: now - 1_500_000, status: 'completed' },
      { id: 'p1', plannedDurationSeconds: 1500, actualFocusedSeconds: 600, startedAt: now - 1_400_000, endedAt: now - 800_000, status: 'canceled' },
      { id: 'b1', plannedDurationSeconds: 300, actualFocusedSeconds: 300, startedAt: now - 700_000, endedAt: now - 400_000, status: 'completed', kind: 'short-break' },
    ]);
    render(<FocusPanel onNavigate={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('daily-goal')).toHaveTextContent('Today 35 / 120 min'));
    expect(screen.getByRole('progressbar', { name: 'Daily focus goal' })).toHaveAttribute('aria-valuenow', '35');
  });
});
