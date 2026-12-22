import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { VoidspaceDB } from '@/lib/storage/db';
import type { Thought } from '@/types';
import { GalaxyPanel } from '@/features/galaxy/GalaxyPanel';
import { GalaxyCanvas } from '@/features/galaxy/GalaxyCanvas';
import { layoutGalaxy } from '@/features/galaxy/galaxyLayout';
import { useAppStore } from '@/store/appStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { DEFAULT_PREFERENCES } from '@/types';
import { freshDb } from '../helpers';

let db: VoidspaceDB;
const T = 1_760_000_000_000;
const thought = (id: string, content: string, category: Thought['category'], i: number, extra: Partial<Thought> = {}): Thought => ({
  id,
  content,
  category,
  createdAt: T + i * 1000,
  updatedAt: T + i * 1000,
  ...extra,
});

beforeEach(async () => {
  db = await freshDb();
  window.localStorage.clear();
  useAppStore.setState({ galaxyFocusId: null, mode: 'galaxy' });
  usePreferencesStore.setState({ prefs: { ...DEFAULT_PREFERENCES }, loaded: true });
});

async function seed() {
  await db.thoughts.bulkAdd([
    thought('a', 'Explore softer light in the evening', 'idea', 1),
    thought('b', 'Book the library room', 'task', 2, { favorite: true }),
    thought('c', 'Calmer after the walk', 'feeling', 3),
  ]);
}

async function openList(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'List' }));
  return screen.findByTestId('galaxy-list');
}

describe('Galaxy', () => {
  it('reschedules a map frame when Strict Mode replays its effects', () => {
    const request = vi.spyOn(window, 'requestAnimationFrame').mockReturnValueOnce(1).mockReturnValueOnce(2);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const { unmount } = render(
      <StrictMode>
        <GalaxyCanvas
          layout={layoutGalaxy([])}
          edges={[]}
          thoughtsById={new Map()}
          matches={null}
          selectedId={null}
          onSelect={() => {}}
          reducedMotion
        />
      </StrictMode>,
    );

    expect(request).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledWith(1);
    unmount();
    expect(cancel).toHaveBeenCalledWith(2);
  });

  it('invites the first thought when empty', async () => {
    render(<GalaxyPanel onNavigate={() => {}} />);
    expect(await screen.findByText('Your galaxy is waiting for its first star.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Write a thought' })).toBeInTheDocument();
  });

  it('maps every stored thought to one star and offers the same thoughts as a list', async () => {
    await seed();
    const user = userEvent.setup();
    render(<GalaxyPanel onNavigate={() => {}} />);
    expect(await screen.findByTestId('galaxy-canvas')).toHaveAttribute('data-star-count', '3');
    const list = await openList(user);
    expect(within(list).getAllByTestId('thought-item')).toHaveLength(3);
    // Newest first.
    expect(within(list).getAllByRole('button')[0]).toHaveTextContent('Calmer after the walk');
  });

  it('selecting a thought opens its details; it can be edited and favourited', async () => {
    await seed();
    const user = userEvent.setup();
    render(<GalaxyPanel onNavigate={() => {}} />);
    const list = await openList(user);
    await user.click(within(list).getByRole('button', { name: /Explore softer light/ }));
    const details = await screen.findByTestId('selected-thought');
    expect(within(details).getByRole('heading', { name: 'Explore softer light in the evening' })).toBeInTheDocument();

    await user.click(within(details).getByRole('button', { name: 'Add to favorites' }));
    await waitFor(async () => expect((await db.thoughts.get('a'))?.favorite).toBe(true));
    expect(await within(details).findByRole('button', { name: 'Remove from favorites' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(details).getByRole('button', { name: 'Edit' }));
    const editor = within(details).getByLabelText('Edit thought');
    await user.clear(editor);
    await user.type(editor, 'Explore softer light, final');
    await user.click(within(details).getByRole('button', { name: 'Save changes' }));
    await waitFor(async () => expect((await db.thoughts.get('a'))?.content).toBe('Explore softer light, final'));
    expect((await db.thoughts.get('a'))?.favorite).toBe(true);
  });

  it('links and unlinks thoughts explicitly, on both sides', async () => {
    await seed();
    const user = userEvent.setup();
    render(<GalaxyPanel onNavigate={() => {}} />);
    const list = await openList(user);
    await user.click(within(list).getByRole('button', { name: /Explore softer light/ }));
    const details = await screen.findByTestId('selected-thought');
    expect(within(details).getByText(/No connections yet/)).toBeInTheDocument();
    await user.click(within(details).getByRole('button', { name: 'Link a thought' }));
    await user.type(within(details).getByLabelText('Find a thought to link'), 'library');
    await user.click(within(details).getByRole('button', { name: /Link: Book the library room/ }));
    await waitFor(async () => expect((await db.thoughts.get('a'))?.links).toEqual(['b']));
    expect((await db.thoughts.get('b'))?.links).toEqual(['a']);
    await user.click(await within(details).findByRole('button', { name: /Unlink: Book the library room/ }));
    await waitFor(async () => expect((await db.thoughts.get('a'))?.links).toBeUndefined());
    expect((await db.thoughts.get('b'))?.links).toBeUndefined();
  });

  it('returns focus to Delete when the browser does not focus clicked buttons (Safari)', async () => {
    await seed();
    const user = userEvent.setup();
    render(<GalaxyPanel onNavigate={() => {}} />);
    const list = await openList(user);
    await user.click(within(list).getByRole('button', { name: /Book the library room/ }));
    const remove = within(await screen.findByTestId('selected-thought')).getByRole('button', { name: 'Delete' });
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.click(remove);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(remove).toHaveFocus();
  });

  it('deletes only after confirmation, and removes the relationships too', async () => {
    await seed();
    await db.thoughts.update('a', { links: ['b'] });
    await db.thoughts.update('b', { links: ['a'] });
    const user = userEvent.setup();
    render(<GalaxyPanel onNavigate={() => {}} />);
    const list = await openList(user);
    await user.click(within(list).getByRole('button', { name: /Book the library room/ }));
    const details = await screen.findByTestId('selected-thought');
    await user.click(within(details).getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await db.thoughts.count()).toBe(3);
    await user.click(within(details).getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete thought' }));
    await waitFor(async () => expect(await db.thoughts.count()).toBe(2));
    expect((await db.thoughts.get('a'))?.links).toBeUndefined();
    await waitFor(() => expect(screen.queryByTestId('selected-thought')).not.toBeInTheDocument());
  });

  it('search, category filters and favourites narrow the list and dim the map', async () => {
    await seed();
    const user = userEvent.setup();
    render(<GalaxyPanel onNavigate={() => {}} />);
    const list = await openList(user);
    await user.type(screen.getByLabelText('Search thoughts'), 'walk');
    expect(within(list).getAllByTestId('thought-item')).toHaveLength(1);
    expect(screen.getByText(/1 of 3 thoughts match/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Search thoughts'));
    const filters = screen.getByRole('group', { name: 'Filter by category' });
    await user.click(within(filters).getByRole('button', { name: 'Idea' }));
    expect(within(screen.getByTestId('galaxy-list')).getAllByTestId('thought-item')).toHaveLength(1);
    await user.click(within(filters).getByRole('button', { name: 'Task' }));
    expect(within(screen.getByTestId('galaxy-list')).getAllByTestId('thought-item')).toHaveLength(2);
    await user.click(within(filters).getByRole('button', { name: 'Favorites' }));
    expect(within(screen.getByTestId('galaxy-list')).getAllByTestId('thought-item')).toHaveLength(1);
    expect(within(screen.getByTestId('galaxy-list')).getByText('Book the library room')).toBeInTheDocument();
  });

  it('the map is keyboard operable: arrows select stars, Escape clears', async () => {
    await seed();
    render(<GalaxyPanel onNavigate={() => {}} />);
    const canvas = await screen.findByTestId('galaxy-canvas');
    expect(canvas).toHaveAttribute('tabindex', '0');
    canvas.focus();
    fireEvent.keyDown(canvas, { key: 'ArrowRight' });
    const details = await screen.findByTestId('selected-thought');
    const first = within(details).getByRole('heading', { level: 2 }).textContent;
    fireEvent.keyDown(canvas, { key: 'ArrowLeft' });
    fireEvent.keyDown(canvas, { key: 'ArrowDown' });
    fireEvent.keyDown(canvas, { key: 'ArrowUp' });
    expect(within(await screen.findByTestId('selected-thought')).getByRole('heading', { level: 2 }).textContent).toBeTruthy();
    expect(first).toBeTruthy();
    fireEvent.keyDown(canvas, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('selected-thought')).not.toBeInTheDocument());
  });

  it('reveals a thought requested from Home', async () => {
    await seed();
    useAppStore.setState({ galaxyFocusId: 'c' });
    render(<GalaxyPanel onNavigate={() => {}} />);
    const details = await screen.findByTestId('selected-thought');
    expect(within(details).getByRole('heading', { name: 'Calmer after the walk' })).toBeInTheDocument();
    expect(useAppStore.getState().galaxyFocusId).toBeNull();
  });

  it('renders user text as text, never as HTML', async () => {
    await db.thoughts.add(thought('x', '<img src=x onerror="window.__pwned=1">', null, 1));
    const user = userEvent.setup();
    render(<GalaxyPanel onNavigate={() => {}} />);
    const list = await openList(user);
    expect(within(list).getByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('large galaxy', () => {
  it('keeps the DOM bounded with thousands of thoughts while every thought stays reachable', async () => {
    const many = Array.from({ length: 2000 }, (_, i) =>
      thought(`n${String(i).padStart(4, '0')}`, i === 0 ? 'The oldest needle' : `Synthetic thought ${i}`, (['idea', 'task', 'note', 'feeling', null] as const)[i % 5]!, i),
    );
    await db.thoughts.bulkAdd(many);
    const user = userEvent.setup();
    render(<GalaxyPanel onNavigate={() => {}} />);
    expect(await screen.findByTestId('galaxy-canvas', {}, { timeout: 5000 })).toHaveAttribute('data-star-count', '2000');
    const list = await openList(user);
    expect(within(list).getAllByTestId('thought-item')).toHaveLength(30);
    expect(screen.getByText('Page 1 of 67')).toBeInTheDocument();
    expect(document.querySelectorAll('button').length).toBeLessThan(120);
    await user.type(screen.getByLabelText('Search thoughts'), 'needle');
    expect(within(screen.getByTestId('galaxy-list')).getAllByTestId('thought-item')).toHaveLength(1);
  });
});
