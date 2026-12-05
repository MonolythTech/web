/* monolythtech.com
   The hero is a synthetic spectrum: a waterfall rising out of one trace.
   Everything here is generated in the browser. No data leaves or arrives. */

(() => {
  "use strict";

  // ---------- Top bar, year, clock ----------

  const topbar = document.querySelector(".topbar");
  if (topbar) {
    const onScroll = () => topbar.classList.toggle("is-solid", window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  const yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  const utcEl = document.getElementById("utc");
  if (utcEl) {
    const tick = () => {
      utcEl.textContent = new Date().toISOString().slice(0, 19).replace("T", " ") + " UTC";
    };
    tick();
    setInterval(tick, 1000);
  }

  // ---------- The scope ----------

  const hero = document.querySelector(".hero");
  const fall = document.getElementById("fall");
  const trace = document.getElementById("trace");
  const axis = document.getElementById("axis");
  const cursor = document.getElementById("cursor");
  const readout = document.getElementById("readout");
  if (!hero || !fall || !trace || !fall.getContext) return;

  const F_LO = 70;     // MHz
  const F_HI = 6000;   // MHz
  const LOG_SPAN = Math.log(F_HI / F_LO);
  const pos = (mhz) => Math.log(mhz / F_LO) / LOG_SPAN;         // 0..1 across the hero
  const freqAt = (x) => F_LO * Math.exp(x * LOG_SPAN);          // inverse
  const DB_FLOOR = -112;
  const DB_SPAN = 84;
  const TICK_MS = 70;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Colour ramp: void, warm dark, brass, gold, bone.
  const STOPS = [
    [0.0, 5, 5, 5],
    [0.22, 20, 17, 13],
    [0.45, 66, 51, 27],
    [0.72, 196, 152, 82],
    [1.0, 240, 233, 216],
  ];
  const LUT = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let k = 0;
    while (k < STOPS.length - 2 && v > STOPS[k + 1][0]) k++;
    const a = STOPS[k];
    const b = STOPS[k + 1];
    const t = Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0])));
    for (let c = 0; c < 3; c++) LUT[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t;
  }

  // Emitters. c = centre (0..1), w = width (0..1), a = strength, flat = flat-topped,
  // duty = [on, off] row counts for intermittent ones.
  const emitters = [];
  const add = (mhz, w, a, o = {}) => emitters.push({ c: pos(mhz), w, a, on: true, until: 0, ...o });

  [89.3, 93.1, 96.5, 99.7, 102.9, 105.3, 107.1].forEach((f, i) => add(f, 0.0011, 0.3 + (i % 3) * 0.09));
  add(162.5, 0.0009, 0.34, { duty: [60, 220] });
  add(462.6, 0.0011, 0.52, { duty: [26, 150] });
  add(467.7, 0.0011, 0.4, { duty: [18, 260] });
  add(751, 0.011, 0.2, { flat: true });
  add(881, 0.013, 0.24, { flat: true });
  add(1575.4, 0.004, 0.05, { flat: true });
  add(1960, 0.014, 0.21, { flat: true });
  add(2412, 0.0075, 0.3, { flat: true, duty: [8, 22] });
  add(2437, 0.0075, 0.36, { flat: true, duty: [14, 16] });
  add(2462, 0.0075, 0.26, { flat: true, duty: [6, 40] });
  add(3550, 0.012, 0.15, { flat: true });
  add(5180, 0.01, 0.22, { flat: true, duty: [10, 30] });
  add(5800, 0.0035, 0.42, { duty: [40, 320] });
  // Frequency hopper around 915 MHz.
  const hopper = { lo: pos(903), hi: pos(927), w: 0.0012, a: 0.4, c: pos(915), left: 0 };
  // The ghost: faint, slow, never quite where it was. It sits in otherwise quiet spectrum.
  const ghost = { lo: pos(1080), hi: pos(1420), w: 0.0016, a: 0.17, x: 0, p: 0 };

  let W = 0;
  let H = 0;
  let fctx = null;
  let tctx = null;
  let rowImg = null;
  let row = null;      // current row, 0..1
  let ema = null;      // smoothed trace
  let n = 0;           // row counter
  let tw = 0;
  let th = 0;
  let dpr = 1;

  const gauss = () => {
    // Cheap near-normal noise.
    return (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 0.7;
  };

  const stamp = (c, w, a, flat) => {
    const reach = flat ? w * 1.9 : w * 4;
    const x0 = Math.max(0, Math.floor((c - reach) * W));
    const x1 = Math.min(W - 1, Math.ceil((c + reach) * W));
    for (let x = x0; x <= x1; x++) {
      const d = (x / W - c) / w;
      const g = flat ? 1 / (1 + Math.pow(d, 8)) : Math.exp(-0.5 * d * d);
      row[x] += a * g * (0.82 + Math.random() * 0.36);
    }
  };

  const nextRow = () => {
    n++;
    for (let x = 0; x < W; x++) row[x] = 0.105 + gauss() * 0.045;

    for (const e of emitters) {
      if (e.duty && n >= e.until) {
        e.on = !e.on;
        const span = e.on ? e.duty[0] : e.duty[1];
        e.until = n + Math.max(2, Math.round(span * (0.4 + Math.random() * 1.2)));
      }
      if (e.on) stamp(e.c, e.w, e.a, e.flat);
    }

    if (hopper.left-- <= 0) {
      hopper.c = hopper.lo + Math.random() * (hopper.hi - hopper.lo);
      hopper.left = 3 + Math.floor(Math.random() * 5);
    }
    stamp(hopper.c, hopper.w, hopper.a, false);

    const presence = Math.max(0, Math.sin(n / 190) * 0.75 + Math.sin(n / 53) * 0.45);
    ghost.p = Math.min(1, presence);
    if (presence > 0.02) {
      const drift = 0.5 + 0.42 * Math.sin(n / 310) + 0.08 * Math.sin(n / 23);
      ghost.x = ghost.lo + drift * (ghost.hi - ghost.lo);
      stamp(ghost.x, ghost.w, ghost.a * ghost.p, false);
    }

    const px = rowImg.data;
    for (let x = 0; x < W; x++) {
      const v = row[x] < 0 ? 0 : row[x] > 1 ? 1 : row[x];
      ema[x] += (v - ema[x]) * 0.28;
      const i = (v * 255) | 0;
      px[x * 4] = LUT[i * 3];
      px[x * 4 + 1] = LUT[i * 3 + 1];
      px[x * 4 + 2] = LUT[i * 3 + 2];
      px[x * 4 + 3] = 255;
    }
  };

  const pushRow = () => {
    nextRow();
    fctx.drawImage(fall, 0, -1);          // history rises
    fctx.putImageData(rowImg, 0, H - 1);  // newest at the bottom, on the trace
  };

  const drawTrace = () => {
    tctx.clearRect(0, 0, tw, th);
    const y = (v) => th - 2 - Math.min(1, Math.max(0, (v - 0.06) * 1.55)) * (th - 6);
    tctx.beginPath();
    tctx.moveTo(0, y(ema[0]));
    for (let x = 1; x < W; x++) tctx.lineTo((x / (W - 1)) * tw, y(ema[x]));
    tctx.lineWidth = dpr;
    tctx.lineJoin = "round";
    tctx.strokeStyle = "rgba(235, 230, 218, 0.82)";
    tctx.stroke();
    tctx.lineTo(tw, th);
    tctx.lineTo(0, th);
    tctx.closePath();
    const fill = tctx.createLinearGradient(0, 0, 0, th);
    fill.addColorStop(0, "rgba(216, 171, 95, 0.16)");
    fill.addColorStop(1, "rgba(216, 171, 95, 0)");
    tctx.fillStyle = fill;
    tctx.fill();
  };

  const build = () => {
    const fr = fall.getBoundingClientRect();
    const tr = trace.getBoundingClientRect();
    if (fr.width < 2 || fr.height < 2) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);

    W = Math.min(960, Math.max(160, Math.round(fr.width / 2)));
    H = Math.max(60, Math.round(fr.height / 2));
    fall.width = W;
    fall.height = H;
    fctx = fall.getContext("2d");
    fctx.imageSmoothingEnabled = false;
    fctx.fillStyle = "#050505";
    fctx.fillRect(0, 0, W, H);

    tw = Math.round(tr.width * dpr);
    th = Math.round(tr.height * dpr);
    trace.width = tw;
    trace.height = th;
    tctx = trace.getContext("2d");

    rowImg = fctx.createImageData(W, 1);
    row = new Float32Array(W);
    ema = new Float32Array(W).fill(0.1);

    // Fill the whole history before the first paint, so the page is complete at rest.
    for (let i = 0; i < H; i++) pushRow();
    drawTrace();
  };

  // Frequency axis, log scale, real values.
  if (axis) {
    const ticks = [100, 200, 400, 700, 1000, 2000, 3000, 5000];
    axis.innerHTML = ticks
      .map((f) => {
        const text = f >= 1000 ? `${f / 1000} GHz` : `${f} MHz`;
        return `<li style="left:${(pos(f) * 100).toFixed(3)}%">${text}</li>`;
      })
      .join("");
  }

  // ---------- Run loop ----------

  let visible = true;
  let last = 0;
  let acc = 0;

  const frame = (now) => {
    requestAnimationFrame(frame);
    if (!visible || document.hidden || !fctx) {
      last = now;
      return;
    }
    acc += Math.min(250, now - last);
    last = now;
    let dirty = false;
    while (acc >= TICK_MS) {
      pushRow();
      acc -= TICK_MS;
      dirty = true;
    }
    if (dirty) {
      drawTrace();
      if (pointerX >= 0) updateReadout();
    }
  };

  // ---------- Pointer readout ----------

  let pointerX = -1;

  const updateReadout = () => {
    if (!cursor || !readout || !ema) return;
    const w = hero.clientWidth;
    const x = pointerX / w;
    const f = freqAt(x);
    const v = ema[Math.min(W - 1, Math.max(0, Math.round(x * (W - 1))))];
    const db = DB_FLOOR + v * DB_SPAN;
    const ftxt = f >= 1000 ? `${(f / 1000).toFixed(4)} GHz` : `${f.toFixed(3)} MHz`;
    // The one emitter nobody put there. Find it and the readout says so.
    const hot = ghost.p > 0.3 && Math.abs(x - ghost.x) < 0.012;
    readout.textContent = `${ftxt}  ${db.toFixed(1)} dBm${hot ? "  unidentified" : ""}`;
    cursor.classList.toggle("is-hot", hot);
    cursor.style.transform = `translateX(${pointerX}px)`;
    cursor.classList.toggle("is-flipped", pointerX > w - 230);
  };

  if (cursor) {
    let hideTimer = 0;
    const hide = () => {
      pointerX = -1;
      cursor.classList.remove("is-on");
    };
    const show = (e) => {
      const r = hero.getBoundingClientRect();
      pointerX = Math.min(r.width - 1, Math.max(0, e.clientX - r.left));
      cursor.classList.add("is-on");
      updateReadout();
      clearTimeout(hideTimer);
      // A finger has no hover: leave the reading up for a moment after a tap or drag.
      if (e.pointerType !== "mouse") hideTimer = setTimeout(hide, 3200);
    };
    hero.addEventListener("pointerdown", show);
    hero.addEventListener("pointermove", show);
    hero.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse") hide();
    });
  }

  // ---------- Start ----------

  build();

  let resizeTimer = 0;
  let lastWidth = window.innerWidth;
  window.addEventListener("resize", () => {
    // Mobile browsers fire resize when the address bar hides; only rebuild on width change.
    if (window.innerWidth === lastWidth && fctx) return;
    lastWidth = window.innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(build, 160);
  });

  if (!reduced) {
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((entries) => {
        visible = entries[0].isIntersecting;
      }).observe(hero);
    }
    requestAnimationFrame((t) => {
      last = t;
      requestAnimationFrame(frame);
    });
  }
})();


/* ---------- Background drawing for section 02 ----------
   It sits behind the section's text and only runs while that section is on screen.
   Sections 01 and 03 are plain black on purpose. */
(() => {
  "use strict";
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const BONE = "235, 230, 218";
  const GOLD = "216, 171, 95";
  const TAU = 6.2832;

  const mount = (hostId, canvasId, make) => {
    const host = document.getElementById(hostId);
    const c = document.getElementById(canvasId);
    if (!host || !c || !c.getContext) return;
    const S = { w: 0, h: 0, dpr: 1, ctx: c.getContext("2d") };
    const scene = make(S);
    const size = () => {
      const r = host.getBoundingClientRect();
      S.dpr = Math.min(2, window.devicePixelRatio || 1);
      S.w = r.width; S.h = r.height;
      c.width = Math.round(S.w * S.dpr); c.height = Math.round(S.h * S.dpr);
      scene.init();
    };
    const paint = () => {
      S.ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
      S.ctx.clearRect(0, 0, S.w, S.h);
      S.ctx.lineWidth = 1;
      scene.draw();
    };
    size(); paint();
    let lw = window.innerWidth;
    window.addEventListener("resize", () => {
      if (window.innerWidth === lw) return;
      lw = window.innerWidth; size(); paint();
    });
    if (reduced) return;
    let visible = false, last = 0;
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((e) => { visible = e[0].isIntersecting; }).observe(host);
    } else visible = true;
    const frame = (now) => {
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!visible || document.hidden) return;
      scene.step(dt); paint();
    };
    requestAnimationFrame((n) => { last = n; requestAnimationFrame(frame); });
  };

  /* 02 Work: terrain, drawn as ridgelines, sliding slowly past as if seen from the air. */
  mount("work", "bg-work", (S) => {
    const ctx = S.ctx;
    let z = 0;
    const land = (x, k) => {
      const v = Math.sin(x * 1.1 + k * 0.9) * 0.55 + Math.sin(x * 2.7 - k * 0.6 + 1.7) * 0.3 +
                Math.sin(x * 5.3 + k * 1.9 + 0.4) * 0.15;
      const r = v * 0.5 + 0.5;
      return r * r * r;
    };
    return {
      init() {},
      step(dt) { z += dt * 0.22; },
      draw() {
        const x0 = 0, x1 = S.w;
        const gap = 14, top = 30, amp = 110;
        const rows = Math.max(12, Math.ceil((S.h - top) / gap) + 2);
        const n = Math.round(Math.min(320, Math.max(90, S.w / 6)));
        const narrow = S.w < 820;
        // Same terrain scale at any width, but a phone still gets a few hills across it.
        const span = Math.max(S.w / 230, 3.4);
        const lift = narrow ? 1.9 : 1;               // phones need the lines brighter to read at all
        const shift = z % 1;
        for (let r = 0; r < rows; r++) {
          const row = r + shift;                     // rows slide toward the viewer
          const k = Math.floor(z) - r;               // each ridge keeps its own shape as it moves
          const y = top + row * gap;
          const near = row / rows;
          const edge = Math.min(1, row / 3) * Math.min(1, (rows - row) / 4);
          ctx.beginPath();
          for (let i = 0; i <= n; i++) {
            const f = i / n, x = x0 + (x1 - x0) * f;
            const yy = y - land(f * span, k * 0.42) * amp * (0.45 + near * 0.55);
            if (i) ctx.lineTo(x, yy); else ctx.moveTo(x, yy);
          }
          ctx.strokeStyle = `rgba(${BONE}, ${(0.045 + near * 0.085) * edge * lift})`;
          ctx.stroke();
          ctx.lineTo(x1, y + 40); ctx.lineTo(x0, y + 40); ctx.closePath();
          ctx.fillStyle = "#050505"; ctx.fill();     // nearer ridges hide the ones behind
        }
      },
    };
  });
})();

/* ---------- 04: the flock ----------
   Flights crossing behind the Contact section. They give the pointer a wide berth. */
(() => {
  "use strict";
  const c = document.getElementById("flock");
  const host = document.getElementById("contact");
  if (!c || !host || !c.getContext) return;
  const ctx = c.getContext("2d");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let w = 0, h = 0, dpr = 1, visible = false, last = 0;
  let px = -9999, py = -9999;
  let boids = [];

  const size = () => {
    const r = host.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = r.width; h = r.height;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    // A few flights, each a tight group, rather than a scatter.
    const flights = w < 620 ? 3 : 4;
    boids = [];
    for (let f = 0; f < flights; f++) {
      const fx = Math.random() * w, fy = h * (0.12 + (0.76 * (f + Math.random() * 0.6)) / flights);
      for (let i = 0; i < 9; i++) {
        boids.push({
          x: fx + (Math.random() - 0.5) * 90, y: fy + (Math.random() - 0.5) * 70,
          vx: 30 + Math.random() * 8, vy: (Math.random() - 0.5) * 6, hot: 0,
        });
      }
    }
  };

  const step = (dt) => {
    for (const b of boids) {
      let cx = 0, cy = 0, ax = 0, ay = 0, sxp = 0, syp = 0, k = 0;
      for (const o of boids) {
        if (o === b) continue;
        const dx = o.x - b.x, dy = o.y - b.y, d2 = dx * dx + dy * dy;
        if (d2 > 150 * 150) continue;
        k++; cx += dx; cy += dy; ax += o.vx; ay += o.vy;
        if (d2 < 24 * 24) { sxp -= dx; syp -= dy; }
      }
      if (k) {
        b.vx += (cx / k) * 0.03 * dt * 60 + (ax / k - b.vx) * 0.05 + sxp * 0.05;
        b.vy += (cy / k) * 0.03 * dt * 60 + (ay / k - b.vy) * 0.05 + syp * 0.05;
      }
      const dx = b.x - px, dy = b.y - py, d = Math.hypot(dx, dy);
      if (d < 130) {
        const f = (1 - d / 130) * 9;
        b.vx += (dx / (d || 1)) * f; b.vy += (dy / (d || 1)) * f;
        b.hot = 1;
      }
      b.hot = Math.max(0, b.hot - dt * 0.8);
      b.vx += (34 - b.vx) * 0.01;                 // prevailing heading: left to right
      b.vy *= 0.992;
      const sp = Math.hypot(b.vx, b.vy), max = 78, min = 22;
      if (sp > max) { b.vx *= max / sp; b.vy *= max / sp; }
      if (sp < min) { b.vx *= min / sp; b.vy *= min / sp; }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x > w + 12) b.x = -12;
      if (b.x < -12) b.x = w + 12;
      if (b.y > h + 12) b.y = -12;
      if (b.y < -12) b.y = h + 12;
    }
  };

  const draw = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 1;
    for (const b of boids) {
      const a = Math.atan2(b.vy, b.vx), s = 7;
      ctx.strokeStyle = b.hot > 0.05
        ? `rgba(216, 171, 95, ${0.3 + b.hot * 0.6})`
        : "rgba(235, 230, 218, 0.34)";
      ctx.beginPath();
      ctx.moveTo(b.x - Math.cos(a - 0.5) * s, b.y - Math.sin(a - 0.5) * s);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x - Math.cos(a + 0.5) * s, b.y - Math.sin(a + 0.5) * s);
      ctx.stroke();
    }
  };

  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!visible || document.hidden) return;
    step(dt); draw();
  };

  size();
  for (let i = 0; i < 240; i++) step(0.05);
  draw();

  let lw = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === lw) return;
    lw = window.innerWidth; size(); draw();
  });
  if (reduced) return;
  host.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const r = host.getBoundingClientRect();
    px = e.clientX - r.left; py = e.clientY - r.top;
  });
  host.addEventListener("pointerleave", () => { px = py = -9999; });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((e) => { visible = e[0].isIntersecting; }).observe(host);
  } else visible = true;
  requestAnimationFrame((n) => { last = n; requestAnimationFrame(frame); });
})();

/* ---------- For whoever opened the console ---------- */
(() => {
  const mono = "font-family: ui-monospace, Menlo, monospace;";
  console.log(
    "%cMONOLYTH%c\nYou checked what was underneath. Good instinct.\nEngineers and suppliers: contact@monolythtech.com",
    mono + "font-size: 18px; letter-spacing: 0.3em; color: #d8ab5f;",
    mono + "font-size: 12px; color: #948d7f;"
  );
})();
