// All positions are in a 400x400 world, scaled to whatever size the square is.
const SIZE = 400;
const GROUND = 280; // y of the platform tops
const EDGE = 100; // screen x of the current platform's right edge
const PIXEL = 2; // size of one sprite pixel
const STICK = 4; // stick thickness

const GROW_SPEED = 260;
const WALK_SPEED = 190;
const SCROLL_TIME = 0.35;
const FALL_TIME = 0.28;
const PERFECT = 4; // how close to the center counts as perfect
const RESTART_DELAY = 400; // ms, so a late press doesn't skip the result

const BODY = [
  "..#######..",
  ".#########.",
  ".######.##.",
  ".######.##.",
  ".#########.",
  ".#########.",
  "###########",
  ".#########.",
  ".#########.",
  "..#######..",
];
const LEGS = {
  stand: ["..##...##..", "..##...##..", "..##...##.."],
  walk: [
    ["..##...##..", "..##.......", "..##......."],
    ["..##...##..", ".......##..", ".......##.."],
  ],
};
const HERO_W = BODY[0].length * PIXEL;
const HERO_H = (BODY.length + 3) * PIXEL;

const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const game = document.getElementById("game");
const messageEl = document.getElementById("message");
const scoreEl = document.getElementById("score");
const bestEl = document.getElementById("best");

// ready -> growing -> tipping -> walking -> scrolling -> ready
//                                       \-> falling -> over
let state;
let time; // seconds spent in the current state
let score;
let best = 0;
let current; // platform the hero is on: { x, w }
let next; // platform to reach
let upcoming; // slides in while scrolling
let stick; // { x, length, angle }, angle 0 = up, 90deg = flat
let hero; // { x, y }, x is the center, y is the feet
let walkTo;
let landed;
let camera;
let scrollFrom;
let overAt = 0;
let frame = 0;
let lastTime = 0;
let colors = {};

try {
  best = Number(localStorage.getItem("stick-hero-best")) || 0;
} catch (e) {}

const pad = (n) => String(n).padStart(5, "0");
const random = (min, max) => min + Math.random() * (max - min);
const right = (platform) => platform.x + platform.w;
const standX = (platform) => right(platform) - HERO_W / 2 - 3;

function platformAfter(previous) {
  // Platforms get narrower as the score climbs
  const widest = Math.max(36, 80 - score * 2);
  const narrowest = Math.max(20, 44 - score);
  const w = Math.round(random(narrowest, widest));
  const gap = Math.round(random(36, SIZE - EDGE - w - 12));
  return { x: right(previous) + gap, w };
}

function setState(name) {
  state = name;
  time = 0;
}

function showScore() {
  scoreEl.textContent = pad(score);
  bestEl.textContent = pad(best);
}

function reset() {
  score = 0;
  current = { x: 0, w: EDGE };
  next = platformAfter(current);
  upcoming = null;
  stick = null;
  hero = { x: standX(current), y: GROUND };
  camera = 0;
  showScore();
  setState("ready");
}

function land() {
  const tip = stick.x + stick.length;
  const perfect = Math.abs(tip - (next.x + next.w / 2)) <= PERFECT;
  score += perfect ? 2 : 1;
  messageEl.textContent = perfect ? "perfect! +2" : "";
  if (score > best) {
    best = score;
    try {
      localStorage.setItem("stick-hero-best", best);
    } catch (e) {}
  }
  showScore();
}

function update(dt) {
  time += dt;

  if (state === "growing") {
    stick.length = Math.min(SIZE, stick.length + GROW_SPEED * dt);
  } else if (state === "tipping") {
    const t = Math.min(1, time / FALL_TIME);
    stick.angle = (t * t * Math.PI) / 2;
    if (t === 1) {
      const tip = stick.x + stick.length;
      landed = tip >= next.x && tip <= right(next);
      // A miss walks to the end of the stick, or just out of view
      walkTo = landed ? standX(next) : Math.min(tip, camera + SIZE + HERO_W);
      if (landed) land();
      setState("walking");
    }
  } else if (state === "walking") {
    hero.x = Math.min(walkTo, hero.x + WALK_SPEED * dt);
    // Walking on the flat stick lifts the hero by its thickness
    const onStick = hero.x > stick.x && hero.x < stick.x + stick.length;
    hero.y = onStick ? GROUND - STICK : GROUND;
    if (hero.x === walkTo) {
      if (landed) {
        scrollFrom = camera;
        upcoming = platformAfter(next);
        setState("scrolling");
      } else {
        setState("falling");
      }
    }
  } else if (state === "scrolling") {
    const t = Math.min(1, time / SCROLL_TIME);
    const eased = 1 - (1 - t) ** 3;
    camera = scrollFrom + (right(next) - EDGE - scrollFrom) * eased;
    upcoming.offset = SIZE * (1 - eased);
    if (t === 1) {
      current = next;
      next = upcoming;
      upcoming = null;
      stick = null;
      hero.y = GROUND;
      setState("ready");
    }
  } else if (state === "falling") {
    hero.y = GROUND + 900 * time * time;
    // A stick that was too short swings down into the gap
    if (stick.x + stick.length < next.x) {
      stick.angle = Math.min(Math.PI, Math.PI / 2 + 40 * time * time);
    }
    if (hero.y > SIZE + HERO_H) {
      messageEl.textContent = "GAME OVER\npress to retry";
      overAt = performance.now();
      setState("over");
    }
  }
}

function drawPlatform(platform, target) {
  const x = platform.x + (platform.offset || 0);
  ctx.fillStyle = colors.text;
  ctx.fillRect(x, GROUND, platform.w, SIZE - GROUND);
  if (target) {
    ctx.fillStyle = colors.accent;
    ctx.fillRect(x + platform.w / 2 - PERFECT, GROUND, PERFECT * 2, 4);
  }
}

function drawHero() {
  let legs = LEGS.stand;
  if (state === "walking") legs = LEGS.walk[Math.floor(time * 10) % 2];
  ctx.fillStyle = colors.text;
  const left = Math.round(hero.x - HERO_W / 2);
  const top = Math.round(hero.y - HERO_H);
  [...BODY, ...legs].forEach((row, y) => {
    // Draw each run of pixels as one rect so no seams show when scaled
    for (const run of row.matchAll(/#+/g)) {
      ctx.fillRect(left + run.index * PIXEL, top + y * PIXEL, run[0].length * PIXEL, PIXEL + 0.3);
    }
  });
}

function draw() {
  const scale = canvas.width / SIZE;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.translate(-camera, 0);

  drawPlatform(current, false);
  drawPlatform(next, state !== "scrolling");
  if (upcoming) drawPlatform(upcoming, true);

  if (stick) {
    ctx.save();
    ctx.translate(stick.x, GROUND);
    ctx.rotate(stick.angle);
    ctx.fillStyle = colors.accent;
    ctx.fillRect(-STICK, -stick.length, STICK, stick.length);
    ctx.restore();
  }

  drawHero();
}

function loop(now) {
  // Cap the step so a slow frame can't skip ahead
  update(Math.min(0.05, (now - lastTime) / 1000));
  lastTime = now;
  draw();
  // Nothing moves while waiting for input, so stop drawing
  frame = state === "ready" || state === "over" ? 0 : requestAnimationFrame(loop);
}

function press() {
  if (state === "over") {
    if (performance.now() - overAt < RESTART_DELAY) return;
    messageEl.textContent = "";
    reset();
    draw();
  } else if (state === "ready") {
    messageEl.textContent = "";
    stick = { x: right(current), length: 0, angle: 0 };
    setState("growing");
    if (!frame) {
      lastTime = performance.now();
      frame = requestAnimationFrame(loop);
    }
  }
}

function release() {
  if (state === "growing") setState("tipping");
}

// ==========================================================================
// Input: mouse, touch, or space / up arrow
// ==========================================================================
const isPlayKey = (event) => event.code === "Space" || event.code === "ArrowUp";

game.addEventListener("pointerdown", (event) => {
  if (event.button === 0 && event.isPrimary) press();
});
game.addEventListener("contextmenu", (event) => event.preventDefault());
window.addEventListener("pointerup", release);
window.addEventListener("pointercancel", release);
window.addEventListener("blur", release);

window.addEventListener("keydown", (event) => {
  if (!isPlayKey(event) || event.target.closest?.("button")) return;
  event.preventDefault();
  if (!event.repeat) press();
});
window.addEventListener("keyup", (event) => {
  if (isPlayKey(event)) release();
});

// ==========================================================================
// Theme toggle, remembered in localStorage
// ==========================================================================
const themeToggle = document.getElementById("theme-toggle");
const isDark = () => document.documentElement.getAttribute("data-theme") === "dark";
let lastToggleTime = 0;

function applyTheme(dark) {
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "sepia");
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  const style = getComputedStyle(document.documentElement);
  colors = {
    text: style.getPropertyValue("--text").trim(),
    accent: style.getPropertyValue("--accent").trim(),
  };
  draw();
}

themeToggle.addEventListener("click", (event) => {
  // After a mouse click, give the space bar back to the game
  if (event.detail > 0) themeToggle.blur();

  const now = Date.now();
  if (now - lastToggleTime < 600) return;
  lastToggleTime = now;

  const dark = !isDark();
  try {
    localStorage.setItem("theme", dark ? "dark" : "sepia");
  } catch (e) {}

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!document.startViewTransition || reduce) {
    applyTheme(dark);
    return;
  }

  // Reveal the new theme as a circle expanding from the toggle
  const rect = themeToggle.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(() => applyTheme(dark)).ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 800, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
    );
  });
});

// Keep the canvas sharp at any size or screen density
new ResizeObserver(() => {
  canvas.width = canvas.height = Math.round(canvas.clientWidth * (window.devicePixelRatio || 1));
  draw();
}).observe(canvas);

reset();
applyTheme(isDark());
