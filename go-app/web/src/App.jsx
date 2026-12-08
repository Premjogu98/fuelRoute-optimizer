import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Home from "./Home.jsx";
import Planner from "./Planner.jsx";
import { Drive, driveTime, Intro, introTime } from "./Transitions.jsx";
import { Logo, reducedMotion } from "./ui.jsx";

const views = [["home", "Home"], ["planner", "Trip planner"]];
const current = () => (/^#planner(\?|$)/.test(location.hash) ? "planner" : "home");

export default function App() {
  const [view, setView] = useState(current);
  // The planner stays mounted once opened, so a trip survives a visit to the home page.
  const [opened, setOpened] = useState(view === "planner");
  // A trip typed on the home page, waiting for the planner to run it.
  const [quick, setQuick] = useState(null);
  // The intro plays once, only when arriving on the landing page.
  const [intro, setIntro] = useState(() => (current() === "home" ? "playing" : "done"));
  // Where the car is driving to, while a page change is under way.
  const [driving, setDriving] = useState(null);
  const timer = useRef(null);
  const tabs = useRef(null);
  const ink = useRef(null);

  useEffect(() => {
    const change = () => setView(current());
    addEventListener("hashchange", change);
    return () => removeEventListener("hashchange", change);
  }, []);

  useEffect(() => {
    if (view === "planner") setOpened(true);
    scrollTo({ top: 0, behavior: "instant" });
  }, [view]);

  useLayoutEffect(() => {
    const move = () => {
      const button = tabs.current.querySelector("[aria-current=page]");
      const left = button.offsetLeft - 4;
      ink.current.style.clipPath = `inset(0 ${ink.current.offsetWidth - left - button.offsetWidth}px 0 ${left}px round 10px)`;
    };
    move();
    document.fonts.ready.then(move);
    addEventListener("resize", move);
    return () => removeEventListener("resize", move);
  }, [view]);

  useEffect(() => {
    if (intro === "done") return;
    const wait = setTimeout(() => setIntro(intro === "playing" ? "leaving" : "done"), intro === "playing" ? introTime() : 300);
    return () => clearTimeout(wait);
  }, [intro]);

  useEffect(() => () => clearTimeout(timer.current), []);

  // Drive across the screen, then change page.
  function go(next, arrive) {
    if (driving || next === view) return;
    const move = () => {
      setDriving(null);
      arrive?.();
      location.hash = next;
    };
    if (reducedMotion()) return move();
    setDriving(next);
    timer.current = setTimeout(move, driveTime);
  }

  return (
    <>
      {intro !== "done" && <Intro done={intro === "leaving"} />}
      {driving && <Drive label={driving === "planner" ? "Heading to the trip planner" : "Heading home"} />}
      <div className={intro === "playing" ? "waiting" : undefined} inert={intro === "playing" || Boolean(driving)}>
      <header className="top">
        <a className="logo" href="#home" onClick={(e) => { e.preventDefault(); go("home"); }}><Logo /><span>FuelRoute</span></a>
        <nav className="tabs" aria-label="Views" ref={tabs}>
          <div>
            {views.map(([key, label]) => (
              <button key={key} type="button" aria-current={view === key ? "page" : undefined} onClick={() => go(key)}>
                {label}
              </button>
            ))}
          </div>
          <div className="ink" aria-hidden="true" ref={ink}>{views.map(([key, label]) => <span key={key}>{label}</span>)}</div>
        </nav>
      </header>
      {view === "home" && <Home onPlan={(trip) => go("planner", () => setQuick(trip))} onOpen={() => go("planner")} />}
      {opened && <Planner hidden={view !== "planner"} quick={quick} onQuickDone={() => setQuick(null)} />}
      </div>
    </>
  );
}
