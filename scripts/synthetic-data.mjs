// Deterministic, clearly synthetic demonstration data for screenshots and
// benchmarks. Never imported by the application and never written to a real
// browser profile: callers seed it into an isolated Playwright context.

const DAY = 86_400_000;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SAMPLES = {
  idea: [
    'Explore softer light in the evening interface',
    'A reading list that grows like a constellation',
    'Sketch the orbit animation with fewer particles',
    'Try writing the essay in three short movements',
    'Design notes: let negative space carry the layout',
    'Prototype a calmer onboarding with one question',
    'Map recurring ideas by season, not by date',
    'Use the observatory metaphor for the archive',
  ],
  task: [
    'Reply to the studio about the October workshop',
    'Back up the project folder before the trip',
    'Book the library room for Thursday morning',
    'Review chapter four notes and trim the intro',
    'Renew the domain before the end of the month',
    'Prepare questions for the mentor call',
    'Water the plants and reset the desk',
  ],
  feeling: [
    'Calmer after the long walk by the water',
    'A little scattered today — too many open tabs',
    'Grateful for the quiet hour before everyone woke up',
    'Restless energy, better spent on drafting',
    'Proud of finishing the hard part early',
  ],
  note: [
    'Books: The Overstory, Braiding Sweetgrass, Piranesi',
    'Ambient rain at low volume works best for reading',
    'Twenty-five minute blocks feel right for editing',
    'Meeting recap: ship the smaller version first',
    'The best ideas arrived during the second break',
    'Quote: attention is the rarest form of generosity',
  ],
};
const CATEGORIES = ['idea', 'task', 'feeling', 'note', null];

/**
 * @param {{ thoughts?: number, sessions?: number, now?: number, seed?: number, days?: number }} options
 */
export function syntheticDataset({ thoughts = 48, sessions = 70, now = Date.now(), seed = 7, days = 84 } = {}) {
  const random = rng(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const thoughtRows = [];
  for (let i = 0; i < thoughts; i++) {
    const category = CATEGORIES[Math.floor(random() * (i < 12 ? 4 : 5))];
    const base = pick(SAMPLES[category ?? 'note']);
    const content = thoughts > 60 ? `${base} (#${i + 1})` : base;
    const createdAt = Math.round(now - random() * days * DAY - 60_000);
    thoughtRows.push({
      id: `demo-thought-${String(i + 1).padStart(5, '0')}`,
      content,
      category,
      createdAt,
      updatedAt: createdAt + (random() < 0.2 ? Math.round(random() * DAY) : 0),
    });
  }
  const sessionRows = [];
  for (let i = 0; i < sessions; i++) {
    const planned = pick([25, 25, 25, 50, 15, 45]) * 60;
    const roll = random();
    const status = roll < 0.82 ? 'completed' : roll < 0.94 ? 'canceled' : 'interrupted';
    const actual = status === 'completed' ? planned : Math.round(planned * (0.2 + random() * 0.6));
    // Weight recent days slightly more so the weekly view is not empty.
    const ageDays = Math.floor(Math.pow(random(), 1.4) * days);
    const hour = 8 + Math.floor(random() * 12);
    const day = new Date(now - ageDays * DAY);
    day.setHours(hour, Math.floor(random() * 60), 0, 0);
    const startedAt = Math.min(day.getTime(), now - actual * 1000 - 60_000);
    sessionRows.push({
      id: `demo-session-${String(i + 1).padStart(5, '0')}`,
      plannedDurationSeconds: planned,
      actualFocusedSeconds: actual,
      startedAt,
      endedAt: startedAt + actual * 1000,
      status,
    });
  }
  return { thoughts: thoughtRows, focusSessions: sessionRows };
}

/**
 * Writes rows into the already-created `voidspace` IndexedDB of the page's
 * origin. Run after the app has opened the database once.
 */
export async function seedPage(page, dataset) {
  await page.evaluate(async (data) => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('voidspace');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const stores = Object.keys(data).filter((name) => db.objectStoreNames.contains(name));
    await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      for (const name of stores) for (const row of data[name]) tx.objectStore(name).put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, dataset);
}
