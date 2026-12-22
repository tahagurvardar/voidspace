// Runs against an already-started production build. Uses an isolated, ephemeral
// Playwright context; never touches the user's regular Edge profile or notes.
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { cpus, totalmem, platform, release } from 'node:os';
import { execFileSync } from 'node:child_process';

const url = new URL(process.env.VOIDSPACE_PERF_URL ?? 'http://localhost:3000');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
  throw new Error('Benchmark only supports a local VOIDSPACE instance.');
}
const label = process.env.VOIDSPACE_PERF_LABEL ?? 'local';
const output = resolve(process.env.VOIDSPACE_PERF_OUT ?? './voidspace-performance.json');
const sampleMs = Number(process.env.VOIDSPACE_PERF_SAMPLE_MS ?? 6000);
if (!Number.isFinite(sampleMs) || sampleMs < 1000 || sampleMs > 30000) throw new Error('Invalid sample duration');
const channel = process.env.PW_CHANNEL ?? 'msedge';
const headless = process.env.VOIDSPACE_PERF_HEADLESS === '1';
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const browser = await chromium.launch({
  ...(channel === 'chromium' ? {} : { channel }),
  headless,
  ...(process.env.VOIDSPACE_PERF_SWIFTSHADER === '1' ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {}),
});
const report = {
  schema: 1, label, commit, timestamp: new Date().toISOString(),
  system: { platform: platform(), release: release(), cpu: cpus()[0]?.model, logicalCpus: cpus().length, totalRamBytes: totalmem() },
  browser: { channel, version: browser.version(), headless, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 },
  sampleMs,
  metricsDescription: 'WebGL and 2D draw calls are instrumented API calls, not FPS or GPU utilization. TaskDuration is renderer main-thread task time; JS heap is not total browser RAM. rAF FPS is display callback cadence, not scene FPS.',
  scenarios: [],
};
try {
  const browserSession = await browser.newBrowserCDPSession();
  const system = await browserSession.send('SystemInfo.getInfo');
  report.gpu = { devices: system.gpu?.devices, featureStatus: system.gpu?.featureStatus, renderer: system.gpu?.auxAttributes?.glRenderer };
  await browserSession.detach();
  const context = await browser.newContext({ viewport: report.browser.viewport, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  await context.addInitScript(() => {
    const counts = { glDraw: 0, glClear: 0, canvasFill: 0, canvasStroke: 0 };
    window.__voidspacePerfCounts = counts;
    const wrap = (proto, method, key) => {
      if (!proto || typeof proto[method] !== 'function') return;
      const original = proto[method];
      proto[method] = function (...args) {
        counts[key]++;
        return original.apply(this, args);
      };
    };
    for (const proto of [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype]) {
      for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) wrap(proto, method, 'glDraw');
      wrap(proto, 'clear', 'glClear');
    }
    for (const method of ['fillRect', 'fill']) wrap(window.CanvasRenderingContext2D?.prototype, method, 'canvasFill');
    wrap(window.CanvasRenderingContext2D?.prototype, 'stroke', 'canvasStroke');
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]));
  const sample = async (name) => {
    await page.waitForTimeout(1500); // allow mode animation and lazy chunks to settle
    if (await page.evaluate(() => document.hidden)) throw new Error('Keep the benchmark browser visible and foregrounded.');
    const before = await metrics();
    const observation = await page.evaluate((duration) => new Promise((done) => {
      const initial = { ...window.__voidspacePerfCounts };
      const start = performance.now();
      let last = start;
      const intervals = [];
      const frame = (now) => {
        intervals.push(Math.max(0, now - last));
        last = now;
        if (now - start < duration) { requestAnimationFrame(frame); return; }
        const elapsed = now - start;
        const sorted = intervals.slice().sort((a, b) => a - b);
        const percentile = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? null;
        const counts = Object.fromEntries(Object.entries(window.__voidspacePerfCounts).map(([key, value]) => [key, value - initial[key]]));
        const anchor = document.querySelector('[data-testid="core-anchor"]');
        done({
          elapsedMs: elapsed, rafCallbacks: intervals.length, rafFps: intervals.length * 1000 / elapsed,
          rafIntervalP50Ms: percentile(0.5), rafIntervalP95Ms: percentile(0.95), counts,
          visible: !document.hidden, coreRenderMode: anchor?.getAttribute('data-render-mode'),
          webglReady: anchor?.getAttribute('data-webgl-ready'),
          constellationNodes: document.querySelectorAll('[data-testid="constellation-node"]').length,
          canvases: Array.from(document.querySelectorAll('canvas')).map((c) => ({ width: c.width, height: c.height })),
        });
      };
      requestAnimationFrame(frame);
    }), sampleMs);
    if (!observation.visible) throw new Error('Tab became hidden during benchmark.');
    const after = await metrics();
    const record = {
      name, ...observation,
      mainThreadTaskMs: (after.TaskDuration - before.TaskDuration) * 1000,
      scriptMs: (after.ScriptDuration - before.ScriptDuration) * 1000,
      heapUsedBeforeBytes: before.JSHeapUsedSize, heapUsedAfterBytes: after.JSHeapUsedSize,
      domNodes: after.Nodes,
    };
    report.scenarios.push(record);
    process.stdout.write(name + ' ' + JSON.stringify(record) + '\n');
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  };
  await page.goto(url.href);
  await page.getByTestId('core-anchor').waitFor();
  await page.waitForFunction(async () => (await indexedDB.databases()).some((db) => db.name === 'voidspace' && db.version >= 10));
  await page.waitForTimeout(2000);
  await sample('auto-home');
  await page.getByTestId('nav-focus').click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await sample('auto-focus-running');
  await page.getByTestId('nav-explore').click();
  await page.getByTestId('orbit-canvas').waitFor();
  await sample('auto-orbit');
  // Use synthetic records only in this isolated browser context.
  await page.evaluate(() => new Promise((resolveSeed, rejectSeed) => {
    const request = indexedDB.open('voidspace');
    request.onerror = () => rejectSeed(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('thoughts', 'readwrite');
      const now = Date.now() - 3000;
      const store = tx.objectStore('thoughts');
      for (let i = 0; i < 1000; i++) store.put({
        id: `perf-${i}`, content: `Synthetic benchmark thought ${i}`,
        category: 'idea', createdAt: now + i, updatedAt: now + i,
      });
      tx.oncomplete = () => { db.close(); resolveSeed(); };
      tx.onerror = () => { db.close(); rejectSeed(tx.error); };
      tx.onabort = () => { db.close(); rejectSeed(tx.error); };
    };
  }));
  const started = Date.now();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await page.getByTestId('constellation-node').first().waitFor();
  report.archiveNavigationToFirstStarMs = Date.now() - started;
  await sample('auto-archive-1000');
  await page.getByRole('button', { name: /VOIDSPACE, back to start/ }).click();
  for (const quality of ['Low', 'Static']) {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.locator('label', { hasText: new RegExp(`^${quality}$`) }).click();
    await page.waitForFunction((name) => Array.from(document.querySelectorAll('label')).some((label) =>
      label.textContent?.trim() === name && label.querySelector('input[type=radio]')?.checked
    ), quality);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await sample(`${quality.toLowerCase()}-home`);
  }
  report.completed = true;
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  process.stdout.write('Saved: ' + output + '\n');
} finally {
  await browser.close();
}
