/**
 * pages.js — the dock's pages: which blocks are up, in which column, and the
 * sheet that opens one over the page.
 *
 * A block is one node, in #shelf until something shows it. A page takes its
 * blocks' nodes, and gives them back when it goes: the ids and handlers stay,
 * so dock.js draws a block without knowing where it is. A node is only moved
 * when its place changes, and never under someone typing: a pushed layout or a
 * resize waits until the field is left (a press on a page key doesn't wait).
 *
 * The layout is the app's (`dock-layout`, /api/dock-layout; blocks.js says what
 * one holds). Until it arrives, the pages are the ones the series ships with.
 */
(function () {
  "use strict";

  const { Blocks } = window;
  const { h } = window.Overlay;
  const $ = (id) => document.getElementById(id);
  const SERIES_KEY = "dock.series";
  const pageKey = (series) => `dock.page.${series}`;

  /**
   * @param {object} dock  dock.js's helpers: guard, store, button, finder, setFold, isFolded, fitNames
   * @param {Object<string, () => void>} dock.onShown  by block id: runs when the
   *   block comes into view, and when it changes between Everything and Main keys
   */
  window.DockPages = function DockPages({ guard, store, button, finder, setFold, isFolded, fitNames, onShown }) {
    const room = $("page");
    const cols = $("cols");
    const shelf = $("shelf");
    const slot = $("block-slot");
    const sheet = $("block-sheet");

    const nodes = new Map(Array.from(document.querySelectorAll("[data-block]"), (el) => [el.dataset.block, el]));
    const catalogue = new Map(Blocks.BLOCKS.map((b) => [b.id, b]));

    let layouts = null;                            // { [series]: { rev, keys, pages } }
    let series = store(SERIES_KEY);                // this device's last, until the app says
    if (!Blocks.SERIES.includes(series)) series = Blocks.SERIES[0];
    let pageId = store(pageKey(series));
    let columns = 0;
    let waiting = false;                           // a placing held back by someone typing
    let opener = null;                             // what had the focus before the sheet
    const scrolls = {};                            // page id -> how far down it was

    const layout = () => (layouts && layouts[series]) || Blocks.shipped(series);
    const pageNow = () => layout().pages.find((p) => p.id === pageId) || layout().pages[0];
    const usable = (id) => {
      const b = catalogue.get(id);
      return !!b && nodes.has(id) && (!b.series || b.series === series);
    };

    /** On the page or in the sheet, so worth keeping up to date. */
    const isShown = (id) => nodes.has(id) && !shelf.contains(nodes.get(id));

    const typing = () => {
      const el = document.activeElement;
      return !!el && cols.contains(el) && (el.tagName === "SELECT" || el.tagName === "TEXTAREA"
        || (el.tagName === "INPUT" && !["checkbox", "radio"].includes(el.type)));
    };

    // ── Placing ──

    const place = guard("pages", () => {
      if (typing()) { waiting = true; return; }
      waiting = false;
      columns = Blocks.columnsFor(room.clientWidth);
      const items = pageNow().blocks.filter((b) => usable(b.id) && !(b.wide && columns < 3) && !slot.contains(nodes.get(b.id)));
      const colOf = (b) => Math.min(b.col, columns);
      // Only the columns something is in: a gap in the middle is no use to anyone.
      const used = [...new Set(items.map(colOf))].sort();

      const wanted = new Set(items.map((b) => nodes.get(b.id)));
      for (const node of nodes.values()) {
        if (cols.contains(node) && !wanted.has(node)) toShelf(node);
      }
      while (cols.children.length < used.length) cols.append(h("div", "col"));

      const news = [];
      used.forEach((c, i) => items.filter((b) => colOf(b) === c).forEach((b, n) => {
        const node = nodes.get(b.id);
        if (shelf.contains(node) || node.classList.contains("short") !== b.short) news.push(b.id);
        node.classList.toggle("short", b.short);
        node.classList.toggle("pinned", b.pin);
        const col = cols.children[i];
        if (col.children[n] !== node) col.insertBefore(node, col.children[n] || null);
      }));
      while (cols.children.length > used.length) cols.lastElementChild.remove();
      cols.style.setProperty("--used", String(Math.max(1, used.length)));

      placeKeys();
      renderScoreLine();
      news.forEach((id) => onShown[id]?.());
      fitNames();
    });

    function toShelf(node) {
      node.classList.remove("short", "pinned");
      shelf.append(node);
    }

    /** The scoreboard's row in the layout's order; the keys it leaves out, under More keys. */
    function placeKeys() {
      const more = $("btn-more-keys");
      const row = $("score-keys");
      const rest = $("score-more");
      const all = new Map(Array.from(nodes.get("score").querySelectorAll("[data-score-key]"), (el) => [el.dataset.scoreKey, el]));
      const ours = Blocks.KEYS.filter((k) => !k.series || k.series === series).map((k) => k.id);
      const inRow = layout().keys.filter((id) => ours.includes(id));
      const out = ours.filter((id) => !inRow.includes(id));
      all.forEach((el, id) => { el.hidden = !ours.includes(id); });
      // Written only when it changes: moving a key takes the focus off it.
      const order = [...inRow, "", ...out].join();
      if (row.dataset.order === order) return;
      row.dataset.order = order;
      row.replaceChildren(...inRow.map((id) => all.get(id)), more);
      rest.replaceChildren(...out.map((id) => all.get(id)), ...[...all].filter(([id]) => !ours.includes(id)).map(([, el]) => el));
      more.hidden = !out.length;
    }

    $("btn-more-keys").addEventListener("click", () => {
      const open = $("score-more").hidden;
      $("score-more").hidden = !open;
      $("btn-more-keys").setAttribute("aria-expanded", String(open));
      $("btn-more-keys").textContent = open ? "Fewer keys" : "More keys";
      fitNames();
    });

    /** The score and Report, wherever the Scoreboard itself can't be seen. */
    function renderScoreLine() {
      $("score-line").hidden = isShown("score") && !nodes.get("score").classList.contains("folded");
    }

    // ── The page bar ──

    const renderBar = guard("page bar", () => {
      const now = pageNow();
      $("page-keys").replaceChildren(...layout().pages.map((p) => {
        const b = button("page-key" + (p === now ? " on" : ""), p.name);
        b.id = `page-${p.id}`;
        b.dataset.page = p.id;
        b.setAttribute("role", "tab");
        b.setAttribute("aria-controls", "page");
        b.setAttribute("aria-selected", String(p === now));
        b.tabIndex = p === now ? 0 : -1;
        b.addEventListener("click", () => goTo(p.id));
        return b;
      }));
      room.setAttribute("aria-labelledby", `page-${now.id}`);
      $(`page-${now.id}`)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    });

    function goTo(id) {
      leaveField();
      scrolls[pageNow().id] = room.scrollTop;
      pageId = id;
      store(pageKey(series), id);
      renderBar();
      place();
      room.scrollTop = scrolls[id] || 0;
    }

    /** What was being typed is sent as if the field were left, so the page is free to change. */
    function leaveField() {
      if (typing() || slot.contains(document.activeElement)) document.activeElement.blur();
    }

    $("page-keys").addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const { pages } = layout();
      const to = pages[(pages.indexOf(pageNow()) + step + pages.length) % pages.length];
      goTo(to.id);
      $(`page-${to.id}`).focus();
    });

    document.addEventListener("keydown", (e) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape" && sheet.classList.contains("open") && !$("picker").classList.contains("open")) return closeSheet();
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || !/^[1-9]$/.test(e.key)) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || document.querySelector(".sheet.open")) return;
      const page = layout().pages[e.key - 1];
      if (page) goTo(page.id);
    });

    // ── One block over the page, and the list of all of them ──

    /** Bring a block to the operator: to where it is on this page, else over the page. */
    function openBlock(id) {
      if (!usable(id)) return;
      const node = nodes.get(id);
      leaveField();
      if (cols.contains(node)) {
        closeSheet();
        setFold(node, false);
        renderScoreLine();
        node.scrollIntoView?.({ block: "nearest" });
        node.classList.remove("flash");
        void node.offsetWidth; // so a second press flashes again
        node.classList.add("flash");
        return;
      }
      openSheet();
      if (!slot.contains(node)) {
        emptySlot();
        slot.append(node);
      }
      setFold(node, false, true); // open here, without changing how it's kept on its page
      showList(false);
      renderScoreLine();
      onShown[id]?.();
      fitNames();
      $("block-sheet-close").focus();
    }

    function openSheet() {
      if (sheet.classList.contains("open")) return;
      opener = document.activeElement;
      sheet.classList.add("open");
      $("dock").inert = true;
    }

    function closeSheet() {
      if (!sheet.classList.contains("open")) return;
      leaveField();
      sheet.classList.remove("open");
      $("dock").inert = false;
      emptySlot();
      place();
      opener?.focus?.();
    }

    function emptySlot() {
      const node = slot.firstElementChild;
      if (!node) return;
      setFold(node, isFolded(node), true);
      toShelf(node);
    }

    function showList(on) {
      sheet.classList.toggle("wide", on);
      for (const id of ["block-list", "block-sheet-title"]) $(id).hidden = !on;
      $("block-sheet-all").hidden = on;
    }

    const find = finder($("block-find"), { noun: "block", draw: () => renderList() });
    const renderList = guard("all blocks", () => {
      const pagesWith = (id) => layout().pages.filter((p) => p.blocks.some((b) => b.id === id)).map((p) => p.name);
      const all = Blocks.BLOCKS.filter((b) => usable(b.id));
      const { rows, foot } = find.sift(all, (b) => `${b.name} ${b.what} ${b.group}`, { whole: true });
      const groups = [...new Set(rows.map((b) => b.group))];
      $("block-groups").replaceChildren(...groups.map((name) => {
        const box = h("section", "block-group");
        box.append(h("h3", "", name), ...rows.filter((b) => b.group === name).map((b) => {
          const row = button("block-row");
          const on = pagesWith(b.id);
          row.append(h("span", "b-name", b.name), h("span", "b-what", b.what));
          if (on.length) row.append(h("span", "b-on", `On ${on.join(", ")}`));
          row.addEventListener("click", () => openBlock(b.id));
          return row;
        }));
        return box;
      }), ...foot);
    });

    function openList() {
      leaveField();
      openSheet();
      emptySlot();
      find.clear();
      showList(true);
      $("block-find").focus();
    }

    $("btn-all-blocks").addEventListener("click", openList);
    $("block-sheet-all").addEventListener("click", openList);
    $("block-sheet-close").addEventListener("click", closeSheet);
    sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });

    // ── What changes the page from outside ──

    cols.addEventListener("focusout", () => { if (waiting) setTimeout(() => { if (waiting) place(); }); });
    if (window.ResizeObserver) {
      new ResizeObserver(() => { if (Blocks.columnsFor(room.clientWidth) !== columns) place(); }).observe(room);
    }

    function setSeries(name) {
      if (name === series) return;
      closeSheet();
      leaveField();
      series = name;
      store(SERIES_KEY, name);
      pageId = store(pageKey(name));
      renderBar();
      place();
    }

    function setLayouts(next) {
      layouts = next;
      renderBar();
      place();
    }

    return { openBlock, closeSheet, isShown, goTo, setSeries, setLayouts, renderScoreLine, start() { renderBar(); place(); } };
  };
})();
