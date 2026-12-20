import { projectedKnotPaths } from './sculptureGeometry';

// Computed once at module load (server and client produce identical markup).
const PATHS = projectedKnotPaths(7, 240);

/**
 * Lightweight SVG rendition of the sculpture: the same knot, drawn as dotted
 * filaments (round caps on near-zero dashes become particles) with a soft glow.
 * Used for first paint, when WebGL is unavailable, and after a WebGL failure.
 */
export function SculptureFallback({ animate }: { animate: boolean }) {
  return (
    <div className="sculpture-fallback" data-animate={animate ? 'true' : 'false'} data-testid="core-fallback" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="sf-thread" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#78dfff" />
            <stop offset="0.55" stopColor="#b9a2ff" />
            <stop offset="1" stopColor="#886bff" />
          </linearGradient>
          <radialGradient id="sf-glow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#886bff" stopOpacity="0.28" />
            <stop offset="1" stopColor="#886bff" stopOpacity="0" />
          </radialGradient>
          <filter id="sf-blur" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="0.9" />
          </filter>
        </defs>
        <circle cx="50" cy="50" r="46" fill="url(#sf-glow)" />
        <g fill="none" stroke="#b9a2ff" strokeWidth="0.15" opacity="0.28">
          <ellipse cx="50" cy="54" rx="47" ry="13" transform="rotate(-12 50 54)" />
          <ellipse cx="50" cy="52" rx="40" ry="10" transform="rotate(14 50 52)" stroke="#78dfff" />
        </g>
        <g className="sculpture-fallback-spin">
          <g fill="none" stroke="url(#sf-thread)" strokeLinecap="round" filter="url(#sf-blur)" opacity="0.5" strokeWidth="0.9">
            {PATHS.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>
          <g fill="none" stroke="url(#sf-thread)" strokeLinecap="round" strokeWidth="0.55" strokeDasharray="0.01 1.1">
            {PATHS.map((d, i) => (
              <path key={i} d={d} opacity={0.6 + (i % 3) * 0.13} />
            ))}
          </g>
        </g>
        <circle cx="88" cy="47" r="0.7" fill="#f3f5ff" />
        <circle cx="16" cy="63" r="0.5" fill="#78dfff" />
      </svg>
    </div>
  );
}
