import { useId } from "react";

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const Logo = () => (
  <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="9" fill="#087a52" />
    <path d="M10 27L14 6h4l4 21" fill="none" stroke="#fff" strokeWidth="2.6" />
    <path d="M16 10v4M16 18v5" stroke="#ffc04d" strokeWidth="2.6" />
  </svg>
);

export function Tank({ width, height, level, reserve, low, label = "Fuel tank level" }) {
  const id = useId();
  const y = (share) => 124 - 110 * Math.max(0, Math.min(1, share || 0));
  return (
    <svg width={width} height={height} viewBox="0 0 100 130" role="img" aria-label={label} style={{ maxWidth: "100%" }}>
      <defs><clipPath id={id}><rect x="8" y="14" width="84" height="110" rx="18" /></clipPath></defs>
      <rect x="34" y="2" width="32" height="12" rx="4" style={{ fill: "var(--field)" }} />
      <rect x="8" y="14" width="84" height="110" rx="18" style={{ fill: "var(--soft)" }} />
      <g clipPath={`url(#${id})`}>
        <g className="liquid" style={{ transform: `translateY(${y(level)}px)` }}>
          <path className="wave" d="M-60 4q15-9 30 0t30 0t30 0t30 0t30 0t30 0t30 0V130H-60Z" style={{ fill: low ? "var(--amber)" : "var(--brand2)" }} />
        </g>
      </g>
      <path d={`M8 ${y(reserve)}H92`} strokeWidth="2.5" strokeDasharray="5 4" style={{ stroke: "var(--red)" }} />
      <rect x="8" y="14" width="84" height="110" rx="18" fill="none" strokeWidth="4" style={{ stroke: "var(--ink)" }} />
    </svg>
  );
}

// Rolling digits. Characters are keyed from the right so units stay put as numbers grow.
export function Roll({ text }) {
  const chars = [...text];
  return (
    <>
      <span className="sr">{text}</span>
      <span className="odo" aria-hidden="true">
        {chars.map((char, i) =>
          /\d/.test(char) ? (
            <span className="d" key={chars.length - i}>
              <span className="col" style={{ transform: `translateY(${-10 * Number(char)}%)` }}>
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <i key={n}>{n}</i>)}
              </span>
            </span>
          ) : <span className="c" key={chars.length - i}>{char}</span>,
        )}
      </span>
    </>
  );
}

export const PlayIcon = ({ playing }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d={playing ? "M7 5h4v14H7zM13 5h4v14h-4z" : "M8 5l11 7-11 7z"} />
  </svg>
);
