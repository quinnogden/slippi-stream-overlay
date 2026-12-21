/**
 * page.js — the showcase's program monitor and desk.
 *
 * The monitor is the wall as the OBS script builds its cameras: black, the
 * Den page, and every channel's scene nested whole over its set's front
 * (geometry.js den.nested), each scene being what OBS stacks there: the
 * pictures in its holes (the game, the cameras, the room), then its page.
 * One page per scene, as OBS's nested scenes are the same sources. The
 * camera OBS is on frames the wall (den.cameras): at rest on a real scene the
 * camera at full zoom is the same picture, and a Move transition is the
 * wall's transform easing from one camera to the next over its duration.
 *
 * Which pictures show follows the stand-in OBS's scene items (showcase.js),
 * so a camera switch lands when the app asks for it, under the page's black.
 * The pictures are the mockups' (pictures/, not in git); a missing one shows
 * as its name.
 */
(function () {
  "use strict";

  const G = window.BairGeometry;
  const $ = (sel) => document.querySelector(sel);
  const socket = io("/showcase");

  function h(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  const place = (el, r) => Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });

  // ── The wall ───────────────────────────────────────────────────────────────

  const PAGES = { gameplay: "gameplay", playerTv: "player-tv", bracket: "bracket", casters: "casters", replay: "replay", soon: "soon" };
  const PIC = { game: "gameplay-clean.jpg", left: "cam-left.webp", right: "cam-right.webp", both: "cams-both.webp", room: "room.webp" };
  const holes = [];   // [{ el, scene, item }]: pictures an OBS scene item turns on and off
  const frames = {};  // channel id → its page's iframe

  /** A picture in a hole at `r`, in the scene's own pixels; on and off with `item` when given. */
  function hole(parent, r, pic, label, item) {
    const el = parent.appendChild(h("div", label.startsWith("Room") ? "hole room" : "hole", label));
    place(el, r);
    if (pic) {
      const img = el.appendChild(h("img"));
      img.alt = "";
      img.src = `/showcase/pictures/${pic}`;
      img.onerror = () => img.remove();
    }
    if (item) holes.push({ el, scene: item[0], item: item[1] });
    return el;
  }

  /** Each scene's holes, under its page, as bair-obs.js lays them out. */
  function holesOf(id, s, scene, src) {
    const at = (r, o) => ({ x: r.x + o.x, y: r.y + o.y, w: r.w, h: r.h });
    switch (id) {
      case "gameplay": {
        hole(s, G.gameplay.game, PIC.game, "Game");
        G.splitCams(G.gameplay.cams).forEach((r, i) => hole(s, r, i ? PIC.right : PIC.left, "Camera", [scene, src.GAMEPLAY_CAMS.singles]));
        G.gameplayDoubles.cams.forEach((c, i) => hole(s, c.glass, i ? PIC.right : PIC.left, "Team camera", [scene, src.GAMEPLAY_CAMS.doubles]));
        break;
      }
      case "playerTv": {
        const views = G.tvViews();
        views.both.forEach((r, i) => hole(s, r, i ? PIC.right : PIC.left, "Camera", [scene, src.PLAYER_TV_CAMS.both]));
        hole(s, views.left[0], PIC.left, "Left camera", [scene, src.PLAYER_TV_CAMS.left]);
        hole(s, views.right[0], PIC.right, "Right camera", [scene, src.PLAYER_TV_CAMS.right]);
        hole(s, G.playerTv.cams.glass, PIC.room, "Room camera", [scene, src.ROOM_CAM]);
        break;
      }
      case "casters": {
        hole(s, G.casters.glass, PIC.both, "Casters' camera");
        hole(s, G.casters.glass, PIC.room, "Room camera", [scene, src.ROOM_CAM]);
        break;
      }
      case "replay": {
        // The clip feed's crops in the glass: the game in the middle, a camera each side.
        const g = G.replay.glass;
        const black = s.appendChild(h("div", "hole"));
        place(black, g);
        black.style.background = "#000";
        hole(s, at(G.replay.game, g), PIC.game, "Game");
        G.replay.cams.forEach((r, i) => hole(s, at(r, g), i ? PIC.right : PIC.left, "Camera"));
        break;
      }
      case "soon": {
        hole(s, G.soon.glass, PIC.game, "Break video", [scene, src.SOON_VIDEO]);
        hole(s, G.soon.glass, PIC.room, "Room camera", [scene, src.ROOM_CAM]);
        break;
      }
    }
  }

  const wall = $(".wall");
  function buildWall({ scenes, sources }) {
    wall.replaceChildren();
    const den = wall.appendChild(h("iframe"));
    den.src = "/o/bair/den";
    frames.den = den;
    // Back to front as the OBS script stacks them: the TVs behind first.
    for (const id of ["bracket", "casters", "replay", "soon", "gameplay", "playerTv"]) {
      const n = G.den.nested[id];
      const nest = wall.appendChild(h("div", "nest"));
      place(nest, n);
      nest.style.background = id === "gameplay" || id === "playerTv" ? "transparent" : "#000";
      const s = nest.appendChild(h("div", "scene"));
      s.style.scale = n.scale;
      holesOf(id, s, scenes.find((x) => x.id === id).scene, sources);
      const f = s.appendChild(h("iframe"));
      f.src = `/o/bair/${PAGES[id]}`;
      frames[id] = f;
    }
  }

  // The room and the break video start off in OBS; everything else on.
  let ROOM_CAM = "", SOON_VIDEO = "";
  const offByDefault = (item) => item === ROOM_CAM || item === SOON_VIDEO;
  function showItems(items) {
    for (const x of holes) {
      const on = items?.[x.scene]?.[x.item];
      x.el.classList.toggle("off", on === undefined ? offByDefault(x.item) : !on);
    }
  }

  // ── The camera ─────────────────────────────────────────────────────────────

  let byScene = {};   // OBS scene name (real or camera) → channel id
  // Move's in-out easings by its own number (move-transition.h), as CSS curves: the app sets
  // quartic for the pull back, quintic for the push in and cubic for the tilt between the stacked
  // sets (lib/bair/channels.js HOPS).
  const EASE = {
    2: "cubic-bezier(0.65, 0, 0.35, 1)",    // cubic, Move's default
    3: "cubic-bezier(0.76, 0, 0.24, 1)",    // quartic
    4: "cubic-bezier(0.83, 0, 0.17, 1)",    // quintic
  };

  function frameOn(scene, ms, easing) {
    const id = byScene[scene];
    if (!id) return;
    const c = G.den.cameras[id];
    wall.style.transition = ms ? `transform ${ms}ms ${EASE[easing] ?? EASE[2]}` : "none";
    wall.style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.scale})`;
    showTab(id);
  }

  // The 1920×1080 stage, fitted to the monitor.
  const monitor = $(".monitor"), stage = $(".stage");
  new ResizeObserver(() => {
    const k = Math.min((monitor.clientWidth - 32) / 1920, (monitor.clientHeight - 32) / 1080);
    stage.style.scale = Math.max(0.1, k);
    stage.style.margin = `${-(1080 * (1 - k)) / 2}px ${-(1920 * (1 - k)) / 2}px`;
  }).observe(monitor);

  // ── The desk ───────────────────────────────────────────────────────────────

  const status = $(".status");
  function say(text, bad = false) {
    status.textContent = text;
    status.classList.toggle("bad", bad);
  }
  let channelState = null, program = "";
  const sayState = () => {
    const c = channelState;
    say(c?.moving ? `Moving to ${labelOf(c.target)}…` : `On the program: ${program}`);
  };
  let scenes = [];
  const labelOf = (id) => scenes.find((x) => x.id === id)?.label ?? id;

  /** Page-side moves: run in the page itself. */
  const PAGE_MOVES = {
    card: () => frames.gameplay.contentWindow.BairGameplay.screen.cards.rotator._advance(),
  };

  async function run(move, btn) {
    try {
      if (move.page) PAGE_MOVES[move.page]();
      else {
        const r = await (await fetch("/showcase/move", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: move.id }) })).json();
        if (!r.ok) return say(`${move.id}: ${r.error}`, true);
      }
      btn?.classList.add("ran");
      setTimeout(() => btn?.classList.remove("ran"), 600);
    } catch (err) {
      say(`${move.id}: ${err.message}`, true);
    }
  }

  function moveButtons(el, moves) {
    el.replaceChildren(...moves.map((m) => {
      const b = h("button");
      b.append(h("b", null, m.id), m.label);
      b.onclick = () => run(m, b);
      return b;
    }));
  }

  let tab = null, channelMoves = [];
  function showTab(id) {
    if (tab === id) return;
    tab = id;
    for (const b of $(".tabs").children) b.setAttribute("aria-pressed", String(b.dataset.id === id));
    const s = scenes.find((x) => x.id === id);
    $(".scene-moves-title").textContent = `${s.label} moves`;
    if (s.moves.length) moveButtons($(".scene-moves"), s.moves);
    else $(".scene-moves").replaceChildren(h("p", "empty", "The wall has no moves of its own: change channel above."));
    loopAt = 0;
  }

  function buildDesk(hello) {
    scenes = hello.scenes;
    channelMoves = hello.channels;
    moveButtons($(".channels"), channelMoves);
    $(".tabs").replaceChildren(...scenes.map((s) => {
      const b = h("button", null, s.label);
      b.dataset.id = s.id;
      b.onclick = async () => {
        const r = await (await fetch("/showcase/cut", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: s.id }) })).json();
        if (!r.ok) say(r.error, true);
      };
      return b;
    }));
  }

  // The loop: this scene's moves in turn, or on the wall, the channels.
  let loopTimer = null, loopAt = 0;
  function loopTick() {
    const s = scenes.find((x) => x.id === tab);
    const moves = s?.moves.length ? s.moves : channelMoves;
    if (!channelState?.moving && moves.length) {
      const m = moves[loopAt++ % moves.length];
      const btn = [...document.querySelectorAll(".moves button")].find((b) => b.firstChild.textContent === m.id);
      run(m, btn);
    }
    loopTimer = setTimeout(loopTick, Number($(".loop-every").value));
  }
  $(".loop-on").onchange = (e) => {
    clearTimeout(loopTimer);
    if (e.target.checked) loopTick();
  };

  // ── The stand-in OBS ───────────────────────────────────────────────────────

  let built = false;
  socket.on("hello", (hello) => {
    ({ ROOM_CAM, SOON_VIDEO } = hello.sources);
    // Its real scene or its camera: the same set, framed the same at rest.
    byScene = Object.fromEntries(hello.scenes.flatMap((s) => [[s.scene, s.id], [s.camera, s.id]]));
    if (!built) { buildDesk(hello); buildWall(hello); built = true; }
    showItems(hello.items);
    channelState = hello.channel;
    program = hello.program;
    frameOn(program, 0);
    sayState();
  });
  socket.on("items", showItems);
  socket.on("program", ({ scene, ms, easing }) => {
    program = scene;
    frameOn(scene, ms, easing);
    sayState();
  });
  socket.on("channel", (c) => { channelState = c; sayState(); });
  socket.on("disconnect", () => say("The showcase server stopped: run it again and reload.", true));
})();
