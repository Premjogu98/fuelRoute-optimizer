import { Logo, reducedMotion } from "./ui.jsx";

export const introTime = () => (reducedMotion() ? 500 : 3000);
export const driveTime = 900;

// Side view, facing right. Wheels spin while it moves.
const Car = () => (
  <svg className="sidecar" viewBox="0 0 120 56" aria-hidden="true">
    <path d="M6 40V30q0-6 8-8l14-3 12-12q3-3 8-3h26q6 0 10 4l13 13 11 3q8 2 8 9v7q0 4-4 4H10q-4 0-4-4Z" fill="#ffc04d" stroke="#0e1420" strokeWidth="3" strokeLinejoin="round" />
    <path d="M42 20l8-9h12v9ZM68 11h8l10 9H68Z" fill="#0e1420" />
    {[32, 90].map((x) => (
      <g key={x} className="wheel" style={{ transformOrigin: `${x}px 44px` }}>
        <circle cx={x} cy="44" r="10" fill="#0e1420" />
        <path d={`M${x - 5} 44h10M${x} 39v10`} stroke="#fff" strokeWidth="2.5" />
      </g>
    ))}
  </svg>
);

export function Intro({ done }) {
  return (
    <div className={`screen intro-screen${done ? " leaving" : ""}`} role="status" aria-label="Loading FuelRoute">
      <div className="brandline"><Logo /><span>FuelRoute</span></div>
      <div className="track" aria-hidden="true">
        <div className="runner"><Car /></div>
        <div className="lane" />
      </div>
      <div className="meter" aria-hidden="true"><div /></div>
      <p>Checking the tank</p>
    </div>
  );
}

export function Drive({ label }) {
  return (
    <div className="screen drive-screen" role="status">
      <p>{label}</p>
      <div className="track" aria-hidden="true">
        <div className="runner"><Car /></div>
        <div className="lane" />
      </div>
    </div>
  );
}
