import { useEffect, useRef, useState } from "react";
import demo from "./demoRoute.json";
import Info from "./Info.jsx";
import { pin, turn, useMap } from "./map.js";
import { vehicle3d } from "./vehicle3d.js";
import { distanceFactors, fuelFactors, fuelPlan, track } from "./trip.js";
import { PlayIcon, reducedMotion, Roll, Tank } from "./ui.jsx";

const KM = distanceFactors.km;
const L = fuelFactors.L;
// The calculator in litres and kilometres.
const metricPlan = ({ km, economy, have, tank = 50, reserve = 3 }) => {
  const plan = fuelPlan({ miles: km / KM, mpg: (economy * L) / KM, inTank: have / L, capacity: tank / L, reserve: reserve / L });
  return {
    buy: plan.buy * L, leave: plan.leave * L, reach: plan.reach * KM, stops: plan.needed,
    fuelAt: (at) => plan.fuelAt(at / KM) * L,
  };
};

const demoKm = demo.miles * KM;
const demoPlan = metricPlan({ km: demoKm, economy: 15, have: 12 });
const road = track(demo.coordinates);

function Hero({ onPlan }) {
  const [container, holder, problem] = useMap({ interactive: false, center: demo.coordinates[0], zoom: 9, pitch: 55 });
  const [playing, setPlaying] = useState(() => !reducedMotion());
  const [t, setT] = useState(0);
  const [trip, setTrip] = useState({ from: "Mumbai", to: "Goa" });
  const camera = useRef(160);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (scrollY < innerHeight) setT((old) => (old + dt / 40) % 1);
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => {
    if (!holder) return;
    holder.show({ route: demo.coordinates });
    const markers = [
      pin("a", "A", "Mumbai").setLngLat(demo.coordinates[0]),
      pin("b", "B", "Goa").setLngLat(demo.coordinates.at(-1)),
      pin("r", "R", `Reserve point, ${Math.round(demoPlan.reach)} km`).setLngLat(road.at(demoPlan.reach / demoKm)),
    ];
    markers.forEach((marker) => marker.addTo(holder.map));
    return () => markers.forEach((marker) => marker.remove());
  }, [holder]);

  useEffect(() => {
    if (!holder) return;
    const point = road.at(t);
    camera.current = turn(camera.current, road.heading(t, 0.004, 0.02), 0.03);
    const wide = innerWidth > 980;
    holder.show({ done: road.done(t), vehicle: vehicle3d("car", point, road.heading(t, 0.01, 0.01), wide ? 9.4 : 8.6) });
    holder.map.jumpTo({
      center: point, bearing: camera.current, pitch: 55, zoom: wide ? 9.4 : 8.6,
      padding: { left: wide ? 520 : 0, right: 0, top: 0, bottom: wide ? 0 : 120 },
    });
  }, [holder, t]);

  const km = t * demoKm;
  const added = km >= demoPlan.reach;
  const fuel = added ? demoPlan.fuelAt(km) : 12 - km / 15;
  const near = km > demoPlan.reach - 25 && km < demoPlan.reach + 60;

  const field = (key, label) => (
    <label>{label}<input className="input" value={trip[key]} autoComplete="off" required onChange={(e) => setTrip({ ...trip, [key]: e.target.value })} /></label>
  );

  return (
    <section className="hero">
      <div className="mapbox">
        <div id="heroMap" ref={container} />
        {problem && <div className="mapnote">{problem}</div>}
        <div className={`hud${near ? " low" : ""}`}>
          <div><Tank width={84} height={110} level={fuel / 50} reserve={3 / 50} low={near} /></div>
          <div><span>Driven</span><b>{Math.round(km)} km</b><span>Fuel left</span><b>{fuel.toFixed(1)} L</b></div>
          <button type="button" className="icon-btn" aria-label={playing ? "Pause demo drive" : "Play demo drive"} onClick={() => setPlaying(!playing)}>
            <PlayIcon playing={playing} />
          </button>
          <div className="state">
            {near
              ? `Reserve at ${Math.round(demoPlan.reach)} km: add ${demoPlan.buy.toFixed(1)} L here or before`
              : added ? `${demoPlan.buy.toFixed(1)} L added, arriving in Goa with 3 L` : "Demo: Mumbai to Goa on 12 L"}
          </div>
        </div>
      </div>
      <div className="hero-card">
        <h1>Know how much fuel to buy before you leave.</h1>
        <p>Pick a route and describe your tank. See the fuel, the cost and where you would run into reserve.</p>
        <form className="quick" onSubmit={(e) => { e.preventDefault(); onPlan(trip); }}>
          <div className="row2">{field("from", "From")}{field("to", "To")}</div>
          <button className="btn primary" type="submit">Calculate fuel</button>
        </form>
      </div>
    </section>
  );
}

function Lab() {
  const [v, setV] = useState({ km: 540, economy: 15, have: 12, price: 100 });
  const plan = metricPlan(v);
  const slider = (key, label, min, max, step, text) => (
    <label className="slider">
      {label} <output>{text}</output>
      <input type="range" min={min} max={max} step={step} value={v[key]} onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })} />
    </label>
  );
  return (
    <div className="lab reveal">
      <div className="card">
        {slider("km", "Trip distance", 20, 1200, 5, `${v.km} km`)}
        {slider("economy", "Fuel economy", 5, 60, 1, `${v.economy} km/L`)}
        {slider("have", "Fuel in tank", 0, 50, 1, `${v.have} L`)}
        {slider("price", "Price", 60, 150, 1, `₹${v.price}/L`)}
      </div>
      <div className="card tankcard">
        <div>
          <Tank width={190} height={247} level={plan.leave / 50} reserve={3 / 50} low={plan.stops > 0} />
          <p style={{ fontWeight: 800, marginTop: 12 }}>
            {plan.stops ? `Full tank plus ${plan.stops} fuel stop${plan.stops > 1 ? "s" : ""}` : `Leave with ${plan.leave.toFixed(1)} L of 50 L`}
          </p>
        </div>
      </div>
      <div className="card">
        <div className="bigstat"><span>Fuel to buy</span><b style={{ color: "var(--brand)" }}><Roll text={`${plan.buy.toFixed(1)} L`} /></b></div>
        <div className="bigstat"><span>To pay</span><b><Roll text={`₹${Math.round(plan.buy * v.price).toLocaleString("en-IN")}`} /></b></div>
        <div className="bigstat"><span>Range before reserve</span><b style={{ color: "var(--warn)" }}><Roll text={`${Math.round(plan.reach)} km`} /></b></div>
      </div>
    </div>
  );
}

const steps = [
  ["Choose the route", "Search a place, paste coordinates or drop a pin on the map."],
  ["Describe your tank", "Economy, fuel on board and pump price. Add reserve and idling if you like."],
  ["Watch the drive", "Play the trip in 3D and see fuel drop, reserve points and fuel stops."],
];

export default function Home({ onPlan, onOpen }) {
  const page = useRef(null);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("in");
      observer.unobserve(entry.target);
    }), { threshold: 0.15 });
    page.current.querySelectorAll(".reveal").forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  return (
    <main ref={page}>
      <Hero onPlan={onPlan} />
      <section className="band">
        <div className="wrap">
          <div className="reveal"><h2>Try your numbers</h2><p className="lead">Drag the sliders. The tank and the bill change as you move them.</p></div>
          <Lab />
        </div>
      </section>
      <section className="band" style={{ background: "var(--soft)" }}>
        <div className="wrap">
          <div className="reveal"><h2>From route to answer in three steps</h2></div>
          <div className="steps">
            {steps.map(([title, text]) => <article className="card reveal" key={title}><h3>{title}</h3><p>{text}</p></article>)}
          </div>
        </div>
      </section>
      <Info />
      <section className="band">
        <div className="wrap">
          <div className="cta reveal">
            <h2>Check the tank before the next drive</h2>
            <button type="button" className="btn" onClick={onOpen}>Open the trip planner</button>
            <div className="road" aria-hidden="true" />
          </div>
        </div>
      </section>
      <footer>
        <div className="wrap">
          FuelRoute gives estimates; traffic, load and driving style change real use. Routing by <a href="https://project-osrm.org/">OSRM</a> or <a href="https://www.tomtom.com/">TomTom</a>, place
          search by <a href="https://photon.komoot.io/">Photon</a>, maps by <a href="https://openfreemap.org/">OpenFreeMap</a> with OpenStreetMap data.
        </div>
      </footer>
    </main>
  );
}
