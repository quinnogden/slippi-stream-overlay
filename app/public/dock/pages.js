/**
 * pages.js — the dock's pages: which blocks are up, in which column, the sheet
 * that opens one over the page, and changing any of it.
 *
 * A block is one node, in #shelf until something shows it. A page takes its
 * blocks' nodes, and gives them back when it goes: the ids and handlers stay,
 * so dock.js draws a block without knowing where it is. A node is only moved
 * when its place changes, and never under someone typing: a pushed layout or a
 * resize waits until the field is left (a press on a page key doesn't wait).
 *
 * The layout is the app's (`dock-layout`, /api/dock-layout; blocks.js says what
 * one holds). Until it arrives, the pages are the ones the series ships with.
 *
 * Editing works on a draft: a copy of one series' layout, on this device only,
 * until Save sends it to the app and so to every dock. While there is one the
 * page draws it, each block dimmed under a bar of its own keys. The show goes
 * on: the lines under the header, the score and Report stay live.
 *
 * Settings takes the page's place, in the same columns: the blocks of one of the
 * catalogue's `settings` groups. It isn't in the layout, so it can't be edited.
 *
 * A page can open by itself when a game starts or a set is reported (its
 * `follow`), on a device that has asked for it and has nobody busy at it.
 */
(function () {
  "use strict";

  const { Blocks } = window;
  const { h } = window.Overlay;
  const $ = (id) => document.getElementById(id);
  const SERIES_KEY = "dock.series";
  const pageKey = (series) => `dock.page.${series}`;

  /**
   * @param {object} dock  dock.js's helpers: guard, api, act, toast, confirmIn, store, button, finder, setFold, isFolded, fitNames
   * @param {{ follow: boolean, locked: boolean }} dock.device  this screen's own settings
   * @param {() => void} dock.onPlaced  runs when what's on the page may have changed
   * @param {Object<string, () => void>} dock.onShown  by block id: runs when the
   *   block comes into view, and when it changes between Everything and Main keys
   */
  window.DockPages = function DockPages({ guard, api, act, toast, confirmIn, store, button, finder, focusFirst, setFold, isFolded, fitNames, onShown, device, onPlaced }) {
    const room = $("page");
    const cols = $("cols");
    const shelf = $("shelf");
    const slot = $("block-slot");
    const sheet = $("block-sheet");

    const nodes = new Map(Array.from(document.querySelectorAll("[data-block]"), (el) => [el.dataset.block, el]));
    const catalogue = new Map(Blocks.BLOCKS.map((b) => [b.id, b]));

    let layouts = null;                            // { [series]: { rev, added, keys, pages } }
    const drafts = {};                             // [series]: { rev, added, keys, pages, was, undo: [{ pageId, keys, pages }] }; was: as it started
    let drag = null;                               // editing: the block being dragged
    let series = store(SERIES_KEY);                // this device's last, until the app says
    if (!Blocks.SERIES.includes(series)) series = Blocks.SERIES[0];
    let pageId = store(pageKey(series));
    let group = null;                              // the settings group up in the page's place
    let columns = 0;
    let waiting = false;                           // a placing held back by someone typing
    let opener = null;                             // what had the focus before the sheet
    const scrolls = {};                            // page id -> how far down it was

    const saved = () => (layouts && layouts[series]) || { rev: 0, added: [], ...Blocks.shipped(series) };
    const draft = () => drafts[series];
    const layout = () => draft() || saved();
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

    // ── Settings ──

    const SETTINGS_COLUMNS = 2;
    const groups = [...new Set(Blocks.BLOCKS.filter((b) => b.settings && nodes.has(b.id)).map((b) => b.settings))];
    let lastGroup = groups[0];
    const settingsColumns = () => Math.min(columns, SETTINGS_COLUMNS);
    const inGroup = () => Blocks.BLOCKS.filter((b) => b.settings === group && usable(b.id))
      .map((b, i) => Blocks.block(b.id, (i % settingsColumns()) + 1));

    function openSettings(name) {
      leavePage();
      group = lastGroup = name;
      showPage(0);
    }

    $("settings-groups").append(...groups.map((name) => {
      const b = button("key", name);
      b.addEventListener("click", () => openSettings(name));
      return b;
    }));
    $("btn-settings").addEventListener("click", () => (group ? goTo(pageNow().id) : openSettings(lastGroup)));

    // ── Placing ──

    const colOf = (b) => Math.min(b.col, columns);

    const place = guard("pages", () => {
      if (typing() || drag) { waiting = true; return; }
      waiting = false;
      columns = Blocks.columnsFor(room.clientWidth);
      const editing = !!draft();
      const here = group ? inGroup() : pageNow().blocks.filter((b) => usable(b.id));
      const items = here.filter((b) => (editing || !b.wide || columns >= 3) && !slot.contains(nodes.get(b.id)));

      const wanted = new Set(items.map((b) => nodes.get(b.id)));
      for (const node of nodes.values()) {
        if (cols.contains(node) && !wanted.has(node)) toShelf(node);
      }
      const news = [];
      for (const b of items) {
        const node = nodes.get(b.id);
        if (shelf.contains(node) || node.classList.contains("short") !== b.short) news.push(b.id);
        node.classList.toggle("short", b.short);
        node.classList.toggle("pinned", b.pin && !editing);
        node.inert = editing;
      }
      $("page-title").textContent = group ? "" : pageNow().name;
      const used = editing ? placeDraft(items) : placeSaved(items);
      // Editing shows the columns nothing is in yet, but slim: they aren't there once it's saved.
      const empty = (i) => !items.some((b) => colOf(b) === i + 1);
      cols.style.gridTemplateColumns = editing && items.length
        ? Array.from({ length: columns }, (_, i) => (empty(i) ? "132px" : "minmax(0, 1fr)")).join(" ") : "";
      cols.style.setProperty("--used", String(group ? settingsColumns() : used)); // Settings keeps its width from group to group

      $("page-empty").hidden = editing || items.length > 0;
      $("page-empty").textContent = here.length
        ? "Every block on this page is set to show only on a wide screen."
        : "This page is empty. Press Edit pages to add blocks to it.";
      placeKeys();
      renderScoreLine();
      news.forEach((id) => onShown[id]?.());
      onPlaced();
      fitNames();
    });

    /** Only the columns something is in: a gap in the middle is no use to anyone. */
    function placeSaved(items) {
      const used = [...new Set(items.map(colOf))].sort();
      while (cols.children.length < used.length) cols.append(h("div", "col"));
      const lists = used.map((c) => items.filter((b) => colOf(b) === c));
      lists.forEach((list, i) => list.forEach((b, n) => {
        const node = nodes.get(b.id);
        const col = cols.children[i];
        if (col.children[n] !== node) col.insertBefore(node, col.children[n] || null);
      }));
      while (cols.children.length > used.length) cols.lastElementChild.remove();
      // What editing had round the blocks.
      lists.forEach((list, i) => { while (cols.children[i].children.length > list.length) cols.children[i].lastElementChild.remove(); });
      return Math.max(1, used.length);
    }

    function toShelf(node) {
      node.classList.remove("short", "pinned");
      node.inert = false;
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

    /** The score and Report, wherever the Scoreboard itself can't be seen or used. */
    function renderScoreLine() {
      $("score-line").hidden = isShown("score") && !nodes.get("score").inert && !nodes.get("score").classList.contains("folded");
    }

    // ── The page bar ──

    const renderBar = guard("page bar", () => {
      const now = pageNow();
      $("page-keys").replaceChildren(...layout().pages.map((p) => {
        const on = p === now && !group;
        const b = button("page-key" + (on ? " on" : ""), p.name);
        b.id = `page-${p.id}`;
        b.dataset.page = p.id;
        b.setAttribute("role", "tab");
        b.setAttribute("aria-controls", "page");
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = p === now ? 0 : -1;
        b.addEventListener("click", () => goTo(p.id));
        return b;
      }));
      room.setAttribute("aria-labelledby", group ? "btn-settings" : `page-${now.id}`);
      if (!group) $(`page-${now.id}`)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });

      $("settings-head").hidden = !group;
      for (const id of ["btn-settings", "btn-more"]) $(id).classList.toggle("lit", !!group);
      $("btn-settings").setAttribute("aria-pressed", String(!!group));
      for (const b of $("settings-groups").children) {
        b.classList.toggle("lit", b.textContent === group);
        b.setAttribute("aria-pressed", String(b.textContent === group));
      }
    });

    function leavePage() {
      leaveField();
      if (!group) scrolls[pageNow().id] = room.scrollTop;
    }
    function showPage(scroll) {
      renderBar();
      place();
      renderEditLine();
      room.scrollTop = scroll;
    }

    function goTo(id) {
      leavePage();
      group = null;
      pageId = id;
      store(pageKey(series), id);
      showPage(scrolls[id] || 0);
    }

    const FOLLOWED = { game: "A game started", report: "The set was reported" };
    /** Something on the page is half done: a question, a drag, a form, names not sent. */
    const HALF_DONE = [".sheet.open", ...["report-confirm", "clear-confirm", "name-confirm", "auto-report", "edit-ask"].map((id) => `#${id} .confirm`), ...[".confirm", ".dragging", ".dirty", ".soon-form", ".pl-edit", ".ops-actions"].map((s) => `#cols ${s}`), ".choosing"].join(", ");
    /** Whether a reload would lose something, on this page or any other. */
    const unsaved = () => {
      const el = document.activeElement;
      return !!draft() || typing() || !!document.querySelector(HALF_DONE) || !!document.querySelector("[data-dirty], .dirty, .soon-form, .pl-edit")
        || !!(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !["checkbox", "radio"].includes(el.type));
    };

    /** @param {"game"|"report"} what — has just happened: its page opens, unless that would pull this one from under someone */
    function follow(what) {
      const page = layout().pages.find((p) => p.follow === what);
      if (!device.follow || !page || page === pageNow()) return;
      if (draft() || group || typing() || document.body.classList.contains("explaining") || document.querySelector(HALF_DONE)) return;
      goTo(page.id);
      toast(`${FOLLOWED[what]}: now on ${page.name}`, true);
    }

    /** What was being typed is sent as if the field were left, so the page is free to change. */
    function leaveField() {
      if (typing() || sheet.contains(document.activeElement)) document.activeElement.blur();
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
      if (e.key === "Escape" && drag) return endDrag(false);
      if (e.key === "Escape" && sheet.classList.contains("open") && !$("picker").classList.contains("open")) return closeSheet();
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || !/^[1-9]$/.test(e.key)) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || document.querySelector(".sheet.open")) return;
      const page = layout().pages[e.key - 1];
      if (page) goTo(page.id);
    });

    // ── Over the page: one block, or the list of all of them ──

    /**
     * Bring a block to the operator: to where it is on this page, or in Settings
     * when that's what is up, else over the page, where it works while editing too.
     */
    function openBlock(id) {
      if (!usable(id)) return;
      const node = nodes.get(id);
      const home = catalogue.get(id).settings;
      leaveField();
      if (group && home && home !== group) openSettings(home);
      if (cols.contains(node) && !draft()) {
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
        if (cols.contains(node)) toShelf(node);
        slot.append(node);
      }
      setFold(node, false, true); // open here, without changing how it's kept on its page
      addTo = null;
      showView("block");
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
      view = addTo = null;
      place();
      // Editing may have drawn what opened it again since.
      const again = opener?.dataset.edit && document.querySelector(`[data-edit="${opener.dataset.edit}"]`);
      (again || opener)?.focus();
    }

    function emptySlot() {
      const node = slot.firstElementChild;
      if (!node) return;
      setFold(node, isFolded(node), true);
      toShelf(node);
    }

    let view = null;      // what the sheet holds: "block", "list" or "pages"
    let addTo = null;     // editing: the column the list adds a block to; null opens one

    function showView(name) {
      view = name;
      sheet.classList.toggle("wide", name === "list");
      $("block-list").hidden = name !== "list";
      $("page-list").hidden = name !== "pages";
      $("block-sheet-title").hidden = name === "block";
      $("block-sheet-title").textContent = name === "pages" ? "Pages" : addTo ? `Add to ${pageNow().name}` : "All blocks";
      $("block-sheet-all").hidden = name !== "block";
      $("block-sheet-undo").hidden = name !== "pages" && !addTo;
    }

    const find = finder($("block-find"), { noun: "block", draw: () => renderList() });
    const renderList = guard("all blocks", () => {
      const pagesWith = (id) => layout().pages.filter((p) => p.blocks.some((b) => b.id === id)).map((p) => p.name);
      const all = Blocks.BLOCKS.filter((b) => usable(b.id));
      const { rows, foot } = find.sift(all, (b) => `${b.name} ${b.what} ${b.group} ${b.find}`, { whole: true });
      const groups = [...new Set(rows.map((b) => b.group))];
      $("block-groups").replaceChildren(...groups.map((name) => {
        const box = h("section", "block-group");
        box.append(h("h3", "", name), ...rows.filter((b) => b.group === name).map((b) => {
          const row = button("block-row");
          const on = pagesWith(b.id);
          const name = h("span", "b-name", b.name);
          if (layout().added.includes(b.id)) name.append(h("span", "badge ok", "New"));
          row.append(name, h("span", "b-what", b.what));
          if (on.length) row.append(h("span", "b-on", `On ${on.join(", ")}`));
          if (!addTo) {
            row.addEventListener("click", () => openBlock(b.id));
            return row;
          }
          const here = pageNow().blocks.some((x) => x.id === b.id);
          row.classList.toggle("on", here);
          row.setAttribute("aria-pressed", String(here));
          row.dataset.edit = `add:${b.id}`;
          row.addEventListener("click", () => change(() => {
            if (here) return takeOff(b.id);
            pageNow().blocks.push(Blocks.block(b.id, addTo));
          }));
          return row;
        }));
        return box;
      }), ...foot);
    });

    $("block-find").addEventListener("keydown", (e) => {
      const rows = $("block-groups").querySelectorAll(".block-row");
      if (e.key === "Enter" && find.text() && rows.length === 1) rows[0].click();
    });

    function openList(column) {
      leaveField();
      openSheet();
      emptySlot();
      addTo = column;
      showView("list");
      find.clear();
      $("block-find").focus();
    }

    // On a narrow dock they're a pop-up: closed first, so the focus is back on More when the key pressed opens something.
    $("page-tools").addEventListener("click", () => $("page-tools").hidePopover?.(), true);
    document.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => openBlock(b.dataset.open)));
    $("btn-all-blocks").addEventListener("click", () => openList(null));
    $("block-sheet-all").addEventListener("click", () => openList(null));
    $("block-sheet-close").addEventListener("click", closeSheet);
    sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });

    // ── Editing: the draft ──

    let saving = false;
    let picked = null;       // the block whose options are open
    let pickedKey = null;    // the scoreboard key about to be moved
    const copyOf = ({ keys, pages }) => JSON.parse(JSON.stringify({ keys, pages }));
    const changed = (d) => JSON.stringify(copyOf(d)) !== JSON.stringify(d.was);

    function startEdit() {
      if (device.locked) return toast("This device can't edit pages. To change that: Settings, This device", false);
      leaveField();
      drafts[series] = { rev: saved().rev, added: saved().added, ...copyOf(saved()), was: copyOf(saved()), undo: [] };
      redraw();
      $("btn-edit-cancel").focus(); // Edit pages has gone
    }

    function endEdit() {
      delete drafts[series];
      picked = pickedKey = null;
      $("edit-ask").replaceChildren();
      redraw();
      focusFirst($("btn-edit"), $("btn-more"));
    }

    /** One step of the draft, which Undo takes back. */
    function change(step) {
      if (saving) return;
      draft().undo.push({ pageId, ...copyOf(draft()) });
      step();
      redraw();
    }

    function undo() {
      const { pageId: at, ...was } = draft().undo.pop();
      Object.assign(draft(), was);
      pageId = at;
      redraw();
    }

    /**
     * Everything the draft shows. The key that was pressed has been replaced, so
     * the focus goes to the one drawn in its place, else to another key of the
     * same block or page, else to Undo, which brings it back.
     */
    function redraw() {
      if (draft()) group = null;
      const had = document.activeElement?.dataset.edit;
      renderBar();
      place();
      renderEditLine();
      if (view === "list") renderList();
      if (view === "pages") renderPageRows();
      if (!had) return;
      const whose = had.slice(had.indexOf(":"));
      const keys = [...document.querySelectorAll("[data-edit]")].filter((el) => !el.disabled);
      const next = keys.find((el) => el.dataset.edit === had)
        || keys.find((el) => el.tagName === "BUTTON" && el.dataset.edit.endsWith(whose))
        || $(view ? "block-sheet-undo" : "btn-edit-undo");
      next.focus();
    }

    const renderEditLine = guard("editing", () => {
      const d = draft();
      $("dock").classList.toggle("editing", !!d);
      $("edit-line").hidden = !d;
      $("btn-pages").hidden = !d;
      for (const id of ["btn-more", "page-tools"]) $(id).classList.toggle("gone", !!d);
      if (!d) return;
      $("edit-text").textContent = `Editing ${pageNow().name}. Only this device sees it until you save.`;
      document.querySelectorAll("[data-undo]").forEach((b) => { b.disabled = saving || !d.undo.length; });
      for (const id of ["btn-edit-save", "btn-edit-cancel"]) $(id).disabled = saving;
    });

    // ── Editing: saving ──

    /** @param {number} rev — the save this one replaces: a newer one there is a question, never an overwrite */
    async function save(rev) {
      const d = draft();
      const name = series;
      if (!changed(d)) return endEdit();
      const replaced = copyOf(saved());
      saving = true;
      renderEditLine();
      const r = await api("/api/dock-layout", { series: name, rev, ...copyOf(d) });
      saving = false;
      if (r.layouts) layouts = r.layouts;
      if (r.ok) {
        if (name === series) endEdit();
        else delete drafts[name];
        return toast("Saved for every device", true, () => {
          act("/api/dock-layout", { series: name, rev: r.layouts[name].rev, ...replaced }, "Put back for every device", "Couldn't put it back");
        });
      }
      renderEditLine();
      if (name === series && r.layouts) return askWhose();
      toast(`Not saved: ${r.error || "no answer from the app"}`, false);
    }

    function askWhose() {
      confirmIn($("edit-ask"), {
        html: [document.createTextNode("Another device saved these pages while you were editing. If you save yours, theirs is kept in Earlier saves.")],
        yes: "Save mine", onYes: () => save(saved().rev),
        other: "Take theirs", onOther: drop,
        no: "Keep editing",
      });
    }

    function drop() {
      const name = series;
      const d = draft();
      endEdit();
      if (changed(d)) toast("Your page changes were dropped", true, () => { drafts[name] = d; redraw(); });
    }

    $("btn-edit").addEventListener("click", startEdit);
    $("btn-edit-cancel").addEventListener("click", drop);
    $("btn-edit-save").addEventListener("click", () => save(draft().rev));
    document.querySelectorAll("[data-undo]").forEach((b) => b.addEventListener("click", undo));

    // ── Editing: a block on the page ──

    /** A key of the draft's. `at` is what it does and to what ("up:casters", "pup:p-live"): how redraw() finds it again. */
    function editKey(cls, at, label, run) {
      const b = button(`key ${cls}`, label);
      b.dataset.edit = at;
      b.addEventListener("click", run);
      return b;
    }
    function iconKey(icon, at, what, run, disabled) {
      const b = editKey(`quiet ico alone ico-${icon}`, at, "", run);
      b.title = what;
      b.setAttribute("aria-label", what);
      b.disabled = !!disabled;
      return b;
    }

    /** The draft's page: every column the window has, each ending in a key to add to it. */
    function placeDraft(items) {
      cols.replaceChildren(...Array.from({ length: columns }, (_, i) => {
        const col = h("div", "col");
        col.append(...items.filter((b) => colOf(b) === i + 1).map(editBox), editKey("ghost edit-add", `more:${i + 1}`, "Add a block", () => openList(i + 1)));
        return col;
      }));
      return columns;
    }

    function editBox(b) {
      const { name } = catalogue.get(b.id);
      const box = h("div", "edit-box");
      box.dataset.box = b.id;
      box.classList.toggle("away", b.wide && columns < 3);
      const traits = [b.short && "Main keys", b.wide && "Wide screens only", b.pin && "Stays in view"].filter(Boolean).join(", ");

      const grip = h("div", "edit-grip");
      grip.title = "Drag to move";
      grip.append(h("span", "edit-name", name), h("span", "edit-traits", traits));
      grip.addEventListener("pointerdown", (e) => startDrag(e, b.id, box));

      const peers = inColumn(colOf(b));
      const i = peers.indexOf(b.id);
      const bar = h("div", "edit-bar");
      const options = iconKey("options", `options:${b.id}`, `${name}: options`, () => { picked = picked === b.id ? null : b.id; redraw(); });
      options.setAttribute("aria-expanded", String(picked === b.id));
      options.classList.toggle("lit", picked === b.id);
      bar.append(grip,
        iconKey("up", `up:${b.id}`, `Move ${name} up`, () => moveTo(b.id, colOf(b), { before: peers[i - 1] }), i === 0),
        iconKey("down", `down:${b.id}`, `Move ${name} down`, () => moveTo(b.id, colOf(b), { after: peers[i + 1] }), i === peers.length - 1),
        options,
        iconKey("off", `off:${b.id}`, `Take ${name} off this page`, () => change(() => takeOff(b.id))));
      box.append(bar);
      if (picked === b.id) box.append(blockOptions(b));
      if (b.id === "score") box.append(keyOrder());
      box.append(nodes.get(b.id));
      return box;
    }

    function takeOff(id) {
      const { blocks } = pageNow();
      blocks.splice(blocks.findIndex((b) => b.id === id), 1);
    }

    /** The blocks drawn in a column, top to bottom. */
    const inColumn = (col) => pageNow().blocks.filter((b) => usable(b.id) && colOf(b) === col).map((b) => b.id);

    /** Beside another block, which also places it in the one-column order. A block keeps a column this window is too narrow to show. */
    function moveTo(id, col, { before, after }) {
      change(() => {
        const { blocks } = pageNow();
        const at = (other) => blocks.findIndex((b) => b.id === other);
        const [b] = blocks.splice(at(id), 1);
        if (colOf(b) !== col) b.col = col;
        blocks.splice(after ? at(after) + 1 : before ? at(before) : blocks.length, 0, b);
      });
    }

    /** One of a few, the way a block's options read. `values` is [[value, label], …]. */
    function choice(label, at, values, now, set) {
      const seg = h("div", "seg");
      seg.setAttribute("role", "group");
      seg.setAttribute("aria-label", label);
      seg.append(...values.map(([value, text]) => {
        const b = editKey(value === now ? "lit" : "", `${value}-${at}`, text, () => { if (value !== now) change(() => set(value)); });
        b.setAttribute("aria-pressed", String(value === now));
        return b;
      }));
      const row = h("div", "edit-choice");
      row.append(h("span", "hint", label), seg);
      return row;
    }

    function blockOptions(b) {
      const box = h("div", "edit-options");
      const at = (what) => `${what}:${b.id}`;
      if (nodes.get(b.id).querySelector("[data-more]")) {
        box.append(choice("How much to show", at("short"), [[false, "Everything"], [true, "Main keys"]], b.short, (v) => { b.short = v; }));
      }
      box.append(
        choice("Show it on", at("wide"), [[false, "Every screen"], [true, "Wide screens only"]], b.wide, (v) => { b.wide = v; }),
        choice("Column, where there's room", at("col"), Array.from({ length: Blocks.MAX_COLUMNS }, (_, i) => [i + 1, String(i + 1)]), b.col, (v) => { b.col = v; }));
      // The Scoreboard's alone: two blocks staying in view would sit on each other.
      if (b.id === "score") {
        box.append(choice("While the page scrolls", at("pin"), [[true, "Stay in view"], [false, "Scroll with it"]], b.pin, (v) => { b.pin = v; }));
      }
      return box;
    }

    /** Which keys the scoreboard has, and their order. The same on every page. */
    function keyOrder() {
      const ours = Blocks.KEYS.filter((k) => !k.series || k.series === series);
      const inRow = layout().keys.map((id) => ours.find((k) => k.id === id)).filter(Boolean);
      const out = ours.filter((k) => !inRow.includes(k));
      const setKeys = (step) => change(() => { draft().keys = step(draft().keys); });
      const swap = (a, b) => setKeys((keys) => keys.map((id) => (id === a ? b : id === b ? a : id)));

      const box = h("div", "edit-options");
      const row = (keys) => { const el = h("div", "edit-keys"); el.append(...keys); return el; };
      box.append(h("span", "hint", inRow.length ? "Its keys, in this order. Press one to move it or take it off." : "No keys: they're all under More keys."));
      box.append(row(inRow.map((k) => {
        const b = editKey("mini" + (pickedKey === k.id ? " lit" : ""), `key:k-${k.id}`, k.name, () => { pickedKey = pickedKey === k.id ? null : k.id; redraw(); });
        b.setAttribute("aria-pressed", String(pickedKey === k.id));
        return b;
      })));
      const i = inRow.findIndex((k) => k.id === pickedKey);
      if (i >= 0) {
        const { id, name } = inRow[i];
        const move = row([
          iconKey("left", `left:k-${id}`, `Move ${name} earlier`, () => swap(id, inRow[i - 1].id), i === 0),
          iconKey("right", `right:k-${id}`, `Move ${name} later`, () => swap(id, inRow[i + 1].id), i === inRow.length - 1),
          editKey("mini", `keyoff:k-${id}`, `Take ${name} off`, () => setKeys((keys) => keys.filter((k) => k !== id))),
        ]);
        move.classList.add("edit-picked");
        box.append(move);
      }
      if (out.length) {
        box.append(h("span", "hint", "Under More keys. Press one to add it to the end."),
          row(out.map((k) => editKey("mini ghost", `key:k-${k.id}`, k.name, () => setKeys((keys) => [...keys, k.id])))));
      }
      return box;
    }

    // ── Editing: dragging ──
    //
    // The block itself moves as the pointer passes the others, and the drop is
    // read from where it landed. The pointer is captured by the columns, which
    // stay put: a capture is lost the moment its element is moved in the page.

    const DRAG_EDGE = 48;    // px from the page's top or bottom where dragging scrolls it
    const DRAG_SCROLL = 9;   // px a frame

    function startDrag(e, id, box) {
      if (drag || saving || e.button) return;
      e.preventDefault();
      cols.setPointerCapture?.(e.pointerId);
      drag = { id, box, pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      box.classList.add("dragging");
    }

    function dragStep() {
      const { box, x, y } = drag;
      const r = room.getBoundingClientRect();
      if (y < r.top + DRAG_EDGE) room.scrollTop -= DRAG_SCROLL;
      else if (y > r.bottom - DRAG_EDGE) room.scrollTop += DRAG_SCROLL;
      const col = [...cols.children].find((c) => x <= c.getBoundingClientRect().right) || cols.lastElementChild;
      const before = [...col.children].find((el) => {
        if (el === box) return false;
        const b = el.getBoundingClientRect();
        return !el.dataset.box || y < b.top + b.height / 2;
      });
      if (box.parentElement !== col || box.nextElementSibling !== before) col.insertBefore(box, before);
    }

    function dragLoop(d) {
      if (drag !== d) return;
      dragStep();
      requestAnimationFrame(() => dragLoop(d)); // the page goes on scrolling under a pointer held still
    }

    /** @param {boolean} keep — false puts the block back where it was */
    function endDrag(keep) {
      if (keep && drag.moved) dragStep();
      const { id, box, moved } = drag;
      drag = null;
      box.classList.remove("dragging");
      const col = [...cols.children].indexOf(box.parentElement) + 1;
      const after = box.previousElementSibling?.dataset.box;
      const before = box.nextElementSibling?.dataset.box;
      const order = inColumn(col);
      const i = order.indexOf(id);
      const same = i >= 0 && order[i - 1] === after && order[i + 1] === before;
      if (keep && moved && !same) moveTo(id, col, { after, before });
      else place();
    }

    cols.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.pointer) return;
      Object.assign(drag, { x: e.clientX, y: e.clientY });
      if (drag.moved) return;
      drag.moved = true;
      dragLoop(drag);
    });
    for (const type of ["pointerup", "pointercancel"]) {
      cols.addEventListener(type, (e) => { if (drag && e.pointerId === drag.pointer) endDrag(type === "pointerup"); });
    }

    // ── Editing: the pages ──

    function openPages() {
      openSheet();
      addTo = null;
      showView("pages");
      renderPageRows();
      fetchHistory();
      $("block-sheet-close").focus();
    }

    /** An id no page in the draft has. */
    function newPageId() {
      const ids = draft().pages.map((p) => p.id);
      let n = 1;
      while (ids.includes(`p${n}`)) n++;
      return `p${n}`;
    }

    function addPage(page) {
      const { pages } = draft();
      pages.splice(pages.indexOf(pageNow()) + 1, 0, page);
      pageId = page.id;
    }

    const renderPageRows = guard("page list", () => {
      const { pages } = draft();
      const full = pages.length >= Blocks.MAX_PAGES;
      $("page-rows").replaceChildren(...pages.map((p, i) => {
        const row = h("div", "page-row");
        const name = h("input");
        name.type = "text";
        name.value = p.name;
        name.maxLength = Blocks.PAGE_NAME_MAX;
        name.dataset.edit = `name:p-${p.id}`;
        name.setAttribute("aria-label", "Page name");
        // The rows aren't drawn again: the press that left the field may be on one of their keys.
        name.addEventListener("change", () => {
          const to = name.value.trim();
          if (!to) { name.value = p.name; return; }
          draft().undo.push({ pageId, ...copyOf(draft()) });
          p.name = to;
          for (const o of $("page-follow").querySelectorAll("option")) if (o.value === p.id) o.textContent = to;
          renderBar();
          renderEditLine();
        });
        name.addEventListener("keydown", (e) => { if (e.key === "Enter") name.blur(); });
        const swap = (a) => change(() => pages.splice(a, 2, pages[a + 1], pages[a]));
        row.append(name,
          iconKey("up", `pup:p-${p.id}`, `Move ${p.name} earlier`, () => swap(i - 1), i === 0),
          iconKey("down", `pdown:p-${p.id}`, `Move ${p.name} later`, () => swap(i), i === pages.length - 1),
          iconKey("copy", `pcopy:p-${p.id}`, `Copy ${p.name}`, () => change(() => {
            const { blocks } = JSON.parse(JSON.stringify(p));
            pageId = p.id;
            addPage({ id: newPageId(), name: `${p.name} copy`.slice(0, Blocks.PAGE_NAME_MAX), follow: null, blocks });
          }), full),
          iconKey("off", `poff:p-${p.id}`, `Delete ${p.name}`, () => change(() => {
            const at = pageNow() === p ? (pages[i + 1] || pages[i - 1]).id : pageId;
            pages.splice(i, 1);
            pageId = at;
          }), pages.length === 1));
        return row;
      }));
      $("btn-page-new").disabled = full;
      $("btn-page-new").textContent = full ? `New page (${Blocks.MAX_PAGES} is the most)` : "New page";

      $("page-helpers").replaceChildren(...Blocks.HELPERS.map(({ name, what, blocks }, i) => {
        const add = editKey("mini", `helper:${i}`, "Add", () => change(() =>
          addPage({ id: newPageId(), name, follow: null, blocks: blocks.map((b) => ({ ...b })) })));
        add.setAttribute("aria-label", `Add ${name}`);
        add.disabled = full;
        return wordRow(name, what, add);
      }));

      $("page-follow").replaceChildren(...[["game", "When a game starts"], ["report", "When a set is reported"]].map(([what, label]) => {
        const field = h("label", "field");
        const pick = h("select");
        pick.dataset.edit = `follow:${what}`;
        const option = (value, text) => Object.assign(h("option", "", text), { value });
        pick.append(option("", "Stay on the page"), ...pages.map((p) =>
          Object.assign(option(p.id, p.name), { disabled: !!p.follow && p.follow !== what }))); // a page opens for one of them
        pick.value = pages.find((p) => p.follow === what)?.id || "";
        pick.addEventListener("change", () => change(() => {
          for (const p of pages) if (p.follow === what || p.id === pick.value) p.follow = p.id === pick.value ? what : null;
        }));
        field.append(h("span", "", label), pick);
        return field;
      }));
    });

    /** A row of the Pages sheet that's only read, and its key. */
    function wordRow(name, what, end) {
      const row = h("div", "page-row");
      const text = h("div", "page-words");
      text.append(h("span", "b-name", name), h("span", "b-what", what));
      row.append(text, end);
      return row;
    }

    $("btn-pages").addEventListener("click", openPages);
    $("btn-page-new").addEventListener("click", () => {
      const id = newPageId();
      change(() => addPage({ id, name: "New page", follow: null, blocks: [] }));
      const field = $("page-rows").querySelector(`[data-edit="name:p-${id}"]`);
      field.focus();
      field.select?.();
    });
    $("btn-pages-shipped").addEventListener("click", () => bringBack(Blocks.shipped(series)));

    /** An earlier layout, into the draft: nothing changes for the other devices until Save. */
    function bringBack(was) {
      change(() => Object.assign(draft(), copyOf(was)));
      closeSheet();
    }

    async function fetchHistory() {
      const box = $("page-history");
      box.replaceChildren(h("div", "empty-note", "Loading…"));
      const name = series;
      const r = await api("/api/dock-layout?history=1");
      if (name !== series) return;
      if (!r.ok) return box.replaceChildren(h("div", "empty-note", `Couldn't read them: ${r.error}`));
      const list = r.history[name];
      if (!list.length) return box.replaceChildren(h("div", "empty-note", "None yet."));
      box.replaceChildren(...list.map((was) => {
        const back = button("key mini", "Bring back");
        back.addEventListener("click", () => bringBack(was));
        return wordRow(new Date(was.at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
          was.pages.map((p) => p.name).join(", "), back);
      }));
    }

    // ── What changes the page from outside ──

    cols.addEventListener("focusout", () => { if (waiting) setTimeout(() => { if (waiting) place(); }); });
    if (window.ResizeObserver) {
      new ResizeObserver(() => { if (Blocks.columnsFor(room.clientWidth) !== columns) place(); }).observe(room);
    }

    /** A draft stays with its series: it's there again when the series is. */
    function setSeries(name) {
      if (name === series) return;
      if (drag) endDrag(false);
      closeSheet();
      leaveField();
      if (draft()) toast("The show changed series. Your page changes are kept here for when it changes back", true);
      $("edit-ask").replaceChildren(); // about the other series' pages; Save asks again
      series = name;
      store(SERIES_KEY, name);
      pageId = store(pageKey(name));
      redraw();
    }

    function setLayouts(next) {
      layouts = next;
      if (draft()) return; // Save finds out whose is newer
      renderBar();
      place();
    }

    return { openBlock, closeSheet, isShown, unsaved, goTo, follow, setSeries, setLayouts, renderScoreLine, start() { renderBar(); place(); } };
  };
})();
