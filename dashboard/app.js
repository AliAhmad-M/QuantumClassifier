/* QNN dashboard: plain JS, no dependencies. Reads window.DASHBOARD_DATA (data.js). */
(function () {
  "use strict";
  const D = window.DASHBOARD_DATA;
  if (!D) {
    document.body.textContent = "data.js not found. Run: python src/export_dashboard_data.py";
    return;
  }

  /* ---------- tiny DOM helpers (all text goes through textContent) ---------- */
  const SVGNS = "http://www.w3.org/2000/svg";
  const $ = (sel, root = document) => root.querySelector(sel);
  function h(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2).toLowerCase(), v);
      else e.setAttribute(k, v);
    }
    kids.flat().forEach((c) => e.append(c));
    return e;
  }
  function s(tag, attrs = {}, ...kids) {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    kids.flat().forEach((c) => e.append(c));
    return e;
  }
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const pct = (v, d = 1) => (v * 100).toFixed(d) + "%";
  const num = (v, d = 3) => (v == null ? "-" : Number(v).toFixed(d));
  const lin = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- entity colours: follow the entity, never its rank ---------- */
  const COLOR = {
    Classical: "var(--s1)", Quantum: "var(--s2)",
    class0: "var(--s1)", class1: "var(--s2)",
    train: "var(--s1)", val: "var(--s2)",
    none: "var(--s1)", linear: "var(--s2)", ring: "var(--s3)",
    Depolarizing: "var(--s1)", "Bit flip": "var(--s2)", "Phase damping": "var(--s3)", "Amplitude damping": "var(--s4)",
    shots: "var(--s1)",
  };
  const NOISE_TYPES = ["Depolarizing", "Bit flip", "Phase damping", "Amplitude damping"];

  /* ---------- tooltip ---------- */
  const tipEl = $("#tooltip");
  const tip = {
    show(title, rows, x, y) {
      tipEl.replaceChildren();
      if (title) tipEl.append(h("div", { class: "tip-title", text: title }));
      rows.forEach((r) => {
        const row = h("div", { class: "tip-row" });
        if (r.color) row.append(h("span", { class: "key-line", style: `background:${r.color}` }));
        row.append(h("span", { class: "tip-name", text: r.name }), h("span", { class: "tip-val", text: r.value }));
        tipEl.append(row);
      });
      tipEl.hidden = false;
      const pad = 14, w = tipEl.offsetWidth, hgt = tipEl.offsetHeight;
      let left = x + pad, top = y + pad;
      if (left + w > window.innerWidth - 8) left = x - w - pad;
      if (top + hgt > window.innerHeight - 8) top = y - hgt - pad;
      tipEl.style.left = Math.max(8, left) + "px";
      tipEl.style.top = Math.max(8, top) + "px";
    },
    hide() { tipEl.hidden = true; },
  };

  /* ---------- legend ---------- */
  function legend(host, items, opts = {}) {
    host.replaceChildren();
    items.forEach((it) => {
      const keyCls = it.kind === "dot" ? "key-dot" : it.kind === "box" ? "key-box" : "key-line";
      const key = h("span", { class: keyCls, style: `background:${it.color}` });
      if (opts.hidden) {
        const b = h("button", { class: "legend-item", type: "button", "aria-pressed": String(!opts.hidden.has(it.key)) }, key, it.name);
        b.addEventListener("click", () => {
          opts.hidden.has(it.key) ? opts.hidden.delete(it.key) : opts.hidden.add(it.key);
          opts.onToggle();
        });
        host.append(b);
      } else {
        host.append(h("span", { class: "legend-item" }, key, it.name));
      }
    });
  }

  /* ---------- table builder (used for table views and data tables) ---------- */
  function buildTable(cols, rows, opts = {}) {
    const thead = h("thead", {}, h("tr", {}, cols.map((c) => {
      const th = h("th", { class: (c.num ? "num " : "") + (opts.sortable ? "sortable" : ""), text: c.label, scope: "col" });
      if (opts.sortable) {
        th.addEventListener("click", () => opts.onSort(c.key));
        if (opts.sortKey === c.key) th.textContent = c.label + (opts.sortDir === "asc" ? " ▲" : " ▼");
      }
      return th;
    })));
    const tbody = h("tbody", {}, rows.map((r, i) => h("tr", { class: opts.bestIndex === i ? "is-best" : "" },
      cols.map((c) => h("td", { class: (c.num ? "num" : "") + (c.wrap ? " wrap" : ""), text: c.fmt ? c.fmt(r[c.key], r) : String(r[c.key] ?? "-") })))));
    return [thead, tbody];
  }
  const tableViews = {};
  function fillTableView(cardId) {
    const card = document.getElementById(cardId);
    const host = $(".table-view", card);
    const spec = tableViews[cardId]();
    host.replaceChildren(h("table", { class: "data" }, ...buildTable(spec.cols, spec.rows)));
  }
  document.querySelectorAll(".card .table-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const card = btn.closest(".card");
      const on = btn.getAttribute("aria-pressed") !== "true";
      btn.setAttribute("aria-pressed", String(on));
      btn.textContent = on ? "Chart view" : "Table view";
      $(".chart", card).hidden = on;
      $(".table-view", card).hidden = !on;
      if (on) fillTableView(card.id);
    });
  });

  /* ---------- chart skeleton shared by line + scatter ---------- */
  function frame(host, o) {
    host.replaceChildren();
    const W = Math.max(host.clientWidth, 280), H = o.height || 280;
    const m = Object.assign({ l: 50, r: 16, t: o.yLabel ? 28 : 12, b: 42 }, o.margin);
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": o.label });
    const px = o.xLog
      ? ((a, b) => (v) => m.l + ((Math.log10(v) - Math.log10(a)) / (Math.log10(b) - Math.log10(a))) * (W - m.l - m.r))(o.xDomain[0], o.xDomain[1])
      : lin(o.xDomain[0], o.xDomain[1], m.l, W - m.r);
    const py = lin(o.yDomain[0], o.yDomain[1], H - m.b, m.t);
    // gridlines + y ticks (hairline, solid, recessive)
    o.yTicks.forEach((t) => {
      svg.append(s("line", { class: "grid", x1: m.l, x2: W - m.r, y1: py(t), y2: py(t) }));
      svg.append(s("text", { x: m.l - 8, y: py(t) + 4, "text-anchor": "end" }, (o.yFmt || String)(t)));
    });
    svg.append(s("line", { class: "axis", x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b }));
    o.xTicks.forEach((t) => {
      svg.append(s("text", { x: px(t), y: H - m.b + 16, "text-anchor": "middle" }, (o.xFmt || String)(t)));
    });
    if (o.xLabel) svg.append(s("text", { class: "t-ink2", x: m.l + (W - m.l - m.r) / 2, y: H - 6, "text-anchor": "middle" }, o.xLabel));
    if (o.yLabel) svg.append(s("text", { class: "t-ink2", x: m.l, y: 12, "text-anchor": "start" }, o.yLabel));
    host.append(svg);
    return { svg, W, H, m, px, py };
  }
  function refLines(f, o) {
    (o.refLines || []).forEach((r) => {
      const y = f.py(r.y);
      f.svg.append(s("line", { x1: f.m.l, x2: f.W - f.m.r, y1: y, y2: y, stroke: "var(--ink-2)", "stroke-width": 1, "stroke-dasharray": "5 4", opacity: 0.8 }));
      const left = r.align === "start";
      f.svg.append(s("text", { class: "t-ink2", x: left ? f.m.l + 6 : f.W - f.m.r - 4, y: y - 5, "text-anchor": left ? "start" : "end" }, r.label));
    });
  }

  /* ---------- line chart with crosshair + tooltip ---------- */
  function lineChart(host, o) {
    const hidden = o.hidden || new Set();
    const visible = o.series.filter((sr) => !hidden.has(sr.key));
    const f = frame(host, o);
    const { svg, py, px, m, W, H } = f;
    refLines(f, o);
    if (o.vline) {
      svg.append(s("line", { x1: px(o.vline.x), x2: px(o.vline.x), y1: m.t, y2: H - m.b, stroke: "var(--ink-3)", "stroke-width": 1, "stroke-dasharray": "2 3" }));
      svg.append(s("text", { x: px(o.vline.x) + 5, y: m.t + 10 }, o.vline.label));
    }
    visible.forEach((sr) => {
      if (sr.band) {
        const up = sr.data.map((d) => `${px(d.x)},${py(clamp(d.y + d.sd, o.yDomain[0], o.yDomain[1]))}`);
        const dn = sr.data.slice().reverse().map((d) => `${px(d.x)},${py(clamp(d.y - d.sd, o.yDomain[0], o.yDomain[1]))}`);
        svg.append(s("polygon", { points: [...up, ...dn].join(" "), fill: sr.color, opacity: 0.12 }));
      }
      const path = sr.data.map((d, i) => `${i ? "L" : "M"}${px(d.x).toFixed(1)},${py(d.y).toFixed(1)}`).join("");
      svg.append(s("path", { d: path, fill: "none", stroke: sr.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      if (o.markers) sr.data.forEach((d) => svg.append(s("circle", { cx: px(d.x), cy: py(d.y), r: 4, fill: sr.color, stroke: "var(--surface)", "stroke-width": 2 })));
      const last = sr.data[sr.data.length - 1];
      svg.append(s("circle", { cx: px(last.x), cy: py(last.y), r: 4, fill: sr.color, stroke: "var(--surface)", "stroke-width": 2 }));
    });
    // selective direct labels at line ends; skipped when they would collide (legend + tooltip remain)
    if (o.endLabels && visible.length >= 1 && visible.length <= 4) {
      const ends = visible.map((sr) => ({ sr, y: py(sr.data[sr.data.length - 1].y) })).sort((a, b) => a.y - b.y);
      const ok = ends.every((e, i) => i === 0 || e.y - ends[i - 1].y >= 14);
      if (ok) ends.forEach((e) => svg.append(s("text", { class: "t-ink2", x: px(e.sr.data[e.sr.data.length - 1].x) + 9, y: e.y + 4 }, e.sr.name)));
    }
    // hover layer: crosshair snaps to nearest x, tooltip lists every series
    const xs = [...new Set(visible.flatMap((sr) => sr.data.map((d) => d.x)))].sort((a, b) => a - b);
    const cross = s("g", { visibility: "hidden", "pointer-events": "none" });
    const vl = s("line", { y1: m.t, y2: H - m.b, stroke: "var(--ink-3)", "stroke-width": 1 });
    cross.append(vl);
    const dots = visible.map((sr) => { const c = s("circle", { r: 5, fill: sr.color, stroke: "var(--surface)", "stroke-width": 2 }); cross.append(c); return c; });
    const overlay = s("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent", tabindex: 0, role: "group", "aria-label": (o.label || "chart") + ", use arrow keys to read values" });
    svg.append(cross, overlay);
    let idx = 0;
    function showAt(i, cx, cy) {
      idx = clamp(i, 0, xs.length - 1);
      const x = xs[idx];
      vl.setAttribute("x1", px(x)); vl.setAttribute("x2", px(x));
      const rows = [];
      visible.forEach((sr, k) => {
        const d = sr.data.find((p) => p.x === x);
        if (d) { dots[k].setAttribute("cx", px(x)); dots[k].setAttribute("cy", py(d.y)); dots[k].setAttribute("visibility", "visible"); rows.push({ color: sr.color, name: sr.name, value: (o.valFmt || String)(d.y, sr) }); }
        else dots[k].setAttribute("visibility", "hidden");
      });
      cross.setAttribute("visibility", "visible");
      const box = svg.getBoundingClientRect();
      tip.show(o.xTitle ? o.xTitle(x) : String(x), rows, cx ?? box.left + px(x), cy ?? box.top + m.t + 30);
    }
    function nearest(clientX) {
      const box = svg.getBoundingClientRect();
      const x = clientX - box.left;
      let best = 0, bd = Infinity;
      xs.forEach((v, i) => { const d = Math.abs(px(v) - x); if (d < bd) { bd = d; best = i; } });
      return best;
    }
    const off = () => { cross.setAttribute("visibility", "hidden"); tip.hide(); };
    overlay.addEventListener("pointermove", (e) => showAt(nearest(e.clientX), e.clientX, e.clientY));
    overlay.addEventListener("pointerleave", off);
    overlay.addEventListener("focus", () => showAt(idx));
    overlay.addEventListener("blur", off);
    overlay.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") { e.preventDefault(); showAt(idx + 1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); showAt(idx - 1); }
    });
  }

  /* ---------- scatter with nearest-point hit layer ---------- */
  function scatterChart(host, o) {
    const f = frame(host, o);
    const { svg, px, py, m, W, H } = f;
    const dots = o.points.map((p) => {
      const cx = px(p.x) + (p.dx || 0), cy = py(p.y);
      const c = s("circle", { cx, cy, r: 5, fill: p.color, stroke: "var(--surface)", "stroke-width": 2, opacity: 0.92 });
      svg.append(c);
      return { p, cx, cy, c };
    });
    const ring = s("circle", { r: 9, fill: "none", stroke: "var(--ink)", "stroke-width": 1.5, visibility: "hidden", "pointer-events": "none" });
    const overlay = s("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent", tabindex: 0, role: "group", "aria-label": o.label + ", use arrow keys to step through points" });
    svg.append(ring, overlay);
    let k = 0;
    function focusOn(i, cx, cy) {
      k = i; const d = dots[i];
      ring.setAttribute("cx", d.cx); ring.setAttribute("cy", d.cy); ring.setAttribute("visibility", "visible");
      const box = svg.getBoundingClientRect();
      tip.show(d.p.title, d.p.rows, cx ?? box.left + d.cx, cy ?? box.top + d.cy);
    }
    overlay.addEventListener("pointermove", (e) => {
      const box = svg.getBoundingClientRect();
      const x = e.clientX - box.left, y = e.clientY - box.top;
      let best = -1, bd = Infinity;
      dots.forEach((d, i) => { const dd = (d.cx - x) ** 2 + (d.cy - y) ** 2; if (dd < bd) { bd = dd; best = i; } });
      if (best >= 0 && bd <= 30 * 30) focusOn(best, e.clientX, e.clientY);
      else { ring.setAttribute("visibility", "hidden"); tip.hide(); }
    });
    const off = () => { ring.setAttribute("visibility", "hidden"); tip.hide(); };
    overlay.addEventListener("pointerleave", off);
    overlay.addEventListener("focus", () => dots.length && focusOn(k));
    overlay.addEventListener("blur", off);
    overlay.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); focusOn((k + 1) % dots.length); }
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); focusOn((k + dots.length - 1) % dots.length); }
    });
  }

  /* =====================================================================
     1. Overview
     ===================================================================== */
  const board = D.leaderboard;
  const qnnRow = board.find((r) => r.family === "Quantum");
  const classicalRows = board.filter((r) => r.family === "Classical");
  // 'Best classical' is chosen on validation accuracy (test ROC-AUC never used), as in the notebook,
  // so the headline comparison does not pick a winner by peeking at the test split.
  const bestClassical = classicalRows.reduce((a, b) => (b.val_accuracy > a.val_accuracy ? b : a));
  const bq = D.meta.best_qnn;

  $("#generated").textContent = `Generated ${D.meta.generated} · ${D.meta.n_samples.toLocaleString()} samples`;
  $("#hero-value").textContent = pct(qnnRow.accuracy);
  $("#hero-note").textContent = `Best classical model by validation (${bestClassical.model}) scores ${pct(bestClassical.accuracy)}.`;

  const gap = (qnnRow.accuracy - bestClassical.accuracy) * 100;
  const tiles = [
    { label: "Data", value: D.meta.n_samples.toLocaleString(), note: `${D.meta.n_train} train · ${D.meta.n_val} validation · ${D.meta.n_test} test` },
    { label: "Selected circuit", value: `${bq.n_qubits} qubits · ${bq.n_layers} layers`, note: `${bq.entanglement} entanglement, ${bq.n_params} trainable parameters` },
    { label: "Gap to best classical", value: `${gap >= 0 ? "+" : "−"}${Math.abs(gap).toFixed(1)} pts`, note: `QNN minus ${bestClassical.model}, test accuracy` },
    { label: "Search size", value: `${D.ablation.length} + ${D.classical_search.length}`, note: "QNN configurations + classical configurations tried" },
  ];
  $("#tiles").replaceChildren(...tiles.map((t) => h("div", { class: "tile" },
    h("div", { class: "label", text: t.label }), h("div", { class: "tile-value", text: t.value }), h("div", { class: "tile-note", text: t.note }))));

  // findings computed from the data so they never drift from the charts
  const findings = [];
  const rank = [...board].sort((a, b) => b.accuracy - a.accuracy).findIndex((r) => r.family === "Quantum") + 1;
  findings.push(`The optimized QNN reaches ${pct(qnnRow.accuracy)} test accuracy, ranking ${rank} of ${board.length} models on the test split. The classical model chosen on validation, ${bestClassical.model}, scores ${pct(bestClassical.accuracy)}.`);
  const topTest = board.reduce((a, b) => (b.accuracy > a.accuracy ? b : a));
  if (topTest.family === "Classical" && topTest.model !== bestClassical.model) findings.push(`${topTest.model} has the highest raw test score (${pct(topTest.accuracy)}), but it was not the validation winner, so it is not used as the headline baseline.`);
  const bestBy = (ent) => Math.max(...D.ablation.filter((r) => r.entanglement === ent).map((r) => r["Val Accuracy"]));
  const ents = ["none", "linear", "ring"].filter((e) => D.ablation.some((r) => r.entanglement === e));
  findings.push(`Best validation accuracy by entanglement: ${ents.map((e) => `${e} ${pct(bestBy(e))}`).join(", ")}.`);
  const sweep = D.noise.gate, maxP = Math.max(...sweep.map((r) => r.Strength)), p02 = 0.2;
  const at = (t, p) => (sweep.find((r) => r.Noise === t && Math.abs(r.Strength - p) < 1e-9) || {}).Accuracy;
  const ranked = NOISE_TYPES.map((t) => ({ t, a: at(t, p02) })).filter((r) => r.a != null).sort((a, b) => a.a - b.a);
  if (ranked.length) findings.push(`At gate-noise strength ${p02}, ${ranked[0].t.toLowerCase()} noise hurts most (${pct(ranked[0].a)} accuracy) and ${ranked[ranked.length - 1].t.toLowerCase()} noise hurts least (${pct(ranked[ranked.length - 1].a)}); the noise-free QNN scores ${pct(D.noise.clean_qnn_accuracy)}.`);
  const shots = D.noise.shots.filter((r) => r.Shots !== "exact"), exact = D.noise.shots.find((r) => r.Shots === "exact");
  const enough = shots.find((r) => r["Mean Accuracy"] >= exact["Mean Accuracy"] - 0.01);
  if (enough) findings.push(`With only ${shots[0].Shots} shots accuracy drops to ${pct(shots[0]["Mean Accuracy"])}; from about ${enough.Shots} shots it is within 1 point of the exact value.`);
  $("#findings").replaceChildren(...findings.map((t) => h("li", { text: t })));

  /* =====================================================================
     2. Leaderboard (horizontal bars)
     ===================================================================== */
  const METRIC_LABEL = { accuracy: "Accuracy", f1: "F1 score", roc_auc: "ROC-AUC", precision: "Precision", recall: "Recall" };
  let metric = "accuracy";
  legend($("#legend-family"), [{ name: "Classical", color: COLOR.Classical, kind: "box" }, { name: "Quantum (QNN)", color: COLOR.Quantum, kind: "box" }]);

  function renderLeaderboard() {
    const host = $("#chart-leaderboard");
    host.replaceChildren();
    const rows = [...board].sort((a, b) => b[metric] - a[metric]);
    const W = Math.max(host.clientWidth, 320), pitch = 32, bar = 18, m = { l: 150, r: 64, t: 6, b: 30 };
    const H = m.t + rows.length * pitch + m.b;
    const px = lin(0, 1, m.l, W - m.r);
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": `${METRIC_LABEL[metric]} on the held-out test split by model` });
    svg.append(s("defs", {}, s("pattern", { id: "hatch-q", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
      s("rect", { width: 6, height: 6, fill: "var(--s2)" }), s("line", { x1: 0, y1: 0, x2: 0, y2: 6, stroke: "var(--surface)", "stroke-width": 2 }))));
    [0, 0.25, 0.5, 0.75, 1].forEach((t) => {
      svg.append(s("line", { class: "grid", x1: px(t), x2: px(t), y1: m.t, y2: H - m.b }));
      svg.append(s("text", { x: px(t), y: H - m.b + 16, "text-anchor": "middle" }, t === 0 ? "0" : t.toFixed(2)));
    });
    svg.append(s("line", { class: "axis", x1: px(0), x2: px(0), y1: m.t, y2: H - m.b }));
    rows.forEach((r, i) => {
      const y = m.t + i * pitch + (pitch - bar) / 2, w = Math.max(px(r[metric]) - px(0), 0), rad = Math.min(4, w);
      // 4px rounded data end, square at the baseline
      const d = `M${px(0)},${y} h${w - rad} a${rad},${rad} 0 0 1 ${rad},${rad} v${bar - 2 * rad} a${rad},${rad} 0 0 1 -${rad},${rad} h-${w - rad} z`;
      const hit = s("rect", { class: "row-hit", x: 0, y: m.t + i * pitch, width: W, height: pitch, tabindex: 0, role: "img", "aria-label": `${r.model}: ${METRIC_LABEL[metric]} ${num(r[metric])}` });
      const showTip = (cx, cy) => tip.show(r.model,
        ["accuracy", "f1", "roc_auc", "precision", "recall"].map((k) => ({ name: METRIC_LABEL[k], value: num(r[k]) })), cx, cy);
      hit.addEventListener("pointermove", (e) => showTip(e.clientX, e.clientY));
      hit.addEventListener("pointerleave", tip.hide);
      hit.addEventListener("focus", () => { const b = hit.getBoundingClientRect(); showTip(b.left + 220, b.top); });
      hit.addEventListener("blur", tip.hide);
      svg.append(hit, s("path", { d, class: "bar " + (r.family === "Quantum" ? "bar-q" : "bar-c"), "pointer-events": "none" }));
      svg.append(s("text", { class: "t-ink", x: m.l - 10, y: y + bar / 2 + 4, "text-anchor": "end" }, r.model));
      svg.append(s("text", { class: "t-ink", x: px(r[metric]) + 8, y: y + bar / 2 + 4 }, num(r[metric])));
    });
    host.append(svg);
  }
  tableViews["card-leaderboard"] = () => ({
    cols: [{ key: "model", label: "Model" }, { key: "family", label: "Family" },
      ...["val_accuracy", "accuracy", "precision", "recall", "f1", "roc_auc"].map((k) => ({ key: k, label: k === "val_accuracy" ? "Val accuracy" : METRIC_LABEL[k], num: true, fmt: (v) => num(v) }))],
    rows: [...board].sort((a, b) => b[metric] - a[metric]),
  });
  $("#metric-select").addEventListener("change", (e) => { metric = e.target.value; renderLeaderboard(); refreshTableView("card-leaderboard"); });

  /* =====================================================================
     3. Decision surfaces (canvas small multiples)
     ===================================================================== */
  let pointsSplit = "test";
  legend($("#legend-class"), [{ name: "Class 0 (outer ring)", color: COLOR.class0, kind: "dot" }, { name: "Class 1 (inner ring)", color: COLOR.class1, kind: "dot" }]);
  const G = D.meta.grid, LIM = D.meta.lim;
  const surfaceCanvases = [];

  function buildSurfaceGrid() {
    const grid = $("#surface-grid");
    grid.replaceChildren();
    surfaceCanvases.length = 0;
    board.forEach((r) => {
      const canvas = h("canvas", { role: "img", "aria-label": `${r.model} decision surface, test accuracy ${pct(r.accuracy)}` });
      const card = h("div", { class: "surface-card" + (r.family === "Quantum" ? " is-qnn" : "") },
        h("div", { class: "surface-title" }, h("span", { text: r.model }), h("span", { text: pct(r.accuracy) })), canvas);
      grid.append(card);
      surfaceCanvases.push({ canvas, name: r.model });
      canvas.addEventListener("pointermove", (e) => {
        const b = canvas.getBoundingClientRect();
        const fx = (e.clientX - b.left) / b.width, fy = (e.clientY - b.top) / b.height;
        const gx = clamp(Math.round(fx * (G - 1)), 0, G - 1), gy = clamp(Math.round((1 - fy) * (G - 1)), 0, G - 1);
        const p = D.surfaces[r.model][gy][gx] / 100;
        tip.show(r.model, [
          { name: "x₁, x₂", value: `${((fx * 2 - 1) * LIM).toFixed(2)}, ${((1 - fy) * 2 * LIM - LIM).toFixed(2)}` },
          { name: "P(class 1)", value: p.toFixed(2) },
          { name: "Predicted class", value: p >= 0.5 ? "1" : "0" }], e.clientX, e.clientY);
      });
      canvas.addEventListener("pointerleave", tip.hide);
    });
    drawSurfaces();
  }
  function mixHex(a, b, t) { return a.map((v, i) => v + (b[i] - v) * t); }
  function parseColor(str) {
    const c = document.createElement("canvas").getContext("2d");
    c.fillStyle = str; const v = c.fillStyle;
    if (v.startsWith("#")) return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
    return v.match(/\d+/g).slice(0, 3).map(Number);
  }
  function drawSurfaces() {
    const mid = parseColor(css("--mid")), c0 = parseColor(css("--s1")), c1 = parseColor(css("--s2"));
    const ink = parseColor(css("--ink")), surf = css("--surface");
    const pts = pointsSplit === "none" ? null : D.points[pointsSplit];
    surfaceCanvases.forEach(({ canvas, name }) => {
      const dpr = window.devicePixelRatio || 1, size = Math.max(Math.round(canvas.clientWidth * dpr), 80);
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext("2d"), img = ctx.createImageData(size, size), grid = D.surfaces[name];
      const prob = new Float32Array(size * size);
      for (let y = 0; y < size; y++) {
        const gy = (1 - y / (size - 1)) * (G - 1), y0 = Math.min(Math.floor(gy), G - 2), ty = gy - y0;
        for (let x = 0; x < size; x++) {
          const gx = (x / (size - 1)) * (G - 1), x0 = Math.min(Math.floor(gx), G - 2), tx = gx - x0;
          const p = (grid[y0][x0] * (1 - tx) * (1 - ty) + grid[y0][x0 + 1] * tx * (1 - ty) + grid[y0 + 1][x0] * (1 - tx) * ty + grid[y0 + 1][x0 + 1] * tx * ty) / 100;
          prob[y * size + x] = p;
          // diverging: class-0 blue <-> neutral midpoint <-> class-1 orange (tints so points stay readable)
          const t = Math.abs(2 * p - 1) * 0.6;
          const col = mixHex(mid, p < 0.5 ? c0 : c1, t), o = (y * size + x) * 4;
          img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
        }
      }
      for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) { // decision boundary p = 0.5
        const here = prob[y * size + x] >= 0.5;
        if (here !== (prob[y * size + x + 1] >= 0.5) || here !== (prob[(y + 1) * size + x] >= 0.5)) {
          const o = (y * size + x) * 4; img.data[o] = ink[0]; img.data[o + 1] = ink[1]; img.data[o + 2] = ink[2];
        }
      }
      ctx.putImageData(img, 0, 0);
      if (pts) {
        const sx = (v) => ((v + LIM) / (2 * LIM)) * size, sy = (v) => (1 - (v + LIM) / (2 * LIM)) * size;
        pts.x.forEach((p, i) => {
          ctx.beginPath(); ctx.arc(sx(p[0]), sy(p[1]), 2.8 * dpr, 0, 6.283);
          ctx.fillStyle = pts.y[i] ? css("--s2") : css("--s1"); ctx.fill();
          ctx.lineWidth = 1.2 * dpr; ctx.strokeStyle = surf; ctx.stroke();
        });
      }
    });
  }
  $("#points-select").addEventListener("change", (e) => { pointsSplit = e.target.value; drawSurfaces(); });

  /* =====================================================================
     4. Learning curves
     ===================================================================== */
  const L = D.learning;
  $("#training-sub").textContent = `${L.title}; weights from epoch ${L.best_epoch} (lowest validation loss) are kept. Epoch 0 is the untrained circuit.`;
  const lcSeries = (a, b) => [
    { key: "train", name: "Train", color: COLOR.train, data: L.history[a].map((y, x) => ({ x, y })) },
    { key: "val", name: "Validation", color: COLOR.val, data: L.history[b].map((y, x) => ({ x, y })) },
  ];
  const epochs = L.history.train_loss.length - 1;
  const epochTicks = Array.from({ length: Math.floor(epochs / 5) + 1 }, (_, i) => i * 5);
  const legendTV = [{ key: "train", name: "Train", color: COLOR.train }, { key: "val", name: "Validation", color: COLOR.val }];
  legend($("#legend-loss"), legendTV); legend($("#legend-acc"), legendTV);
  function renderLearning() {
    const maxLoss = Math.max(...L.history.train_loss, ...L.history.val_loss);
    const topLoss = Math.ceil(maxLoss * 10) / 10;
    lineChart($("#chart-loss"), { label: "Training and validation loss per epoch", series: lcSeries("train_loss", "val_loss"), xDomain: [0, epochs], yDomain: [0, topLoss],
      xTicks: epochTicks, yTicks: [0, topLoss / 2, topLoss], yFmt: (v) => v.toFixed(2), xLabel: "Epoch", height: 240, margin: { r: 70 }, endLabels: true,
      vline: { x: L.best_epoch, label: "selected epoch" }, xTitle: (x) => `Epoch ${x}`, valFmt: (v) => v.toFixed(4) });
    lineChart($("#chart-acc"), { label: "Training and validation accuracy per epoch", series: lcSeries("train_acc", "val_acc"), xDomain: [0, epochs], yDomain: [0.4, 1],
      xTicks: epochTicks, yTicks: [0.4, 0.6, 0.8, 1], yFmt: (v) => v.toFixed(1), xLabel: "Epoch", height: 240, margin: { r: 70 }, endLabels: true,
      vline: { x: L.best_epoch, label: "selected epoch" }, xTitle: (x) => `Epoch ${x}`, valFmt: (v) => pct(v) });
  }
  const learningTable = (a, b) => () => ({
    cols: [{ key: "epoch", label: "Epoch", num: true }, { key: "train", label: "Train", num: true, fmt: (v) => num(v, 4) }, { key: "val", label: "Validation", num: true, fmt: (v) => num(v, 4) }],
    rows: L.history[a].map((v, i) => ({ epoch: i, train: v, val: L.history[b][i] })),
  });
  tableViews["card-loss"] = learningTable("train_loss", "val_loss");
  tableViews["card-acc"] = learningTable("train_acc", "val_acc");

  /* =====================================================================
     5. Circuit design (scatter + sortable table) and classical tuning
     ===================================================================== */
  let ablX = "Circuit Depth", ablQ = "all", sortKey = "Val Accuracy", sortDir = "desc";
  legend($("#legend-ent"), ["none", "linear", "ring"].map((e) => ({ key: e, name: e === "none" ? "No entanglement" : e[0].toUpperCase() + e.slice(1) + " CNOTs", color: COLOR[e], kind: "dot" })));
  const ablRows = () => D.ablation.filter((r) => ablQ === "all" || String(r.n_qubits) === ablQ);
  const entName = (e) => (e === "none" ? "No entanglement" : e);

  function renderAblationChart() {
    const rows = ablRows();
    const xs = rows.map((r) => r[ablX]);
    const xMax = Math.max(...xs, 1), xMin = Math.min(...xs, 0);
    const step = xMax > 12 ? 4 : 2, xTicks = [];
    for (let t = Math.floor(xMin / step) * step; t <= xMax + step; t += step) xTicks.push(t);
    const offs = { none: -8, linear: 0, ring: 8 };
    scatterChart($("#chart-ablation"), {
      label: `Validation accuracy against ${ablX.toLowerCase()} for each QNN configuration`, height: 320, margin: { l: 56 },
      xDomain: [xTicks[0], xTicks[xTicks.length - 1]], yDomain: [0.4, 1], xTicks, yTicks: [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], yFmt: (v) => v.toFixed(1),
      xLabel: ablX, yLabel: "Validation accuracy",
      points: rows.map((r) => ({
        x: r[ablX], y: r["Val Accuracy"], color: COLOR[r.entanglement], dx: offs[r.entanglement],
        title: `${r.n_qubits} qubits · ${r.n_layers} layers · ${entName(r.entanglement)}`,
        rows: [{ name: "Val accuracy", value: num(r["Val Accuracy"], 4) }, { name: "Val ROC-AUC", value: num(r["Val ROC-AUC"], 4) },
          { name: "Learning rate", value: String(r.learning_rate) }, { name: "Parameters", value: String(r["Trainable Parameters"]) },
          { name: "CNOT gates", value: String(r["CNOT Gates"]) }, { name: "Depth", value: String(r["Circuit Depth"]) }, { name: "Best epoch", value: String(r["Best Epoch"]) }],
      })),
    });
  }
  const ablCols = [
    { key: "n_qubits", label: "Qubits", num: true }, { key: "n_layers", label: "Layers", num: true },
    { key: "entanglement", label: "Entanglement", fmt: entName }, { key: "learning_rate", label: "Learn. rate", num: true, fmt: (v) => String(v) },
    { key: "Trainable Parameters", label: "Params", num: true }, { key: "CNOT Gates", label: "CNOTs", num: true }, { key: "Circuit Depth", label: "Depth", num: true },
    { key: "Best Epoch", label: "Best epoch", num: true }, { key: "Val Accuracy", label: "Val accuracy", num: true, fmt: (v) => num(v, 4) }, { key: "Val ROC-AUC", label: "Val ROC-AUC", num: true, fmt: (v) => num(v, 4) },
  ];
  tableViews["card-ablation"] = () => ({ cols: ablCols, rows: [...ablRows()].sort((a, b) => b["Val Accuracy"] - a["Val Accuracy"]) });
  function renderAblationTable() {
    const rows = [...ablRows()].sort((a, b) => {
      const va = a[sortKey], vb = b[sortKey], c = typeof va === "string" ? va.localeCompare(vb) : va - vb;
      return sortDir === "asc" ? c : -c;
    });
    const top = Math.max(...rows.map((r) => r["Val Accuracy"]));
    $("#ablation-table").replaceChildren(...buildTable(ablCols, rows, {
      sortable: true, sortKey, sortDir, bestIndex: rows.findIndex((r) => r["Val Accuracy"] === top),
      onSort: (k) => { sortDir = sortKey === k && sortDir === "desc" ? "asc" : "desc"; sortKey = k; renderAblationTable(); },
    }));
    $("#ablation-count").textContent = `${rows.length} configurations`;
  }
  function renderAblation() { renderAblationChart(); renderAblationTable(); }
  $("#ablation-x").addEventListener("change", (e) => { ablX = e.target.value; renderAblationChart(); refreshTableView("card-ablation"); });
  $("#ablation-qubits").addEventListener("change", (e) => { ablQ = e.target.value; renderAblation(); refreshTableView("card-ablation"); });

  function renderClassicalTable() {
    const by = new Map();
    D.classical_search.forEach((r) => { if (!by.has(r.Model)) by.set(r.Model, []); by.get(r.Model).push(r); });
    const rows = [...by.entries()].map(([model, list]) => {
      const accs = list.map((r) => r["Val Accuracy"]), best = list.reduce((a, b) => (b["Val Accuracy"] > a["Val Accuracy"] ? b : a));
      return { model, configs: list.length, worst: Math.min(...accs), mean: accs.reduce((a, b) => a + b, 0) / accs.length, best: Math.max(...accs),
        params: best.Parameters.replace(/[{}']/g, "") };
    }).sort((a, b) => b.best - a.best);
    const cols = [{ key: "model", label: "Model" }, { key: "configs", label: "Configs", num: true },
      { key: "worst", label: "Worst val acc", num: true, fmt: (v) => num(v) }, { key: "mean", label: "Mean val acc", num: true, fmt: (v) => num(v) },
      { key: "best", label: "Best val acc", num: true, fmt: (v) => num(v) }, { key: "params", label: "Best hyperparameters", wrap: true }];
    $("#classical-table").replaceChildren(...buildTable(cols, rows, { bestIndex: 0 }));
  }

  /* =====================================================================
     6. Noise
     ===================================================================== */
  const hiddenNoise = new Set();
  const noiseLegendItems = NOISE_TYPES.map((t) => ({ key: t, name: t, color: COLOR[t] }));
  const strengths = [...new Set(D.noise.gate.map((r) => r.Strength))].sort((a, b) => a - b);
  const noiseSeries = (field) => NOISE_TYPES.map((t) => ({ key: t, name: t, color: COLOR[t],
    data: D.noise.gate.filter((r) => r.Noise === t).sort((a, b) => a.Strength - b.Strength).map((r) => ({ x: r.Strength, y: r[field] })) }));
  const strengthFmt = (x) => `Noise strength p = ${x}`;

  function renderNoise() {
    [["#legend-noise"], ["#legend-noise2"]].forEach(([sel]) => legend($(sel), noiseLegendItems, { hidden: hiddenNoise, onToggle: renderNoise }));
    lineChart($("#chart-noise-acc"), { label: "Held-out test accuracy against gate-noise strength, one line per noise type", series: noiseSeries("Accuracy"), hidden: hiddenNoise,
      xDomain: [0, strengths[strengths.length - 1]], yDomain: [0.4, 1], xTicks: [0, 0.1, 0.2, 0.3, 0.4, 0.5].filter((t) => t <= strengths[strengths.length - 1]), yTicks: [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
      xFmt: (v) => String(v), yFmt: (v) => v.toFixed(1), xLabel: "Noise strength per gate layer", height: 300, markers: true, xTitle: strengthFmt, valFmt: (v) => pct(v),
      refLines: [{ y: D.noise.clean_qnn_accuracy, label: "QNN without noise" }, { y: 0.5, label: "Random guessing", align: "start" }] });
    lineChart($("#chart-noise-conf"), { label: "Mean absolute expectation value against gate-noise strength", series: noiseSeries("Mean |<Z0>|"), hidden: hiddenNoise,
      xDomain: [0, strengths[strengths.length - 1]], yDomain: [0, 1], xTicks: [0, 0.1, 0.2, 0.3, 0.4, 0.5].filter((t) => t <= strengths[strengths.length - 1]), yTicks: [0, 0.25, 0.5, 0.75, 1],
      xFmt: (v) => String(v), yFmt: (v) => v.toFixed(2), xLabel: "Noise strength per gate layer", height: 300, markers: true, xTitle: strengthFmt, valFmt: (v) => v.toFixed(3) });
    refreshTableView("card-noise-acc"); refreshTableView("card-noise-conf");
  }
  const noiseTable = (field) => () => {
    const types = NOISE_TYPES.filter((t) => !hiddenNoise.has(t));
    return { cols: [{ key: "p", label: "Strength", num: true }, ...types.map((t) => ({ key: t, label: t, num: true, fmt: (v) => num(v) }))],
      rows: strengths.map((p) => Object.assign({ p }, ...types.map((t) => ({ [t]: (D.noise.gate.find((r) => r.Noise === t && r.Strength === p) || {})[field] })))) };
  };
  tableViews["card-noise-acc"] = noiseTable("Accuracy");
  tableViews["card-noise-conf"] = noiseTable("Mean |<Z0>|");

  const shotRows = D.noise.shots.filter((r) => r.Shots !== "exact"), exactAcc = D.noise.shots.find((r) => r.Shots === "exact")["Mean Accuracy"];
  function renderShots() {
    const lo = Math.min(...shotRows.map((r) => r["Mean Accuracy"] - r.Std));
    const yMin = Math.floor((lo - 0.02) * 20) / 20;
    const yTicks = []; for (let t = yMin; t <= 1.0001; t += 0.05) yTicks.push(+t.toFixed(2));
    lineChart($("#chart-shots"), { label: "Held-out test accuracy against number of measurement shots", xLog: true,
      series: [{ key: "shots", name: "QNN with finite shots", color: COLOR.shots, band: true, data: shotRows.map((r) => ({ x: r.Shots, y: r["Mean Accuracy"], sd: r.Std })) }],
      xDomain: [shotRows[0].Shots, shotRows[shotRows.length - 1].Shots], yDomain: [yMin, 1], xTicks: shotRows.map((r) => r.Shots), yTicks, yFmt: (v) => v.toFixed(2),
      xLabel: "Shots per prediction (log scale)", height: 300, markers: true, xTitle: (x) => `${x} shots`, valFmt: (v, sr) => pct(v),
      refLines: [{ y: exactAcc, label: "Exact expectation (infinite shots)" }] });
  }
  tableViews["card-shots"] = () => ({ cols: [{ key: "Shots", label: "Shots", num: true }, { key: "Mean Accuracy", label: "Mean accuracy", num: true, fmt: (v) => num(v) }, { key: "Std", label: "Std dev", num: true, fmt: (v) => num(v) }],
    rows: D.noise.shots });

  const archSelect = $("#arch-noise");
  Object.keys(D.noise.architectures).forEach((n) => archSelect.append(h("option", { value: n, text: n })));
  archSelect.value = "Amplitude damping" in D.noise.architectures ? "Amplitude damping" : archSelect.options[0].value;
  function renderArch() {
    const rows = D.noise.architectures[archSelect.value];
    const cols = Object.keys(rows[0]).filter((k) => k.startsWith("p="));
    const ramp = ["--seq-100", "--seq-250", "--seq-400", "--seq-550", "--seq-700"];
    const textOn = ["--ink", "--ink", "--ink", "#ffffff", "#ffffff"];
    const darkMode = css("color-scheme") === "dark";
    const table = $("#arch-table");
    const thead = h("thead", {}, h("tr", {}, h("th", { text: "Circuit" }), h("th", { class: "num", text: "Params" }), cols.map((c) => h("th", { class: "num", text: c }))));
    const tbody = h("tbody", {}, rows.map((r) => h("tr", {}, h("td", { text: r.Model }), h("td", { class: "num", text: String(r.Params) }),
      cols.map((c) => {
        const v = r[c], bin = clamp(Math.floor(((v - 0.5) / 0.5) * 5), 0, 4);   // 0.5 (chance) .. 1.0
        const td = h("td", { class: "cell", text: v.toFixed(3), title: `${r.Model}, ${c}: ${pct(v)}` });
        td.style.background = `var(${ramp[bin]})`;
        td.style.color = darkMode ? (bin >= 3 ? "#0b0b0b" : "#ffffff") : (bin >= 3 ? "#ffffff" : "#0b0b0b");
        return td;
      }))));
    table.replaceChildren(thead, tbody);
  }
  archSelect.addEventListener("change", renderArch);

  /* =====================================================================
     Wiring: theme, resize, initial render
     ===================================================================== */
  function refreshTableView(cardId) {
    const card = document.getElementById(cardId);
    if (card && !$(".table-view", card).hidden) fillTableView(cardId);
  }
  function renderAll() {
    renderLeaderboard(); renderLearning(); renderAblation(); renderNoise(); renderShots(); renderArch(); drawSurfaces();
  }
  const root = document.documentElement;
  const saved = localStorage.getItem("qnn-theme");
  if (saved) root.setAttribute("data-theme", saved);
  $("#theme-toggle").addEventListener("click", () => {
    const dark = root.getAttribute("data-theme") ? root.getAttribute("data-theme") === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("qnn-theme", next); } catch (e) { /* storage may be blocked */ }
    renderAll();
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => renderAll());

  buildSurfaceGrid(); renderClassicalTable(); renderAll();
  let lastW = document.body.clientWidth, timer;
  new ResizeObserver(() => {
    if (document.body.clientWidth === lastW) return;
    lastW = document.body.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(renderAll, 120);
  }).observe(document.body);
})();
