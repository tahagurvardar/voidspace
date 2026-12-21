'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { List, Map as MapIcon, Maximize, Minus, Plus, Search, Star } from 'lucide-react';
import type { Thought, ThoughtCategory } from '@/types';
import { filterThoughts, thoughtEdges } from '@/lib/storage/thoughtsRepository';
import { formatDateTime } from '@/lib/utils/time';
import { useAppStore } from '@/store/appStore';
import { useThoughts } from '@/hooks/useLiveData';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { cn } from '@/lib/utils/cn';
import { CATEGORY_OPTIONS, categoryMeta } from '@/features/clear/categories';
import { CategoryDot } from '@/features/clear/CategoryPicker';
import { GalaxyCanvas, type GalaxyCanvasHandle } from './GalaxyCanvas';
import { layoutGalaxy } from './galaxyLayout';
import { ThoughtDetails } from './ThoughtDetails';

type View = 'map' | 'list';
type CategoryFilter = ThoughtCategory | 'none';
const VIEW_KEY = 'voidspace.galaxy.view';
const PAGE = 30;

function readView(): View {
  try {
    return window.localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'map';
  } catch {
    return 'map';
  }
}

/** Bounded, paginated list: the keyboard- and screen-reader-first way through the galaxy. */
function GalaxyList({
  thoughts,
  selectedId,
  onSelect,
}: {
  thoughts: readonly Thought[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(thoughts.length / PAGE));
  const current = Math.min(page, pageCount - 1);
  const visible = thoughts.slice(current * PAGE, (current + 1) * PAGE);
  if (!thoughts.length) return <p className="px-1 py-10 text-center text-sm text-ink-muted">No thoughts match these filters.</p>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col" aria-label="Thoughts" data-testid="galaxy-list">
        {visible.map((t) => {
          const meta = categoryMeta(t.category);
          return (
            <li key={t.id} data-testid="thought-item" className="border-b border-line/70 last:border-b-0">
              <button
                type="button"
                aria-current={selectedId === t.id ? 'true' : undefined}
                onClick={() => onSelect(t.id)}
                className={cn(
                  'flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left transition-colors hover:bg-white/[0.04]',
                  selectedId === t.id && 'bg-lavender/10',
                )}
              >
                <CategoryDot color={meta.color} className="mt-2 size-2" />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[0.9375rem] leading-relaxed break-words text-ink">{t.content}</span>
                  <span className="mt-1 block text-xs text-ink-faint">
                    {t.category ? `${meta.label} · ` : ''}
                    <time dateTime={new Date(t.createdAt).toISOString()}>{formatDateTime(t.createdAt)}</time>
                    {t.links?.length ? ` · ${t.links.length} linked` : ''}
                  </span>
                </span>
                {t.favorite && <Star size={14} className="mt-1.5 shrink-0 fill-current text-lavender" aria-label="Favorite" />}
              </button>
            </li>
          );
        })}
      </ul>
      {pageCount > 1 && (
        <nav aria-label="Thought list pages" className="flex items-center justify-between gap-2">
          <button type="button" className="vs-btn vs-btn-quiet vs-btn-sm" disabled={current === 0} onClick={() => setPage(current - 1)}>
            Previous page
          </button>
          <span className="text-xs text-ink-muted" aria-live="polite">
            Page {current + 1} of {pageCount}
          </span>
          <button type="button" className="vs-btn vs-btn-quiet vs-btn-sm" disabled={current === pageCount - 1} onClick={() => setPage(current + 1)}>
            Next page
          </button>
        </nav>
      )}
    </div>
  );
}

export function GalaxyPanel({ onNavigate }: { onNavigate: (mode: 'home') => void }) {
  const thoughts = useThoughts();
  const reducedMotion = useReducedMotion();
  const [view, setView] = useState<View>(readView);
  const [query, setQuery] = useState('');
  const [categories, setCategories] = useState<ReadonlySet<CategoryFilter>>(new Set());
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(() => useAppStore.getState().galaxyFocusId);
  const consumeGalaxyFocus = useAppStore((s) => s.consumeGalaxyFocus);
  const canvasRef = useRef<GalaxyCanvasHandle>(null);
  const searchId = useId();
  const helpId = useId();
  const headingId = useId();

  useEffect(() => {
    consumeGalaxyFocus();
  }, [consumeGalaxyFocus]);

  const changeView = (v: View) => {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* preference only */
    }
  };

  const data = thoughts.status === 'ready' ? thoughts.data : null;
  const all = useMemo(() => data ?? [], [data]);
  const byId = useMemo(() => new Map(all.map((t) => [t.id, t])), [all]);
  const layout = useMemo(() => layoutGalaxy(all), [all]);
  const edges = useMemo(() => thoughtEdges(all), [all]);
  const filtering = query.trim() !== '' || categories.size > 0 || favoritesOnly;
  const filtered = useMemo(() => {
    let list = filterThoughts(all, query);
    if (categories.size) list = list.filter((t) => categories.has(t.category ?? 'none'));
    if (favoritesOnly) list = list.filter((t) => t.favorite);
    return list;
  }, [all, query, categories, favoritesOnly]);
  const matches = useMemo(() => (filtering ? new Set(filtered.map((t) => t.id)) : null), [filtering, filtered]);
  const selected = selectedId ? byId.get(selectedId) : undefined;

  const select = useCallback((id: string | null) => setSelectedId(id), []);
  const selectAndReveal = useCallback((id: string) => {
    setSelectedId(id);
    canvasRef.current?.centerOn(id);
  }, []);

  // Reveal a thought requested from elsewhere (e.g. "View in galaxy") once it is laid out.
  const revealed = useRef(false);
  useEffect(() => {
    if (revealed.current || !selectedId || !layout.byId.has(selectedId)) return;
    const id = selectedId;
    const frame = requestAnimationFrame(() => {
      revealed.current = true;
      canvasRef.current?.centerOn(id);
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId, layout]);

  const toggleCategory = (c: CategoryFilter) =>
    setCategories((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });

  const empty = thoughts.status === 'ready' && all.length === 0;

  return (
    <section aria-labelledby={headingId} className="relative flex flex-1 flex-col" data-testid="galaxy">
      <h1 id={headingId} tabIndex={-1} className="sr-only">
        Galaxy
      </h1>

      {/* Toolbar */}
      <div className="relative z-20 mx-auto flex w-full max-w-[110rem] flex-wrap items-center gap-2 px-4 pt-4 sm:px-8 lg:px-10">
        <div className="relative order-1 min-w-0 flex-1 lg:w-80 lg:flex-none">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
          <label htmlFor={searchId} className="sr-only">
            Search thoughts
          </label>
          <input
            id={searchId}
            type="search"
            className="vs-input !rounded-full !py-2.5 pl-10 text-sm"
            placeholder="Search thoughts…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            disabled={empty}
          />
        </div>
        <div className="order-3 -mx-1 flex w-full max-w-full flex-wrap items-center gap-1.5 px-1 py-1 lg:order-2 lg:w-auto lg:flex-1" role="group" aria-label="Filter by category" data-testid="galaxy-filters">
          {CATEGORY_OPTIONS.map((c) => {
            const id: CategoryFilter = c.id ?? 'none';
            return (
              <button key={id} type="button" className="vs-chip shrink-0" aria-pressed={categories.has(id)} onClick={() => toggleCategory(id)} disabled={empty}>
                <CategoryDot color={c.color} />
                {c.id ? c.label : 'Unsorted'}
              </button>
            );
          })}
          <button type="button" className="vs-chip shrink-0" aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly((f) => !f)} disabled={empty}>
            <Star size={13} className={cn(favoritesOnly && 'fill-current text-lavender')} aria-hidden="true" />
            Favorites
          </button>
        </div>
        <div className="vs-segment order-2 ml-auto shrink-0 lg:order-3" role="group" aria-label="Galaxy view">
          <button type="button" aria-pressed={view === 'map'} onClick={() => changeView('map')}>
            <MapIcon size={14} aria-hidden="true" />
            <span className="max-[359px]:sr-only">Map</span>
          </button>
          <button type="button" aria-pressed={view === 'list'} onClick={() => changeView('list')}>
            <List size={14} aria-hidden="true" />
            <span className="max-[359px]:sr-only">List</span>
          </button>
        </div>
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {filtering && thoughts.status === 'ready' ? `${filtered.length} of ${all.length} thoughts match.` : ''}
        {selected ? ` Selected: ${selected.content.slice(0, 80)}` : ''}
      </p>

      {thoughts.status === 'loading' && <p className="px-10 py-16 text-center text-sm text-ink-muted">Loading your galaxy…</p>}
      {thoughts.status === 'error' && (
        <p role="alert" className="px-10 py-16 text-center text-sm text-danger">
          {thoughts.message}
        </p>
      )}

      {empty && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          <p className="font-display text-3xl text-ink">Your galaxy is waiting for its first star.</p>
          <p className="max-w-md text-sm text-ink-muted">Every thought you keep becomes a star here, grouped by category. Link thoughts to draw your own constellations.</p>
          <button type="button" className="vs-btn vs-btn-primary" onClick={() => onNavigate('home')}>
            Write a thought
          </button>
        </div>
      )}

      {thoughts.status === 'ready' && all.length > 0 && (
        <div className="relative flex min-h-[16rem] flex-1">
          {view === 'map' ? (
            <div className="relative flex-1">
              <GalaxyCanvas
                ref={canvasRef}
                layout={layout}
                edges={edges}
                thoughtsById={byId}
                matches={matches}
                selectedId={selectedId}
                onSelect={select}
                reducedMotion={reducedMotion}
                describedBy={helpId}
              />
              <p id={helpId} className="pointer-events-none absolute bottom-4 left-4 hidden max-w-sm text-xs text-ink-faint sm:left-8 md:block lg:left-10">
                Drag to move · scroll or pinch to zoom · arrow keys move between stars · List view for screen readers
              </p>
              <div className="absolute right-4 bottom-4 flex flex-col gap-1.5 sm:right-8 lg:right-10" role="group" aria-label="Map zoom">
                <button type="button" className="vs-icon-btn vs-glass !rounded-full" aria-label="Zoom in" title="Zoom in" onClick={() => canvasRef.current?.zoomBy(1.3)}>
                  <Plus size={16} aria-hidden="true" />
                </button>
                <button type="button" className="vs-icon-btn vs-glass !rounded-full" aria-label="Zoom out" title="Zoom out" onClick={() => canvasRef.current?.zoomBy(1 / 1.3)}>
                  <Minus size={16} aria-hidden="true" />
                </button>
                <button type="button" className="vs-icon-btn vs-glass !rounded-full" aria-label="Fit all stars" title="Fit all stars" onClick={() => canvasRef.current?.fit()}>
                  <Maximize size={16} aria-hidden="true" />
                </button>
              </div>
              {filtering && (
                <p className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-[#080d1b]/80 px-3 py-1 text-xs text-ink-muted">
                  {filtered.length} of {all.length} stars
                </p>
              )}
            </div>
          ) : (
            <div className="vs-scroll mx-auto w-full max-w-[110rem] flex-1 overflow-y-auto px-4 pt-4 pb-8 sm:px-8 lg:px-10 lg:pr-[27rem]">
              <GalaxyList thoughts={filtered} selectedId={selectedId} onSelect={select} />
            </div>
          )}

          {selected && (
            <ThoughtDetails
              key={selected.id}
              thought={selected}
              all={all}
              byId={byId}
              onSelect={selectAndReveal}
              onClose={() => setSelectedId(null)}
              className="absolute inset-x-3 bottom-3 z-20 max-h-[52%] md:inset-x-auto md:top-4 md:right-8 md:bottom-auto md:max-h-[calc(100%-6rem)] md:w-[23rem] lg:right-10"
            />
          )}
        </div>
      )}
    </section>
  );
}
