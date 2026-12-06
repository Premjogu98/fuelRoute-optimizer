(() => {
  const canvas = document.querySelector("#road-motion");
  const toggle = document.querySelector("#motion-toggle");
  const context = canvas.getContext("2d");
  const backdrop = document.createElement("canvas");
  const landscape = backdrop.getContext("2d");
  if (!context || !landscape) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let playing = !reducedMotion.matches;
  let visible = false;
  let width = 0;
  let height = 0;
  let scale = 1;
  let frame = 0;
  let lastTime;
  let paintTime;
  let elapsed = 0;

  function position(t) {
    return [width * (-.13 + 1.26 * t), height * (.73 - .29 * Math.sin(Math.PI * (2.05 * t - .18)) - .26 * t)];
  }

  function strokeRoad(brush, color, size, dashes = []) {
    brush.beginPath();
    brush.moveTo(...position(0));
    for (let i = 1; i <= 100; i++) brush.lineTo(...position(i / 100));
    brush.strokeStyle = color;
    brush.lineWidth = size;
    brush.setLineDash(dashes);
    brush.stroke();
    brush.setLineDash([]);
  }

  function drawBackdrop() {
    landscape.setTransform(scale, 0, 0, scale, 0, 0);
    const field = landscape.createLinearGradient(0, 0, width, height);
    field.addColorStop(0, "#0a382f");
    field.addColorStop(1, "#236e56");
    landscape.fillStyle = field;
    landscape.fillRect(0, 0, width, height);
    for (let i = 0; i < 15; i++) {
      const depth = i / 14;
      landscape.beginPath();
      for (let x = 0; x <= width + 16; x += 16) {
        const t = x / Math.max(width, 1);
        const y = height * (depth + .09 * Math.sin(t * 8 + i * .18) + .035 * Math.sin(t * 18 - depth * 4));
        if (x === 0) landscape.moveTo(x, y);
        else landscape.lineTo(x, y);
      }
      landscape.strokeStyle = i % 3 === 0 ? "#b3eac02c" : "#91caa519";
      landscape.lineWidth = 1;
      landscape.stroke();
    }

    const roadWidth = width < 500 ? 34 : 49;
    strokeRoad(landscape, "#071e1b46", roadWidth + 16);
    strokeRoad(landscape, "#9dc7a880", roadWidth + 2);
    strokeRoad(landscape, "#263c3a", roadWidth);
    strokeRoad(landscape, "#dbd5a9bd", 1.35, [7, 8]);
  }

  function vehicle(t, backwards, bike) {
    const [x, y] = position(t);
    const [aheadX, aheadY] = position(t + .002);
    const heading = Math.atan2(aheadY - y, aheadX - x);
    const lane = (width < 500 ? 8 : 12) * (backwards ? -1 : 1);
    context.save();
    context.translate(x - Math.sin(heading) * lane, y + Math.cos(heading) * lane);
    context.rotate(heading + (backwards ? Math.PI : 0));
    context.fillStyle = "#061c19aa";
    context.beginPath();
    context.ellipse(-1, 2, bike ? 11 : 17, bike ? 4 : 7, 0, 0, 7);
    context.fill();

    context.fillStyle = bike ? "#192727" : "#e1f1d7";
    context.beginPath();
    context.roundRect(bike ? -11 : -15, bike ? -3 : -6, bike ? 22 : 30, bike ? 6 : 12, bike ? 3 : 4);
    context.fill();
    context.fillStyle = bike ? "#ffc470" : "#196252";
    context.fillRect(bike ? -5 : -8, bike ? -3 : -4, bike ? 10 : 16, bike ? 6 : 8);
    context.fillStyle = "#ffedae";
    context.fillRect(bike ? 9 : 12, -2, 2, 2);
    context.fillStyle = "#f68b70";
    context.fillRect(bike ? -10 : -14, -2, 2, 2);
    context.restore();
  }

  function draw() {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.drawImage(backdrop, 0, 0);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    vehicle((.79 + elapsed / 8200) % 1, false, false);
    vehicle(1 - ((.34 + elapsed / 6500) % 1), true, true);
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    width = bounds.width;
    height = bounds.height;
    if (!width || !height) return;
    scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = backdrop.width = Math.round(width * scale);
    canvas.height = backdrop.height = Math.round(height * scale);
    drawBackdrop();
    draw();
  }

  function tick(now) {
    elapsed += Math.min(80, now - (lastTime ?? now));
    lastTime = now;
    if (now - (paintTime ?? -Infinity) >= 1000 / 30) {
      draw();
      paintTime = now;
    }
    frame = requestAnimationFrame(tick);
  }

  function update() {
    toggle.textContent = playing ? "Pause animation" : "Play animation";
    if (playing && visible && !document.hidden) {
      if (!frame) frame = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
      lastTime = undefined;
    }
  }

  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    playing = !playing;
    update();
  });
  reducedMotion.addEventListener("change", (event) => {
    playing = !event.matches;
    update();
  });
  document.addEventListener("visibilitychange", update);
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(canvas);
  resize();
  update();
})();
