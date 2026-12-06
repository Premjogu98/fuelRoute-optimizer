// Preview existing driving geometry without changing the route or fuel estimate.
function createRoutePlayback(map) {
  const controls = document.querySelector("#route-preview");
  const button = document.querySelector("#play-route");
  const slider = document.querySelector("#route-progress");
  const vehicle = document.querySelector("#preview-vehicle");
  const previewDuration = 12000;
  let points = [];
  let distances = [];
  let total = 0;
  let marker;
  let frame = 0;
  let elapsed = 0;
  let previousTime;

  function icon() {
    return L.divIcon({
      className: "preview-marker",
      html: vehicle.value === "motorbike" ? "🏍️" : "🚗",
      iconSize: [40, 40],
      iconAnchor: [20, 20],
    });
  }

  function setPosition(fraction) {
    const distance = total * fraction;
    let low = 1;
    let high = distances.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (distances[middle] < distance) low = middle + 1;
      else high = middle;
    }
    const segmentLength = distances[low] - distances[low - 1];
    const offset = segmentLength ? (distance - distances[low - 1]) / segmentLength : 0;
    const [a, b] = [points[low - 1], points[low]];
    const position = [a.lat + (b.lat - a.lat) * offset, a.lng + (b.lng - a.lng) * offset];
    if (!marker) {
      marker = L.marker(position, { icon: icon(), interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map);
    } else {
      marker.setLatLng(position);
    }
    slider.value = Math.round(fraction * 100);
  }

  function pause() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    previousTime = undefined;
    button.textContent = elapsed >= previewDuration ? "Replay route" : elapsed > 0 ? "Resume route" : "Play route";
  }

  function tick(now) {
    elapsed = Math.min(previewDuration, elapsed + Math.min(100, now - (previousTime ?? now)));
    previousTime = now;
    setPosition(elapsed / previewDuration);
    if (elapsed === previewDuration) pause();
    else frame = requestAnimationFrame(tick);
  }

  button.addEventListener("click", () => {
    if (frame) return pause();
    if (elapsed >= previewDuration) elapsed = 0;
    button.textContent = "Pause route";
    frame = requestAnimationFrame(tick);
  });

  slider.addEventListener("input", () => {
    const fraction = Number(slider.value) / 100;
    elapsed = fraction * previewDuration;
    pause();
    setPosition(fraction);
  });
  vehicle.addEventListener("change", () => marker?.setIcon(icon()));

  function setRoute(geometry) {
    elapsed = 0;
    pause();
    slider.value = 0;
    if (marker) map.removeLayer(marker);
    marker = undefined;
    points = geometry?.type === "LineString" ? geometry.coordinates.map(([lng, lat]) => L.latLng(lat, lng)) : [];
    total = 0;
    distances = [0];
    for (let i = 1; i < points.length; i++) {
      total += map.distance(points[i - 1], points[i]);
      distances.push(total);
    }
    controls.hidden = !(total > 0);
  }

  return { setRoute };
}
