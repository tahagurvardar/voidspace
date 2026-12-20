import { MAX_THOUGHT_LINKS, type Thought, type ThoughtCategory } from '@/types';
import { createId } from '@/lib/utils/id';
import { thoughtCategorySchema, thoughtContentSchema, firstIssueMessage } from '@/lib/validation/schemas';
import { getDb, type VoidspaceDB } from './db';
import { StorageError, guard } from './errors';

export interface ThoughtInput {
  content: string;
  category: ThoughtCategory | null;
}

function validate(input: ThoughtInput): ThoughtInput {
  const content = thoughtContentSchema.safeParse(input.content);
  if (!content.success) throw new StorageError('validation', firstIssueMessage(content.error));
  const category = thoughtCategorySchema.safeParse(input.category);
  if (!category.success) throw new StorageError('validation', 'Unknown category.');
  return { content: content.data, category: category.data };
}

/**
 * Persistence for thoughts. The only module that writes the `thoughts` table
 * (besides backup import, which goes through its own validated transaction).
 */
export function createThoughtsRepository(db: () => VoidspaceDB = getDb) {
  return {
    async create(input: ThoughtInput, now: number = Date.now()): Promise<Thought> {
      const valid = validate(input);
      const thought: Thought = { id: createId(), ...valid, createdAt: now, updatedAt: now };
      await guard(() => db().thoughts.add(thought));
      return thought;
    },

    async update(id: string, input: ThoughtInput, now: number = Date.now()): Promise<Thought> {
      const valid = validate(input);
      return guard(() =>
        db().transaction('rw', db().thoughts, async () => {
          const existing = await db().thoughts.get(id);
          if (!existing) throw new StorageError('validation', 'That thought no longer exists.');
          const updated: Thought = { ...existing, ...valid, updatedAt: Math.max(now, existing.createdAt) };
          await db().thoughts.put(updated);
          return updated;
        }),
      );
    },

    /** Marks or unmarks a favourite. Not an edit: `updatedAt` is unchanged. */
    async setFavorite(id: string, favorite: boolean): Promise<void> {
      await guard(() =>
        db().transaction('rw', db().thoughts, async () => {
          const existing = await db().thoughts.get(id);
          if (!existing) throw new StorageError('validation', 'That thought no longer exists.');
          const next: Thought = { ...existing };
          if (favorite) next.favorite = true;
          else delete next.favorite;
          await db().thoughts.put(next);
        }),
      );
    },

    /** Relates two thoughts. Written to both sides atomically; idempotent. */
    async link(a: string, b: string): Promise<void> {
      if (a === b) throw new StorageError('validation', 'A thought cannot be linked to itself.');
      const database = db();
      await guard(() =>
        database.transaction('rw', database.thoughts, async () => {
          const [first, second] = await database.thoughts.bulkGet([a, b]);
          if (!first || !second) throw new StorageError('validation', 'That thought no longer exists.');
          const firstLinks = withLink(first.links, b);
          const secondLinks = withLink(second.links, a);
          if (firstLinks.length > MAX_THOUGHT_LINKS || secondLinks.length > MAX_THOUGHT_LINKS) {
            throw new StorageError('validation', `A thought can have up to ${MAX_THOUGHT_LINKS} links.`);
          }
          await database.thoughts.bulkPut([
            { ...first, links: firstLinks },
            { ...second, links: secondLinks },
          ]);
        }),
      );
    },

    /** Removes a relationship from both sides, including a one-sided (imported) link. */
    async unlink(a: string, b: string): Promise<void> {
      const database = db();
      await guard(() =>
        database.transaction('rw', database.thoughts, async () => {
          const rows = (await database.thoughts.bulkGet([a, b])).filter((t): t is Thought => !!t);
          await database.thoughts.bulkPut(rows.map((t) => withoutLinks(t, new Set([a, b]))));
        }),
      );
    },

    /** Deletes a thought and every relationship that points to it. */
    async remove(id: string): Promise<void> {
      const database = db();
      await guard(() =>
        database.transaction('rw', database.thoughts, async () => {
          const referencing = await database.thoughts.where('links').equals(id).toArray();
          if (referencing.length) await database.thoughts.bulkPut(referencing.map((t) => withoutLinks(t, new Set([id]))));
          await database.thoughts.delete(id);
        }),
      );
    },

    async get(id: string): Promise<Thought | undefined> {
      return guard(() => db().thoughts.get(id));
    },

    /** Newest first. */
    async list(): Promise<Thought[]> {
      return guard(() => db().thoughts.orderBy('createdAt').reverse().toArray());
    },

    async count(): Promise<number> {
      return guard(() => db().thoughts.count());
    },
  };
}

function withLink(links: readonly string[] | undefined, id: string): string[] {
  const list = links ? [...links] : [];
  if (!list.includes(id)) list.push(id);
  return list;
}

function withoutLinks(thought: Thought, ids: ReadonlySet<string>): Thought {
  const next: Thought = { ...thought };
  const links = (thought.links ?? []).filter((l) => !ids.has(l));
  if (links.length) next.links = links;
  else delete next.links;
  return next;
}

export const thoughtsRepository = createThoughtsRepository();

/** Case-insensitive search over content and category name. Pure; used by Home and Galaxy. */
export function filterThoughts(thoughts: readonly Thought[], query: string): Thought[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [...thoughts];
  const terms = q.split(/\s+/);
  return thoughts.filter((t) => {
    const haystack = `${t.content} ${t.category ?? ''}`.toLocaleLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

/**
 * Undirected edges between existing thoughts, from links stored on either side.
 * Dangling links (e.g. from a partial import) are ignored.
 */
export function thoughtEdges(thoughts: readonly Thought[]): Array<[string, string]> {
  const ids = new Set(thoughts.map((t) => t.id));
  const seen = new Set<string>();
  const edges: Array<[string, string]> = [];
  for (const t of thoughts) {
    for (const other of t.links ?? []) {
      if (other === t.id || !ids.has(other)) continue;
      const [a, b] = t.id < other ? [t.id, other] : [other, t.id];
      const key = `${a}\u0000${b}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push([a, b]);
    }
  }
  return edges;
}
