import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppShell } from '@/components/layout/AppShell';
import { modeFromHash } from '@/components/layout/modes';
import { useAppStore } from '@/store/appStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { focusStore } from '@/features/focus/focusInstance';
import { createIdle } from '@/features/focus/timerMachine';
import { DEFAULT_PREFERENCES } from '@/types';
import { freshDb } from '../helpers';

beforeEach(async () => {
  await freshDb();
  window.history.replaceState(null, '', '/');
  useAppStore.setState({ mode: 'home', settingsOpen: false, toasts: [], galaxyFocusId: null });
  usePreferencesStore.setState({ prefs: { ...DEFAULT_PREFERENCES }, loaded: false, generation: 0 });
  focusStore.setState({ timer: createIdle(1500), row: null, hydrated: false });
});

const homeHeading = () => screen.findByRole('heading', { level: 1, name: 'Clear your mind.' });

describe('Application shell', () => {
  it('opens on Home with the headline, thought input, both primary actions and the persistent navigation', async () => {
    render(<AppShell />);
    expect(await homeHeading()).toBeInTheDocument();
    expect(screen.getByLabelText("What's on your mind?")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save thought' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start focus' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    for (const name of ['Home', 'Galaxy', 'Focus', 'Insights']) expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'VOIDSPACE home' })).toBeInTheDocument();
    expect(screen.getByTestId('core-anchor')).toBeInTheDocument();
  });

  it('navigates on a single route, updating the hash, aria-current and focusing the new heading', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(screen.getByTestId('nav-focus'));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Focus' })).toHaveFocus());
    expect(window.location.hash).toBe('#focus');
    expect(window.location.pathname).toBe('/');
    expect(screen.getByTestId('nav-focus')).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByTestId('nav-galaxy'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Galaxy' })).toBeInTheDocument();
    await user.click(screen.getByTestId('nav-insights'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Insights' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'VOIDSPACE home' }));
    expect(await homeHeading()).toHaveFocus();
    expect(window.location.hash).toBe('');
  });

  it('does not pull focus to the new heading once the user has moved on', async () => {
    render(<AppShell />);
    await homeHeading();
    fireEvent.click(screen.getByTestId('nav-focus'));
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    act(() => skip.focus());
    expect(await screen.findByRole('heading', { level: 1, name: 'Focus' })).toBeInTheDocument();
    // The heading is focused on an animation frame; let that frame run.
    for (let i = 0; i < 3; i++) await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(skip).toHaveFocus();
  });

  it('returns focus to Settings when the browser does not focus clicked buttons (Safari)', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await homeHeading();
    const settings = screen.getByRole('button', { name: 'Settings' });
    fireEvent.click(settings); // a bare click event moves no focus, as in Safari
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    expect(settings).toHaveFocus();
  });

  it('keeps Explore one click away from Home', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(await screen.findByRole('link', { name: 'Explore playgrounds' }));
    expect(await screen.findByRole('tablist')).toBeInTheDocument();
    expect(window.location.hash).toBe('#explore');
  });

  it('supports keyboard shortcuts outside text fields', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await homeHeading();
    await user.keyboard('3');
    expect(useAppStore.getState().mode).toBe('focus');
    await user.keyboard('2');
    expect(await screen.findByRole('heading', { level: 1, name: 'Galaxy' })).toBeInTheDocument();
    await user.keyboard('1');
    const field = await screen.findByLabelText("What's on your mind?");
    // Typing digits inside the text field must not switch modes.
    await user.type(field, '4');
    expect(field).toHaveValue('4');
    expect(useAppStore.getState().mode).toBe('home');
    await user.click(document.body);
    await user.keyboard('4');
    expect(await screen.findByRole('heading', { level: 1, name: 'Insights' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(await homeHeading()).toBeInTheDocument();
  });

  it('lets users disable single-character shortcuts without disabling Escape', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const toggle = await screen.findByRole('checkbox', { name: 'Enable single-key navigation shortcuts (1–5)' });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.keyboard('2345');
    expect(useAppStore.getState().mode).toBe('home');
    await user.click(screen.getByTestId('nav-focus'));
    await user.keyboard('1');
    expect(useAppStore.getState().mode).toBe('focus');
    await user.keyboard('{Escape}');
    expect(useAppStore.getState().mode).toBe('home');
  });

  it('restores the mode from the URL hash, including V2 links', async () => {
    render(<AppShell />);
    act(() => {
      window.history.pushState(null, '', '#archive');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Galaxy' })).toBeInTheDocument();
    expect(modeFromHash('#clear')).toBe('home');
    expect(modeFromHash('#insights')).toBe('insights');
    expect(modeFromHash('#unknown')).toBe('home');
  });

  it('shows the lightweight sculpture when WebGL is unavailable, without blocking input', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await waitFor(() => expect(usePreferencesStore.getState().loaded).toBe(true));
    expect(screen.getByTestId('core-anchor')).toHaveAttribute('data-render-mode', 'fallback');
    expect(screen.getByTestId('core-fallback')).toBeInTheDocument();
    expect(document.querySelector('[data-testid="core-canvas"]')).toBeNull();
    const field = screen.getByLabelText("What's on your mind?");
    await user.type(field, 'typing works');
    expect(field).toHaveValue('typing works');
  });

  it('honours the reduced-motion setting', async () => {
    render(<AppShell />);
    await waitFor(() => expect(usePreferencesStore.getState().loaded).toBe(true));
    act(() => {
      usePreferencesStore.setState((s) => ({ prefs: { ...s.prefs, motionPreference: 'reduce' } }));
    });
    expect(document.querySelector('[data-reduced-motion]')).toHaveAttribute('data-reduced-motion', 'true');
    expect(screen.getByTestId('core-fallback')).toHaveAttribute('data-animate', 'false');
  });

  it('opens settings as a labelled modal dialog with the V3 graphics tiers', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    expect(within(dialog).getByText(/stored only in this browser on this device/)).toBeInTheDocument();
    for (const name of ['Auto', 'Lite', 'Standard', 'Cinematic', 'Reduced Motion']) {
      expect(within(dialog).getByRole('radio', { name })).toBeInTheDocument();
    }
    await user.click(within(dialog).getByRole('radio', { name: 'Cinematic' }));
    await waitFor(() => expect(usePreferencesStore.getState().prefs.graphicsQuality).toBe('cinematic'));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(useAppStore.getState().settingsOpen).toBe(false));
  });

  it('associates an invalid default duration with its settings field and clears the error', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const field = await screen.findByLabelText(/Default session length/);
    await user.type(field, '181');
    await user.click(screen.getByRole('button', { name: 'Set default' }));
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(/Maximum is 180/);
    await user.clear(field);
    await user.type(field, '30');
    await user.click(screen.getByRole('button', { name: 'Set default' }));
    expect(field).toHaveAttribute('aria-invalid', 'false');
    expect(field).not.toHaveAttribute('aria-describedby');
  });

  it('validates and saves the daily goal', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const field = await screen.findByLabelText(/Daily focus goal/);
    await user.type(field, '2');
    await user.click(screen.getByRole('button', { name: 'Set goal' }));
    expect(field).toHaveAccessibleDescription(/between 5 and 720/);
    await user.clear(field);
    await user.type(field, '90');
    await user.click(screen.getByRole('button', { name: 'Set goal' }));
    await waitFor(() => expect(usePreferencesStore.getState().prefs.dailyGoalMinutes).toBe(90));
  });
});
