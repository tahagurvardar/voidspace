import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import userEvent from '@testing-library/user-event';
import type { VoidspaceDB } from '@/lib/storage/db';
import { HomePanel } from '@/features/home/HomePanel';
import { coreStore } from '@/store/coreStore';
import { useAppStore } from '@/store/appStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { focusStore } from '@/features/focus/focusInstance';
import { createIdle } from '@/features/focus/timerMachine';
import { DEFAULT_PREFERENCES } from '@/types';
import { freshDb } from '../helpers';

let db: VoidspaceDB;
beforeEach(async () => {
  db = await freshDb();
  coreStore.setState({ signal: null });
  useAppStore.setState({ galaxyFocusId: null });
  usePreferencesStore.setState({ prefs: { ...DEFAULT_PREFERENCES }, loaded: true });
  focusStore.setState({ timer: createIdle(25 * 60), row: null, hydrated: false });
});

const field = () => screen.getByLabelText("What's on your mind?");

describe('Home', () => {
  it('saves a thought: it persists with its category, the sculpture responds and Galaxy can reveal it', async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    render(<HomePanel onNavigate={onNavigate} />);
    await user.type(field(), 'Book the train tickets');
    await user.click(screen.getByRole('radio', { name: 'Task' }));
    await user.click(screen.getByRole('button', { name: 'Save thought' }));

    await waitFor(async () => expect(await db.thoughts.count()).toBe(1));
    const [stored] = await db.thoughts.toArray();
    expect(stored).toMatchObject({ content: 'Book the train tickets', category: 'task' });
    expect(coreStore.getState().signal?.kind).toBe('save');
    expect(field()).toHaveValue('');
    expect(await screen.findByText('Thought saved to your galaxy.')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'View in galaxy' }));
    expect(useAppStore.getState().galaxyFocusId).toBe(stored!.id);
    expect(onNavigate).toHaveBeenCalledWith('galaxy');
  });

  it('keeps and saves text typed into the server-rendered field before hydration', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = renderToString(<HomePanel onNavigate={() => {}} />);
    container.querySelector('textarea')!.value = 'typed before the scripts loaded';

    const user = userEvent.setup();
    render(<HomePanel onNavigate={() => {}} />, { container, hydrate: true });
    expect(field()).toHaveValue('typed before the scripts loaded');
    await user.click(screen.getByRole('radio', { name: 'Idea' }));
    expect(field()).toHaveValue('typed before the scripts loaded');
    await user.click(screen.getByRole('button', { name: 'Save thought' }));
    await waitFor(async () => expect(await db.thoughts.count()).toBe(1));
    expect((await db.thoughts.toArray())[0]).toMatchObject({ content: 'typed before the scripts loaded', category: 'idea' });
    expect(field()).toHaveValue('');
  });

  it('saves with Enter and keeps Shift+Enter for new lines', async () => {
    const user = userEvent.setup();
    render(<HomePanel onNavigate={() => {}} />);
    await user.type(field(), 'line one{Shift>}{Enter}{/Shift}line two');
    expect(field()).toHaveValue('line one\nline two');
    expect(await db.thoughts.count()).toBe(0);
    await user.type(field(), '{Enter}');
    await waitFor(async () => expect(await db.thoughts.count()).toBe(1));
    expect((await db.thoughts.toArray())[0]?.content).toBe('line one\nline two');
  });

  it('letting a thought go never stores it', async () => {
    const user = userEvent.setup();
    render(<HomePanel onNavigate={() => {}} />);
    await user.type(field(), 'let this go');
    await user.click(screen.getByRole('button', { name: 'Let it go' }));
    expect(field()).toHaveValue('');
    expect(screen.getByText('Let go. Nothing was saved.')).toBeInTheDocument();
    expect(coreStore.getState().signal?.kind).toBe('release');
    await new Promise((r) => setTimeout(r, 50));
    expect(await db.thoughts.count()).toBe(0);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain('let this go');
  });

  it('Save is disabled for blank input and the category row appears only while writing', async () => {
    const user = userEvent.setup();
    render(<HomePanel onNavigate={() => {}} />);
    expect(screen.queryByRole('radio', { name: 'Idea' })).not.toBeInTheDocument();
    await user.type(field(), '    ');
    expect(screen.getByRole('button', { name: 'Save thought' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Let it go' })).not.toBeInTheDocument();
  });

  it('keeps the text when saving fails', async () => {
    const user = userEvent.setup();
    render(<HomePanel onNavigate={() => {}} />);
    await user.type(field(), 'x'.repeat(10));
    db.close();
    await user.click(screen.getByRole('button', { name: 'Save thought' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(field()).toHaveValue('x'.repeat(10));
  });

  it('Start focus starts a focus session at the default length and opens Focus', async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    usePreferencesStore.setState({ prefs: { ...DEFAULT_PREFERENCES, defaultFocusDuration: 30 }, loaded: true });
    await focusStore.getState().hydrate(30);
    render(<HomePanel onNavigate={onNavigate} />);
    await user.click(screen.getByRole('button', { name: 'Start focus' }));
    await waitFor(() => expect(focusStore.getState().timer.status).toBe('running'));
    expect(focusStore.getState().timer.plannedSeconds).toBe(30 * 60);
    expect(onNavigate).toHaveBeenCalledWith('focus');
  });

  it('summarises today from stored data only', async () => {
    const now = Date.now();
    await db.thoughts.add({ id: 'a', content: 'today', category: null, createdAt: now - 1000, updatedAt: now - 1000 });
    await db.focusSessions.add({ id: 's', plannedDurationSeconds: 1500, actualFocusedSeconds: 1500, startedAt: now - 1_600_000, endedAt: now - 100_000, status: 'completed' });
    render(<HomePanel onNavigate={() => {}} />);
    expect(await screen.findByTestId('today-summary')).toHaveTextContent(/1 thought.*25 of 120 min focus/);
  });
});
