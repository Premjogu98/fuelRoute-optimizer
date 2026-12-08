// Home page sections that explain the project. Every statement here describes what the code does.
const sum = [
  ["Trip uses", "distance ÷ economy, plus idling", "36.1 L"],
  ["Keep as reserve", "what you want left on arrival", "+ 3.0 L"],
  ["Already in the tank", "what you start with", "− 12.0 L"],
];

const markers = [
  ["a", "A", "Start", "Searched, typed, or pinned on the map."],
  ["b", "B", "Destination", "Swap the two ends with one button."],
  ["r", "R", "Reserve point", "How far you get on the fuel you have now, before reaching reserve."],
  ["f", "1", "Fuel stop", "Appears when one tank is not enough. It marks a distance, not a petrol station."],
];

const flow = [
  ["Your browser", "React and MapLibre GL JS draw the form, the map and the drive. Fuel figures update here as you type."],
  ["Go server", "Serves the compressed app and passes trip requests to the backend."],
  ["Go backend", "Checks every input, asks the router, and works out fuel and cost. Written with the standard library."],
  ["Router", "TomTom returns the road line, distance and time with current traffic. Without a TomTom key, OSRM does it without traffic."],
];

const questions = [
  ["Does FuelRoute find petrol stations?", "With a TomTom key, yes: after calculating, search for stations close to your road, before each point where fuel runs low. Check opening hours yourself."],
  ["Are the fuel prices live?", "No. The filled-in price is a sample. Type the price at your local pump to get a useful cost."],
  ["What is the arrival reserve?", "Fuel you want left when you get there, as a margin for detours and queues. The trip is planned so you do not go below it."],
  ["Why is my real use different?", "Traffic, load, hills, air conditioning and driving style all change fuel economy. Use the figure you actually get, not the brochure one."],
  ["Where does my trip data go?", "Coordinates go through the FuelRoute server to the routing service, and the server keeps recent routes in memory for a short time. Place names you type are sent from your browser to Photon, and map tiles load from OpenFreeMap."],
  ["Which countries work?", "Routes and place search work worldwide. Currency and typical values are set up for India and the United States."],
];

export default function Info() {
  return (
    <>
      <section className="band">
        <div className="wrap split">
          <div className="reveal">
            <h2>How the number is worked out</h2>
            <p className="lead">Three figures decide what you need to buy. This is the Mumbai to Goa example: 541 km at 15 km/L.</p>
          </div>
          <dl className="card sum stagger reveal">
            {sum.map(([name, note, value]) => (
              <div key={name}><dt>{name}<small>{note}</small></dt><dd>{value}</dd></div>
            ))}
            <div className="total"><dt>Fuel to buy<small>rounded to one decimal</small></dt><dd>27.1 L</dd></div>
          </dl>
        </div>
      </section>

      <section className="band soft">
        <div className="wrap">
          <div className="reveal"><h2>Reading the map</h2></div>
          <ul className="legend stagger reveal">
            {markers.map(([kind, mark, name, text]) => (
              <li className="card" key={name}>
                <span className={`pin ${kind}`} aria-hidden="true">{mark}</span>
                <div><h3>{name}</h3><p>{text}</p></div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="band">
        <div className="wrap">
          <div className="reveal"><h2>What happens when you press Calculate</h2></div>
          <ol className="flow stagger reveal">
            {flow.map(([name, text]) => <li key={name}><h3>{name}</h3><p>{text}</p></li>)}
          </ol>
        </div>
      </section>

      <section className="band soft">
        <div className="wrap faq">
          <div className="reveal"><h2>Questions</h2></div>
          <div className="reveal">
            {questions.map(([question, answer]) => (
              <details name="faq" key={question}><summary>{question}</summary><p>{answer}</p></details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
