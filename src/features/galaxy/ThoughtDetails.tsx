'use client';

import { useId, useMemo, useState } from 'react';
import { Link2, Pencil, Star, Trash2, Unlink, X } from 'lucide-react';
import { MAX_THOUGHT_LINKS, type Thought } from '@/types';
import { filterThoughts, thoughtsRepository } from '@/lib/storage/thoughtsRepository';
import { formatDateTime } from '@/lib/utils/time';
import { useAppStore } from '@/store/appStore';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { categoryMeta } from '@/features/clear/categories';
import { CategoryDot } from '@/features/clear/CategoryPicker';
import { ThoughtEditForm } from '@/features/clear/ThoughtEditForm';
import { cn } from '@/lib/utils/cn';

function snippet(text: string, max = 64) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Linked thought IDs from either side of the relationship. */
export function relatedIds(thought: Thought, all: readonly Thought[]): string[] {
  const ids = new Set(thought.links ?? []);
  for (const t of all) if (t.links?.includes(thought.id)) ids.add(t.id);
  ids.delete(thought.id);
  return [...ids];
}

export function ThoughtDetails({
  thought,
  all,
  byId,
  onSelect,
  onClose,
  className,
}: {
  thought: Thought;
  all: readonly Thought[];
  byId: ReadonlyMap<string, Thought>;
  onSelect: (id: string) => void;
  onClose: () => void;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [linking, setLinking] = useState(false);
  const [linkQuery, setLinkQuery] = useState('');
  const toast = useAppStore((s) => s.toast);
  const meta = categoryMeta(thought.category);
  const headingId = useId();
  const linkSearchId = useId();

  const related = useMemo(
    () => relatedIds(thought, all).map((id) => byId.get(id)).filter((t): t is Thought => !!t),
    [thought, all, byId],
  );
  const candidates = useMemo(() => {
    if (!linking) return [];
    const exclude = new Set([thought.id, ...related.map((t) => t.id)]);
    return filterThoughts(all, linkQuery).filter((t) => !exclude.has(t.id)).slice(0, 6);
  }, [linking, linkQuery, all, thought.id, related]);

  const run = async (op: () => Promise<void>, failure: string) => {
    try {
      await op();
    } catch (e) {
      toast(e instanceof Error ? e.message : failure, 'error');
    }
  };

  return (
    <article
      aria-labelledby={headingId}
      className={cn('vs-glass vs-glass-solid flex max-h-full flex-col overflow-hidden', className)}
      data-testid="selected-thought"
    >
      <header className="flex items-start justify-between gap-3 px-5 pt-4">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-2 text-xs text-ink-muted">
          <CategoryDot color={meta.color} />
          {meta.id ? meta.label : 'Uncategorised'}
          <span aria-hidden="true" className="text-ink-faint">
            ·
          </span>
          <time dateTime={new Date(thought.createdAt).toISOString()}>{formatDateTime(thought.createdAt)}</time>
          {thought.updatedAt > thought.createdAt && <span className="text-ink-faint">(edited)</span>}
        </p>
        <div className="-mr-2 flex shrink-0">
          <button
            type="button"
            className="vs-icon-btn"
            aria-pressed={!!thought.favorite}
            aria-label={thought.favorite ? 'Remove from favorites' : 'Add to favorites'}
            title={thought.favorite ? 'Remove from favorites' : 'Add to favorites'}
            onClick={() => void run(() => thoughtsRepository.setFavorite(thought.id, !thought.favorite), 'Could not update favorite.')}
          >
            <Star size={18} className={cn(thought.favorite && 'fill-current')} aria-hidden="true" />
          </button>
          <button type="button" className="vs-icon-btn" aria-label="Close details" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="vs-scroll min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-5">
        {editing ? (
          <ThoughtEditForm key={thought.id} thought={thought} onDone={() => setEditing(false)} />
        ) : (
          <h2 id={headingId} className="font-display text-[1.45rem] leading-snug font-normal break-words whitespace-pre-wrap text-ink">
            {thought.content}
          </h2>
        )}

        <section aria-label="Related thoughts" className="mt-5 border-t border-line pt-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-xs tracking-[0.14em] text-ink-muted uppercase">Connected · {related.length}</h3>
            {!linking && related.length < MAX_THOUGHT_LINKS && all.length > 1 && (
              <button type="button" className="vs-btn vs-btn-quiet vs-btn-sm !px-2.5" onClick={() => setLinking(true)}>
                <Link2 size={14} aria-hidden="true" />
                Link a thought
              </button>
            )}
          </div>
          {related.length === 0 && !linking && <p className="text-sm text-ink-faint">No connections yet. Link related thoughts to draw a constellation.</p>}
          {related.length > 0 && (
            <ul className="flex flex-col gap-1">
              {related.map((t) => (
                <li key={t.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate rounded-lg px-2 py-1.5 text-left text-sm text-ink-muted hover:bg-white/5 hover:text-ink"
                    onClick={() => onSelect(t.id)}
                  >
                    <CategoryDot color={categoryMeta(t.category).color} className="mr-2 size-1.5 align-middle" />
                    {snippet(t.content)}
                  </button>
                  <button
                    type="button"
                    className="vs-icon-btn !size-9"
                    aria-label={`Unlink: ${snippet(t.content, 40)}`}
                    onClick={() => void run(() => thoughtsRepository.unlink(thought.id, t.id), 'Could not remove the link.')}
                  >
                    <Unlink size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {linking && (
            <div className="mt-2 flex flex-col gap-2">
              <label htmlFor={linkSearchId} className="sr-only">
                Find a thought to link
              </label>
              <input
                id={linkSearchId}
                type="search"
                autoFocus
                className="vs-input !py-2 text-sm"
                placeholder="Find a thought to link…"
                value={linkQuery}
                onChange={(e) => setLinkQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setLinking(false);
                  }
                }}
              />
              <ul className="flex flex-col gap-1" aria-label="Link candidates">
                {candidates.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      className="w-full truncate rounded-lg px-2 py-1.5 text-left text-sm text-ink-muted hover:bg-white/5 hover:text-ink"
                      onClick={() =>
                        void run(async () => {
                          await thoughtsRepository.link(thought.id, t.id);
                          setLinkQuery('');
                          toast('Thoughts linked.', 'success');
                        }, 'Could not link the thoughts.')
                      }
                    >
                      <Link2 size={12} className="mr-2 inline align-middle" aria-hidden="true" />
                      Link: {snippet(t.content, 54)}
                    </button>
                  </li>
                ))}
                {candidates.length === 0 && <li className="px-2 text-sm text-ink-faint">No matching thoughts.</li>}
              </ul>
              <button type="button" className="vs-btn vs-btn-quiet vs-btn-sm self-start" onClick={() => setLinking(false)}>
                Done linking
              </button>
            </div>
          )}
        </section>
      </div>

      {!editing && (
        <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            className="vs-btn vs-btn-quiet vs-btn-sm hover:!text-danger"
            onClick={(e) => {
              e.currentTarget.focus(); // Safari does not focus clicked buttons; the dialog returns focus here.
              setConfirmDelete(true);
            }}
          >
            <Trash2 size={14} aria-hidden="true" />
            Delete
          </button>
          <button type="button" className="vs-btn vs-btn-primary vs-btn-sm" onClick={() => setEditing(true)}>
            <Pencil size={14} aria-hidden="true" />
            Edit
          </button>
        </footer>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this thought?"
        description="It will be removed from this device permanently, along with its connections. This can't be undone."
        confirmLabel="Delete thought"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await run(async () => {
            await thoughtsRepository.remove(thought.id);
            toast('Thought deleted.');
            onClose();
          }, 'Could not delete the thought.');
          setConfirmDelete(false);
        }}
      />
    </article>
  );
}
