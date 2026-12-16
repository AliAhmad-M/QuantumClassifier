/* QNN dashboard: dependency-free JS reading window.DASHBOARD_DATA (data.js). */
(function () {
  "use strict";
  const D = window.DASHBOARD_DATA;
  if (!D) {
    document.body.textContent = "data.js not found. Run: python src/export.py";
    return;
  }

  /* ---------- tiny DOM helpers (all text passes through textContent) ---------- */
  const SVGNS = "http://www.w3.org/2000/svg";
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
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
  const pct = (v, d = 1) => (v == null ? "-" : (v * 100).toFixed(d) + "%");
  const num = (v, d = 3) => (v == null ? "-" : Number(v).toFixed(d));
  const lin = (d0, d1, r0, r1) => (v) => (d1 === d0 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function wireSegmented(containerSel, initial, onChange) {
    const root = $(containerSel);
    const buttons = $$("button", root);
    function setVal(val) {
      buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === String(val))));
    }
    buttons.forEach((b) => {
      b.addEventListener("click", () => {
        if (b.getAttribute("aria-pressed") === "true") return;
        setVal(b.dataset.value);
        onChange(b.dataset.value);
      });
    });
    setVal(initial);
  }

  /* ---------- entity colours: follow the entity, never its rank ---------- */
  const COLOR = {
    Classical: "var(--s1)", Quantum: "var(--s2)",
    class0: "var(--s1)", class1: "var(--s2)",
    train: "var(--s1)", val: "var(--s2)",
    none: "var(--s1)", linear: "var(--s2)", ring: "var(--s3)",
    Depolarizing: "var(--s1)", "Bit flip": "var(--s2)", "Phase damping": "var(--s3)", "Amplitude damping": "var(--s4)",
    shots: "var(--s1)",
    refGood: "var(--s3)",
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
      const keyCls = it.kind === "dot" ? "key-dot" : it.kind === "box" ? "key-box" : it.kind === "tick" ? "key-tick" : "key-line";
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

  /* ---------- table builder ---------- */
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
  $$(".card .table-toggle").forEach((btn) => {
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

  /* ---------- shared SVG chart frame ---------- */
  function frame(host, o) {
    host.replaceChildren();
    const W = Math.max(host.clientWidth, 280), H = o.height || 280;
    const m = Object.assign({ l: 50, r: 18, t: o.yLabel ? 30 : 20, b: 42 }, o.margin);
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": o.label });
    const px = o.xLog
      ? ((a, b) => (v) => m.l + ((Math.log10(v) - Math.log10(a)) / (Math.log10(b) - Math.log10(a))) * (W - m.l - m.r))(o.xDomain[0], o.xDomain[1])
      : lin(o.xDomain[0], o.xDomain[1], m.l, W - m.r);
    const py = lin(o.yDomain[0], o.yDomain[1], H - m.b, m.t);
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
      if (r.y == null || r.y < o.yDomain[0] || r.y > o.yDomain[1]) return;
      const y = f.py(r.y);
      const stroke = r.color || "var(--ink-2)";
      f.svg.append(s("line", {
        x1: f.m.l, x2: f.W - f.m.r, y1: y, y2: y,
        stroke, "stroke-width": 1.2, "stroke-dasharray": r.dash || "5 4", opacity: 0.85,
      }));
      const left = r.align === "start";
      const below = r.below != null ? r.below : y < f.m.t + 16;
      const lbl = s("text", {
        x: left ? f.m.l + 6 : f.W - f.m.r - 4,
        y: below ? y + 13 : y - 5,
        "text-anchor": left ? "start" : "end",
        fill: r.color || "var(--ink-2)",
        style: `fill:${r.color || "var(--ink-2)"}; font-weight:500`,
      }, r.label);
      f.svg.append(lbl);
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
      const vx = px(o.vline.x);
      const anchorEnd = vx > W - m.r - 95;
      svg.append(s("line", { x1: vx, x2: vx, y1: m.t, y2: H - m.b, stroke: "var(--ink-3)", "stroke-width": 1.2, "stroke-dasharray": "3 3" }));
      svg.append(s("text", {
        class: "t-ink2",
        x: anchorEnd ? vx - 6 : vx + 6,
        y: m.t + 12,
        "text-anchor": anchorEnd ? "end" : "start",
      }, o.vline.label));
    }
    if (!visible.length) {
      svg.append(s("text", { class: "t-ink2", x: m.l + (W - m.l - m.r) / 2, y: m.t + (H - m.t - m.b) / 2, "text-anchor": "middle" },
        "All series hidden — click a legend pill to show."));
      return;
    }
    visible.forEach((sr) => {
      if (sr.band) {
        const up = sr.data.map((d) => `${px(d.x)},${py(clamp(d.y + d.sd, o.yDomain[0], o.yDomain[1]))}`);
        const dn = sr.data.slice().reverse().map((d) => `${px(d.x)},${py(clamp(d.y - d.sd, o.yDomain[0], o.yDomain[1]))}`);
        svg.append(s("polygon", { points: [...up, ...dn].join(" "), fill: sr.color, opacity: 0.14 }));
      }
      const path = sr.data.map((d, i) => `${i ? "L" : "M"}${px(d.x).toFixed(1)},${py(d.y).toFixed(1)}`).join("");
      svg.append(s("path", { d: path, fill: "none", stroke: sr.color, "stroke-width": 2.2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      if (o.markers) sr.data.forEach((d) => svg.append(s("circle", { cx: px(d.x), cy: py(d.y), r: 3.8, fill: sr.color, stroke: "var(--surface)", "stroke-width": 1.8 })));
      const last = sr.data[sr.data.length - 1];
      svg.append(s("circle", { cx: px(last.x), cy: py(last.y), r: 4.2, fill: sr.color, stroke: "var(--surface)", "stroke-width": 2 }));
    });
    if (o.endLabels && visible.length >= 1 && visible.length <= 4) {
      const ends = visible.map((sr) => ({ sr, y: py(sr.data[sr.data.length - 1].y) })).sort((a, b) => a.y - b.y);
      const ok = ends.every((e, i) => i === 0 || e.y - ends[i - 1].y >= 14);
      if (ok) ends.forEach((e) => svg.append(s("text", { class: "t-ink2", x: px(e.sr.data[e.sr.data.length - 1].x) + 9, y: e.y + 4 }, e.sr.name)));
    }
    const xs = [...new Set(visible.flatMap((sr) => sr.data.map((d) => d.x)))].sort((a, b) => a - b);
    if (!xs.length) return;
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
        if (d) {
          dots[k].setAttribute("cx", px(x)); dots[k].setAttribute("cy", py(d.y)); dots[k].setAttribute("visibility", "visible");
          const val = d.sd != null ? `${(o.valFmt || String)(d.y, sr)} ± ${(d.sd * 100).toFixed(1)}%` : (o.valFmt || String)(d.y, sr);
          rows.push({ color: sr.color, name: sr.name, value: val });
        } else {
          dots[k].setAttribute("visibility", "hidden");
        }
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
      if (p.highlight) {
        svg.append(s("circle", { cx, cy, r: 9.5, fill: "none", stroke: p.color, "stroke-width": 1.8, "stroke-dasharray": "3 2", opacity: 0.9 }));
      }
      const c = s("circle", { cx, cy, r: p.highlight ? 6 : 5, fill: p.color, stroke: "var(--surface)", "stroke-width": 2, opacity: 0.94 });
      svg.append(c);
      return { p, cx, cy, c };
    });
    const ring = s("circle", { r: 10, fill: "none", stroke: "var(--ink)", "stroke-width": 1.6, visibility: "hidden", "pointer-events": "none" });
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
      if (best >= 0 && bd <= 34 * 34) focusOn(best, e.clientX, e.clientY);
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
  const board = [...D.leaderboard].sort((a, b) => (b.accuracy - a.accuracy) || (b.roc_auc - a.roc_auc) || (b.f1 - a.f1));
  const qnnRow = board.find((r) => r.family === "Quantum");
  const classicalRows = board.filter((r) => r.family === "Classical");
  // Match optimize.py selection rule: highest Val Accuracy, breaking ties by Val ROC-AUC
  const bestClassical = classicalRows.reduce((a, b) => {
    const da = (b.val_accuracy ?? 0) - (a.val_accuracy ?? 0);
    if (Math.abs(da) > 1e-9) return da > 0 ? b : a;
    return (b.val_roc_auc ?? b.roc_auc ?? 0) > (a.val_roc_auc ?? a.roc_auc ?? 0) ? b : a;
  });
  const bq = D.meta.best_qnn;
  const dsLabel = D.meta.dataset || "Havlíček et al. (2019) 2D ad-hoc";

  $("#generated").textContent = `${dsLabel} · ${D.meta.n_samples.toLocaleString()} samples · updated ${D.meta.generated}`;
  $("#dataset-pill").textContent = D.meta.gap != null
    ? `${dsLabel} (gap = ${D.meta.gap}, label noise = ${D.meta.noise ?? 0})`
    : dsLabel;
  $("#hero-value").textContent = pct(qnnRow.accuracy);
  $("#hero-note").textContent = `Outperforms validation-selected classical winner (${bestClassical.model}: ${pct(bestClassical.accuracy)}) on held-out test data.`;

  const gap = (qnnRow.accuracy - bestClassical.accuracy) * 100;
  const deltaEl = $("#hero-delta");
  deltaEl.textContent = `${gap >= 0 ? "+" : "−"}${Math.abs(gap).toFixed(1)} pts vs ${bestClassical.model}`;
  deltaEl.classList.toggle("is-neg", gap < 0);

  $("#hero-mini").replaceChildren(
    ...[
      { label: "Val Acc", value: pct(qnnRow.val_accuracy) },
      { label: "Test ROC-AUC", value: num(qnnRow.roc_auc, 4) },
      { label: "Test F1", value: num(qnnRow.f1, 4) },
    ].map((m) => h("div", { class: "mini-stat" },
      h("span", { class: "mini-label", text: m.label }),
      h("span", { class: "mini-val", text: m.value }),
    ))
  );

  const tiles = [
    { label: "Dataset split", value: D.meta.n_samples.toLocaleString(), note: `${D.meta.n_train} train · ${D.meta.n_val} val · ${D.meta.n_test} test (stratified 70/15/15)` },
    { label: "Winning circuit", value: `${bq.n_qubits}q · ${bq.n_layers} layers`, note: `${bq.entanglement} entanglement · ${bq.n_params} trainable angles · LR ${bq.learning_rate}` },
    { label: "Quantum advantage", value: `${gap >= 0 ? "+" : "−"}${Math.abs(gap).toFixed(1)} pts`, note: `Test accuracy vs ${bestClassical.model} (Val ${pct(bestClassical.val_accuracy)} → Test ${pct(bestClassical.accuracy)})`, good: gap > 0 },
    { label: "Hyperparameter search", value: `${D.ablation.length} QNN + ${D.classical_search.length} CL`, note: "Configurations evaluated on validation before test scoring" },
  ];
  $("#tiles").replaceChildren(...tiles.map((t) => h("div", { class: "tile" },
    h("div", { class: "label", text: t.label }),
    h("div", { class: "tile-value" + (t.good ? " is-good" : ""), text: t.value }),
    h("div", { class: "tile-note", text: t.note }))));

  // Findings computed dynamically from the data
  const findings = [];
  const rank = board.findIndex((r) => r.family === "Quantum") + 1;
  findings.push(
    `The optimized QNN (${bq.n_qubits} qubits, ${bq.n_layers} layers, ${bq.entanglement} entanglement) achieves ${pct(qnnRow.accuracy)} test accuracy (ROC-AUC ${num(qnnRow.roc_auc, 4)}), ranking #${rank} of ${board.length} models. The validation-selected classical baseline (${bestClassical.model}) scores ${pct(bestClassical.accuracy)} (ROC-AUC ${num(bestClassical.roc_auc, 4)}).`
  );
  const topTestClassical = classicalRows.reduce((a, b) => (b.accuracy > a.accuracy ? b : a));
  if (topTestClassical.model !== bestClassical.model) {
    findings.push(`${topTestClassical.model} has the highest raw classical test accuracy (${pct(topTestClassical.accuracy)}), but ${bestClassical.model} won on validation (${pct(bestClassical.val_accuracy)}) and is kept as the unbiased baseline.`);
  }
  const bestBy = (ent) => Math.max(...D.ablation.filter((r) => r.entanglement === ent).map((r) => r["Val Accuracy"]));
  const ents = ["none", "linear", "ring"].filter((e) => D.ablation.some((r) => r.entanglement === e));
  findings.push(`Peak validation accuracy by entanglement pattern: ${ents.map((e) => `${e} ${pct(bestBy(e))}`).join(" · ")}.`);

  const sweep = D.noise.gate, p02 = 0.2;
  const at = (t, p) => (sweep.find((r) => r.Noise === t && Math.abs(r.Strength - p) < 1e-9) || {}).Accuracy;
  const ranked = NOISE_TYPES.map((t) => ({ t, a: at(t, p02) })).filter((r) => r.a != null).sort((a, b) => a.a - b.a);
  if (ranked.length) {
    const worstVal = ranked[0].a, bestVal = ranked[ranked.length - 1].a;
    const worstList = ranked.filter((r) => Math.abs(r.a - worstVal) < 1e-9).map((r) => r.t.toLowerCase()).join(" and ");
    const bestList = ranked.filter((r) => Math.abs(r.a - bestVal) < 1e-9).map((r) => r.t.toLowerCase()).join(" and ");
    findings.push(`At gate-noise strength p = ${p02}, ${worstList} degrades accuracy most (${pct(worstVal)}), while ${bestList} retains ${pct(bestVal)} (noise-free QNN: ${pct(D.noise.clean_qnn_accuracy)}).`);
  }
  const shots = D.noise.shots.filter((r) => r.Shots !== "exact"), exact = D.noise.shots.find((r) => r.Shots === "exact");
  const enough = shots.find((r) => r["Mean Accuracy"] >= exact["Mean Accuracy"] - 0.01);
  if (shots.length && exact) {
    const tail = enough ? `by ${enough.Shots} shots it is within 1 point of the exact expectation (${pct(exact["Mean Accuracy"])}).` : `exact expectation reaches ${pct(exact["Mean Accuracy"])}.`;
    findings.push(`Under finite measurement shots, ${shots[0].Shots} shots still achieves ${pct(shots[0]["Mean Accuracy"])} mean accuracy; ${tail}`);
  }
  $("#findings").replaceChildren(...findings.map((t) => h("li", { text: t })));

  /* =====================================================================
     2. Leaderboard (horizontal bars with validation tick marker)
     ===================================================================== */
  const METRIC_LABEL = { accuracy: "Accuracy", f1: "F1 score", roc_auc: "ROC-AUC", precision: "Precision", recall: "Recall" };
  let metric = "accuracy";

  function updateLeaderboardLegend() {
    const items = [
      { name: "Quantum (QNN)", color: COLOR.Quantum, kind: "box" },
      { name: "Classical", color: COLOR.Classical, kind: "box" },
    ];
    if (metric === "accuracy") items.push({ name: "Val accuracy marker", color: "var(--ink)", kind: "tick" });
    legend($("#legend-family"), items);
  }

  function sortedBoard() {
    return [...board].sort((a, b) => (b[metric] - a[metric]) || (b.roc_auc - a.roc_auc) || (b.accuracy - a.accuracy));
  }

  function renderLeaderboard() {
    updateLeaderboardLegend();
    $("#leaderboard-title").textContent = `Held-out test ${METRIC_LABEL[metric].toLowerCase()} by model`;
    const host = $("#chart-leaderboard");
    host.replaceChildren();
    const rows = sortedBoard();
    const W = Math.max(host.clientWidth, 340), pitch = 36, bar = 20, m = { l: 178, r: 68, t: 8, b: 30 };
    const H = m.t + rows.length * pitch + m.b;
    const px = lin(0, 1, m.l, W - m.r);
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": `${METRIC_LABEL[metric]} on the held-out test split by model` });
    svg.append(s("defs", {}, s("pattern", { id: "hatch-q", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
      s("rect", { width: 6, height: 6, fill: "var(--s2)" }), s("line", { x1: 0, y1: 0, x2: 0, y2: 6, stroke: "var(--surface)", "stroke-width": 2 }))));
    [0, 0.25, 0.5, 0.75, 1].forEach((t) => {
      svg.append(s("line", { class: "grid", x1: px(t), x2: px(t), y1: m.t, y2: H - m.b }));
      svg.append(s("text", { x: px(t), y: H - m.b + 16, "text-anchor": "middle" }, t === 0 ? "0%" : Math.round(t * 100) + "%"));
    });
    svg.append(s("line", { class: "axis", x1: px(0), x2: px(0), y1: m.t, y2: H - m.b }));
    rows.forEach((r, i) => {
      const y = m.t + i * pitch + (pitch - bar) / 2, w = Math.max(px(r[metric]) - px(0), 0), rad = Math.min(5, w);
      const d = `M${px(0)},${y} h${w - rad} a${rad},${rad} 0 0 1 ${rad},${rad} v${bar - 2 * rad} a${rad},${rad} 0 0 1 -${rad},${rad} h-${w - rad} z`;
      const hit = s("rect", { class: "row-hit", x: 0, y: m.t + i * pitch, width: W, height: pitch, rx: 6, tabindex: 0, role: "img", "aria-label": `#${i + 1} ${r.model}: ${METRIC_LABEL[metric]} ${num(r[metric])}` });
      const showTip = (cx, cy) => tip.show(`#${i + 1} · ${r.model} (${r.family})`, [
        { name: "Val accuracy", value: pct(r.val_accuracy) },
        ...["accuracy", "f1", "roc_auc", "precision", "recall"].map((k) => ({
          name: "Test " + METRIC_LABEL[k].toLowerCase(),
          value: k === "accuracy" ? pct(r[k]) : num(r[k], 4),
          color: k === metric ? (r.family === "Quantum" ? COLOR.Quantum : COLOR.Classical) : null,
        })),
      ], cx, cy);
      hit.addEventListener("pointermove", (e) => showTip(e.clientX, e.clientY));
      hit.addEventListener("pointerleave", tip.hide);
      hit.addEventListener("focus", () => { const b = hit.getBoundingClientRect(); showTip(b.left + 220, b.top); });
      hit.addEventListener("blur", tip.hide);
      svg.append(hit, s("path", { d, class: "bar " + (r.family === "Quantum" ? "bar-q" : "bar-c"), "pointer-events": "none" }));
      if (metric === "accuracy" && r.val_accuracy != null) {
        const vx = px(r.val_accuracy);
        svg.append(s("line", { x1: vx, x2: vx, y1: y - 2, y2: y + bar + 2, stroke: "var(--ink)", "stroke-width": 2, "stroke-linecap": "round", opacity: 0.72, "pointer-events": "none" }));
      }
      svg.append(s("text", { x: 18, y: y + bar / 2 + 4, "text-anchor": "end" }, `#${i + 1}`));
      svg.append(s("text", { class: r.family === "Quantum" ? "t-bold" : "t-ink", x: m.l - 10, y: y + bar / 2 + 4, "text-anchor": "end" }, r.model));
      svg.append(s("text", { class: r.family === "Quantum" ? "t-bold" : "t-ink", x: px(r[metric]) + 8, y: y + bar / 2 + 4 },
        metric === "accuracy" ? pct(r[metric]) : num(r[metric], 3)));
    });
    host.append(svg);
  }
  tableViews["card-leaderboard"] = () => ({
    cols: [
      { key: "model", label: "Model" },
      { key: "family", label: "Family" },
      { key: "val_accuracy", label: "Val acc", num: true, fmt: (v) => pct(v) },
      { key: "accuracy", label: "Test acc", num: true, fmt: (v) => pct(v) },
      { key: "roc_auc", label: "ROC-AUC", num: true, fmt: (v) => num(v, 4) },
      { key: "f1", label: "F1", num: true, fmt: (v) => num(v, 4) },
      { key: "precision", label: "Precision", num: true, fmt: (v) => num(v, 4) },
      { key: "recall", label: "Recall", num: true, fmt: (v) => num(v, 4) },
    ],
    rows: sortedBoard(),
  });
  wireSegmented("#metric-segmented", metric, (val) => { metric = val; renderLeaderboard(); refreshTableView("card-leaderboard"); });

  /* =====================================================================
     3. Decision surfaces (canvas small multiples with hover crosshair)
     ===================================================================== */
  let pointsSplit = "test";
  legend($("#legend-class"), [
    { name: D.meta.gap != null ? `Class 0 (⟨O⟩ ≤ −${D.meta.gap})` : "Class 0", color: COLOR.class0, kind: "dot" },
    { name: D.meta.gap != null ? `Class 1 (⟨O⟩ ≥ +${D.meta.gap})` : "Class 1", color: COLOR.class1, kind: "dot" },
  ]);
  const G = D.meta.grid, LIM = D.meta.lim;
  const surfaceCanvases = [];

  function buildSurfaceGrid() {
    const grid = $("#surface-grid");
    grid.replaceChildren();
    surfaceCanvases.length = 0;
    board.forEach((r) => {
      const canvas = h("canvas", { role: "img", "aria-label": `${r.model} decision surface, test accuracy ${pct(r.accuracy)}` });
      const card = h("div", { class: "surface-card" + (r.family === "Quantum" ? " is-qnn" : "") },
        h("div", { class: "surface-head" },
          h("span", { class: "surface-name", text: r.model }),
          h("span", { class: "surface-score", text: pct(r.accuracy) }),
        ),
        h("div", { class: "surface-sub" },
          h("span", { text: r.family }),
          h("span", { text: `Val ${pct(r.val_accuracy)} · AUC ${num(r.roc_auc, 3)}` }),
        ),
        h("div", { class: "surface-canvas-wrap" }, canvas),
        h("div", { class: "surface-axes" },
          h("span", { text: "−π" }), h("span", { text: "x₁" }), h("span", { text: "+π" }),
        ),
      );
      grid.append(card);
      const entry = { canvas, name: r.model, baseImg: null };
      surfaceCanvases.push(entry);
      canvas.addEventListener("pointermove", (e) => {
        const b = canvas.getBoundingClientRect();
        const fx = clamp((e.clientX - b.left) / b.width, 0, 1);
        const fy = clamp((e.clientY - b.top) / b.height, 0, 1);
        const gx = clamp(Math.round(fx * (G - 1)), 0, G - 1);
        const gy = clamp(Math.round((1 - fy) * (G - 1)), 0, G - 1);
        const p = D.surfaces[r.model][gy][gx] / 100;
        const x1 = (fx * 2 - 1) * LIM, x2 = (1 - fy * 2) * LIM;
        if (entry.baseImg) {
          const ctx = canvas.getContext("2d");
          ctx.putImageData(entry.baseImg, 0, 0);
          const cx = fx * canvas.width, cy = fy * canvas.height;
          ctx.save();
          ctx.strokeStyle = css("--ink");
          ctx.globalAlpha = 0.45;
          ctx.lineWidth = Math.max(1, window.devicePixelRatio || 1);
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(cx, 0); ctx.lineTo(cx, canvas.height);
          ctx.moveTo(0, cy); ctx.lineTo(canvas.width, cy);
          ctx.stroke();
          ctx.restore();
        }
        tip.show(r.model, [
          { name: "(x₁, x₂)", value: `${x1.toFixed(2)}, ${x2.toFixed(2)}` },
          { name: "P(class 1)", value: p.toFixed(2), color: p >= 0.5 ? COLOR.class1 : COLOR.class0 },
          { name: "Predicted class", value: p >= 0.5 ? "Class 1" : "Class 0" },
        ], e.clientX, e.clientY);
      });
      canvas.addEventListener("pointerleave", () => {
        if (entry.baseImg) canvas.getContext("2d").putImageData(entry.baseImg, 0, 0);
        tip.hide();
      });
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
    surfaceCanvases.forEach((entry) => {
      const { canvas, name } = entry;
      const dpr = window.devicePixelRatio || 1, size = Math.max(Math.round(canvas.clientWidth * dpr), 96);
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext("2d"), img = ctx.createImageData(size, size), grid = D.surfaces[name];
      const prob = new Float32Array(size * size);
      for (let y = 0; y < size; y++) {
        const gy = (1 - y / (size - 1)) * (G - 1), y0 = Math.min(Math.floor(gy), G - 2), ty = gy - y0;
        for (let x = 0; x < size; x++) {
          const gx = (x / (size - 1)) * (G - 1), x0 = Math.min(Math.floor(gx), G - 2), tx = gx - x0;
          const p = (grid[y0][x0] * (1 - tx) * (1 - ty) + grid[y0][x0 + 1] * tx * (1 - ty) + grid[y0 + 1][x0] * (1 - tx) * ty + grid[y0 + 1][x0 + 1] * tx * ty) / 100;
          prob[y * size + x] = p;
          const t = Math.abs(2 * p - 1) * 0.58;
          const col = mixHex(mid, p < 0.5 ? c0 : c1, t), o = (y * size + x) * 4;
          img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
        }
      }
      for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
        const here = prob[y * size + x] >= 0.5;
        if (here !== (prob[y * size + x + 1] >= 0.5) || here !== (prob[(y + 1) * size + x] >= 0.5)) {
          const o = (y * size + x) * 4; img.data[o] = ink[0]; img.data[o + 1] = ink[1]; img.data[o + 2] = ink[2];
        }
      }
      ctx.putImageData(img, 0, 0);
      if (pts) {
        const sx = (v) => ((v + LIM) / (2 * LIM)) * size, sy = (v) => (1 - (v + LIM) / (2 * LIM)) * size;
        const radius = (pointsSplit === "train" ? 2.1 : 2.9) * dpr;
        pts.x.forEach((p, i) => {
          ctx.beginPath(); ctx.arc(sx(p[0]), sy(p[1]), radius, 0, 6.283);
          ctx.fillStyle = pts.y[i] ? css("--s2") : css("--s1"); ctx.fill();
          ctx.lineWidth = 1.1 * dpr; ctx.strokeStyle = surf; ctx.stroke();
        });
      }
      entry.baseImg = ctx.getImageData(0, 0, size, size);
    });
  }
  wireSegmented("#points-segmented", pointsSplit, (val) => { pointsSplit = val; drawSurfaces(); });

  /* =====================================================================
     4. Learning curves
     ===================================================================== */
  const L = D.learning;
  $("#training-sub").textContent = `Reference QNN (${L.title}); weights from epoch ${L.best_epoch} (lowest validation loss) are selected. Epoch 0 is the untrained circuit.`;
  const lcSeries = (a, b) => [
    { key: "train", name: "Train", color: COLOR.train, data: L.history[a].map((y, x) => ({ x, y })) },
    { key: "val", name: "Validation", color: COLOR.val, data: L.history[b].map((y, x) => ({ x, y })) },
  ];
  const epochs = L.history.train_loss.length - 1;
  const epochStep = epochs > 20 ? 5 : 2;
  const epochTicks = [];
  for (let e = 0; e <= epochs; e += epochStep) epochTicks.push(e);
  if (epochTicks[epochTicks.length - 1] !== epochs) epochTicks.push(epochs);
  const legendTV = [{ key: "train", name: "Train", color: COLOR.train }, { key: "val", name: "Validation", color: COLOR.val }];
  legend($("#legend-loss"), legendTV); legend($("#legend-acc"), legendTV);

  function renderLearning() {
    const maxLoss = Math.max(...L.history.train_loss, ...L.history.val_loss);
    const topLoss = Math.ceil(maxLoss * 5) / 5;
    const lossTicks = [0, topLoss * 0.25, topLoss * 0.5, topLoss * 0.75, topLoss];
    lineChart($("#chart-loss"), {
      label: "Training and validation loss per epoch", series: lcSeries("train_loss", "val_loss"),
      xDomain: [0, epochs], yDomain: [0, topLoss], xTicks: epochTicks, yTicks: lossTicks,
      yFmt: (v) => v.toFixed(2), xLabel: "Epoch", height: 250, margin: { r: 72 }, endLabels: true,
      vline: { x: L.best_epoch, label: `selected (ep ${L.best_epoch})` }, xTitle: (x) => `Epoch ${x}`, valFmt: (v) => v.toFixed(4),
    });
    const minAcc = Math.min(...L.history.train_acc, ...L.history.val_acc);
    const accLo = minAcc < 0.4 ? Math.floor(minAcc * 10) / 10 : 0.4;
    const accTicks = [];
    for (let t = accLo; t <= 1.001; t += 0.2) accTicks.push(+t.toFixed(1));
    if (accTicks[accTicks.length - 1] < 1) accTicks.push(1.0);
    lineChart($("#chart-acc"), {
      label: "Training and validation accuracy per epoch", series: lcSeries("train_acc", "val_acc"),
      xDomain: [0, epochs], yDomain: [accLo, 1.03], xTicks: epochTicks, yTicks: accTicks,
      yFmt: (v) => Math.round(v * 100) + "%", xLabel: "Epoch", height: 250, margin: { r: 72 }, endLabels: true,
      vline: { x: L.best_epoch, label: `selected (ep ${L.best_epoch})` }, xTitle: (x) => `Epoch ${x}`, valFmt: (v) => pct(v),
    });
  }
  const learningTable = (a, b) => () => ({
    cols: [
      { key: "epoch", label: "Epoch", num: true },
      { key: "train", label: "Train", num: true, fmt: (v) => num(v, 4) },
      { key: "val", label: "Validation", num: true, fmt: (v) => num(v, 4) },
    ],
    rows: L.history[a].map((v, i) => ({ epoch: i, train: v, val: L.history[b][i] })),
  });
  tableViews["card-loss"] = learningTable("train_loss", "val_loss");
  tableViews["card-acc"] = learningTable("train_acc", "val_acc");

  /* =====================================================================
     5. Circuit design (sortable table) and classical tuning
     ===================================================================== */
  let ablQ = "all", sortKey = "Val Accuracy", sortDir = "desc";
  const ablRows = () => D.ablation.filter((r) => ablQ === "all" || String(r.n_qubits) === ablQ);
  const entName = (e) => (e === "none" ? "No entanglement" : e);
  const isWinningCfg = (r) => r.n_qubits === bq.n_qubits && r.n_layers === bq.n_layers && r.entanglement === bq.entanglement && Math.abs(r.learning_rate - bq.learning_rate) < 1e-9;

  const ablCols = [
    { key: "n_qubits", label: "Qubits", num: true },
    { key: "n_layers", label: "Layers", num: true },
    { key: "entanglement", label: "Entanglement", fmt: entName },
    { key: "learning_rate", label: "LR", num: true, fmt: (v) => String(v) },
    { key: "Trainable Parameters", label: "Params", num: true },
    { key: "CNOT Gates", label: "CNOTs", num: true },
    { key: "Circuit Depth", label: "Depth", num: true },
    { key: "Best Epoch", label: "Best ep", num: true },
    { key: "Val Accuracy", label: "Val acc", num: true, fmt: (v) => pct(v, 2) },
    { key: "Val ROC-AUC", label: "Val ROC-AUC", num: true, fmt: (v) => num(v, 4) },
  ];
  function renderAblationTable() {
    const rows = [...ablRows()].sort((a, b) => {
      const va = a[sortKey], vb = b[sortKey];
      const c = typeof va === "string" ? va.localeCompare(vb) : va - vb;
      if (c !== 0) return sortDir === "asc" ? c : -c;
      return b["Val ROC-AUC"] - a["Val ROC-AUC"];
    });
    const bestIdx = rows.findIndex(isWinningCfg);
    $("#ablation-table").replaceChildren(...buildTable(ablCols, rows, {
      sortable: true, sortKey, sortDir, bestIndex: bestIdx >= 0 ? bestIdx : 0,
      onSort: (k) => { sortDir = sortKey === k && sortDir === "desc" ? "asc" : "desc"; sortKey = k; renderAblationTable(); },
    }));
    $("#ablation-count").textContent = `${rows.length} configurations`;
  }
  function renderAblation() { renderAblationTable(); }
  wireSegmented("#ablation-q-segmented", ablQ, (val) => { ablQ = val; renderAblation(); });

  function renderClassicalTable() {
    const by = new Map();
    D.classical_search.forEach((r) => { if (!by.has(r.Model)) by.set(r.Model, []); by.get(r.Model).push(r); });
    const rows = [...by.entries()].map(([model, list]) => {
      const accs = list.map((r) => r["Val Accuracy"]);
      const best = list.reduce((a, b) => {
        const d = b["Val Accuracy"] - a["Val Accuracy"];
        return Math.abs(d) > 1e-9 ? (d > 0 ? b : a) : (b["Val ROC-AUC"] > a["Val ROC-AUC"] ? b : a);
      });
      return {
        model, configs: list.length,
        worst: Math.min(...accs),
        mean: accs.reduce((a, b) => a + b, 0) / accs.length,
        best: best["Val Accuracy"],
        auc: best["Val ROC-AUC"],
        params: best.Parameters.replace(/[{}']/g, ""),
      };
    }).sort((a, b) => (b.best - a.best) || (b.auc - a.auc));
    const cols = [
      { key: "model", label: "Model" },
      { key: "configs", label: "Configs", num: true },
      { key: "worst", label: "Worst val", num: true, fmt: (v) => pct(v) },
      { key: "mean", label: "Mean val", num: true, fmt: (v) => pct(v) },
      { key: "best", label: "Best val", num: true, fmt: (v) => pct(v) },
      { key: "auc", label: "Best ROC-AUC", num: true, fmt: (v) => num(v, 4) },
      { key: "params", label: "Best hyperparameters", wrap: true },
    ];
    $("#classical-table").replaceChildren(...buildTable(cols, rows, { bestIndex: 0 }));
  }

  /* =====================================================================
     6. Noise
     ===================================================================== */
  const hiddenNoise = new Set();
  const noiseLegendItems = NOISE_TYPES.map((t) => ({ key: t, name: t, color: COLOR[t] }));
  const strengths = [...new Set(D.noise.gate.map((r) => r.Strength))].sort((a, b) => a - b);
  const noiseSeries = (field) => NOISE_TYPES.map((t) => ({
    key: t, name: t, color: COLOR[t],
    data: D.noise.gate.filter((r) => r.Noise === t).sort((a, b) => a.Strength - b.Strength).map((r) => ({ x: r.Strength, y: r[field] })),
  }));
  const strengthFmt = (x) => `Noise strength p = ${x}`;

  function renderNoise() {
    [["#legend-noise"], ["#legend-noise2"]].forEach(([sel]) => legend($(sel), noiseLegendItems, { hidden: hiddenNoise, onToggle: renderNoise }));
    const maxS = strengths[strengths.length - 1];
    const xTicks = [0, 0.1, 0.2, 0.3, 0.4, 0.5].filter((t) => t <= maxS + 1e-9);
    const closeRef = Math.abs(D.noise.clean_qnn_accuracy - bestClassical.accuracy) < 0.08;
    lineChart($("#chart-noise-acc"), {
      label: "Held-out test accuracy against gate-noise strength, one line per noise type",
      series: noiseSeries("Accuracy"), hidden: hiddenNoise,
      xDomain: [0, maxS], yDomain: [0.4, 1.05], xTicks, yTicks: [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0],
      xFmt: (v) => String(v), yFmt: (v) => Math.round(v * 100) + "%",
      xLabel: "Noise strength per gate layer (p)", height: 300, markers: true,
      xTitle: strengthFmt, valFmt: (v) => pct(v),
      refLines: [
        { y: D.noise.clean_qnn_accuracy, label: `QNN clean (${pct(D.noise.clean_qnn_accuracy)})`, align: "end", below: false },
        { y: bestClassical.accuracy, label: `${bestClassical.model} clean (${pct(bestClassical.accuracy)})`, color: COLOR.refGood, dash: "3 3", align: closeRef ? "start" : "end", below: closeRef },
        { y: 0.5, label: "Random guessing (50%)", align: "start", below: false },
      ],
    });
    lineChart($("#chart-noise-conf"), {
      label: "Mean absolute expectation value against gate-noise strength",
      series: noiseSeries("Mean |<Z0>|"), hidden: hiddenNoise,
      xDomain: [0, maxS], yDomain: [0, 1.02], xTicks, yTicks: [0, 0.25, 0.5, 0.75, 1],
      xFmt: (v) => String(v), yFmt: (v) => v.toFixed(2),
      xLabel: "Noise strength per gate layer (p)", height: 300, markers: true,
      xTitle: strengthFmt, valFmt: (v) => v.toFixed(3),
    });
    refreshTableView("card-noise-acc"); refreshTableView("card-noise-conf");
  }
  const noiseTable = (field) => () => {
    const types = NOISE_TYPES.filter((t) => !hiddenNoise.has(t));
    return {
      cols: [{ key: "p", label: "Strength p", num: true }, ...types.map((t) => ({ key: t, label: t, num: true, fmt: (v) => field === "Accuracy" ? pct(v) : num(v) }))],
      rows: strengths.map((p) => Object.assign({ p }, ...types.map((t) => ({ [t]: (D.noise.gate.find((r) => r.Noise === t && r.Strength === p) || {})[field] })))),
    };
  };
  tableViews["card-noise-acc"] = noiseTable("Accuracy");
  tableViews["card-noise-conf"] = noiseTable("Mean |<Z0>|");

  const shotRows = D.noise.shots.filter((r) => r.Shots !== "exact");
  const exactAcc = D.noise.shots.find((r) => r.Shots === "exact")["Mean Accuracy"];
  function renderShots() {
    const lo = Math.min(bestClassical.accuracy, ...shotRows.map((r) => r["Mean Accuracy"] - r.Std));
    const yMin = Math.max(0.4, Math.floor((lo - 0.03) * 20) / 20);
    const step = (1 - yMin) > 0.25 ? 0.1 : 0.05;
    const yTicks = [];
    for (let t = yMin; t <= 1.0001; t += step) yTicks.push(+t.toFixed(2));
    if (yTicks[yTicks.length - 1] < 1) yTicks.push(1.0);
    const closeRef = Math.abs(exactAcc - bestClassical.accuracy) < 0.06;
    lineChart($("#chart-shots"), {
      label: "Held-out test accuracy against number of measurement shots", xLog: true,
      series: [{ key: "shots", name: "QNN (mean ± 1 SD)", color: COLOR.shots, band: true, data: shotRows.map((r) => ({ x: r.Shots, y: r["Mean Accuracy"], sd: r.Std })) }],
      xDomain: [shotRows[0].Shots, shotRows[shotRows.length - 1].Shots], yDomain: [yMin, 1.02],
      xTicks: shotRows.map((r) => r.Shots), yTicks, yFmt: (v) => Math.round(v * 100) + "%",
      xLabel: "Shots per prediction (log scale)", height: 300, markers: true,
      xTitle: (x) => `${x} shots`, valFmt: (v) => pct(v),
      refLines: [
        { y: exactAcc, label: `Exact expectation (${pct(exactAcc)})`, align: "end", below: false },
        { y: bestClassical.accuracy, label: `${bestClassical.model} clean (${pct(bestClassical.accuracy)})`, color: COLOR.refGood, dash: "3 3", align: "start", below: closeRef },
      ],
    });
  }
  tableViews["card-shots"] = () => ({
    cols: [
      { key: "Shots", label: "Shots", num: true },
      { key: "Mean Accuracy", label: "Mean acc", num: true, fmt: (v) => pct(v) },
      { key: "Std", label: "Std dev", num: true, fmt: (v) => num(v, 4) },
    ],
    rows: D.noise.shots,
  });

  const archNoiseKeys = Object.keys(D.noise.architectures);
  let archNoise = archNoiseKeys.includes("Amplitude damping") ? "Amplitude damping" : archNoiseKeys[0];
  const archSeg = $("#arch-noise-segmented");
  archNoiseKeys.forEach((n) => archSeg.append(h("button", { type: "button", "data-value": n, "aria-pressed": String(n === archNoise), text: n })));
  wireSegmented("#arch-noise-segmented", archNoise, (val) => { archNoise = val; renderArch(); });

  function renderArch() {
    const rows = D.noise.architectures[archNoise];
    const cols = Object.keys(rows[0]).filter((k) => k.startsWith("p="));
    const ramp = ["--seq-100", "--seq-250", "--seq-400", "--seq-550", "--seq-700"];
    const darkMode = css("color-scheme") === "dark";
    const table = $("#arch-table");
    const thead = h("thead", {}, h("tr", {}, h("th", { text: "Circuit" }), h("th", { class: "num", text: "Params" }), cols.map((c) => h("th", { class: "num", text: c }))));
    const tbody = h("tbody", {}, rows.map((r) => h("tr", {}, h("td", { text: r.Model }), h("td", { class: "num", text: String(r.Params) }),
      cols.map((c) => {
        const v = r[c], bin = clamp(Math.floor(((v - 0.5) / 0.5) * 5), 0, 4);
        const td = h("td", { class: "cell", text: pct(v, 1), title: `${r.Model}, ${c}: ${pct(v, 2)}` });
        td.style.background = `var(${ramp[bin]})`;
        td.style.color = darkMode ? (bin >= 4 ? "#0b0f17" : "#f8fafc") : (bin >= 2 ? "#ffffff" : "#0f172a");
        return td;
      }))));
    table.replaceChildren(thead, tbody);
  }

  /* =====================================================================
     Wiring: theme toggle, scroll-spy nav, resize, initial render
     ===================================================================== */
  function refreshTableView(cardId) {
    const card = document.getElementById(cardId);
    if (card && !$(".table-view", card).hidden) fillTableView(cardId);
  }
  function renderAll() {
    renderLeaderboard(); renderLearning(); renderAblation(); renderNoise(); renderShots(); renderArch(); drawSurfaces();
  }

  const root = document.documentElement;
  const themeBtn = $("#theme-toggle");
  function isDark() {
    return root.getAttribute("data-theme")
      ? root.getAttribute("data-theme") === "dark"
      : window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  function syncThemeBtn() {
    const dark = isDark();
    themeBtn.textContent = dark ? "Light" : "Dark";
    themeBtn.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  }
  const saved = localStorage.getItem("qnn-theme");
  if (saved) root.setAttribute("data-theme", saved);
  syncThemeBtn();
  themeBtn.addEventListener("click", () => {
    const next = isDark() ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("qnn-theme", next); } catch (e) { /* ignore */ }
    syncThemeBtn();
    renderAll();
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { syncThemeBtn(); renderAll(); });

  // Active nav highlight via IntersectionObserver
  const navLinks = $$(".nav a[data-section]");
  const sections = navLinks.map((a) => document.getElementById(a.dataset.section)).filter(Boolean);
  if ("IntersectionObserver" in window && sections.length) {
    const io = new IntersectionObserver((entries) => {
      const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
      if (!visible.length) return;
      const activeId = visible[0].target.id;
      navLinks.forEach((a) => a.classList.toggle("is-active", a.dataset.section === activeId));
    }, { rootMargin: "-20% 0px -65% 0px", threshold: [0, 0.25, 0.5] });
    sections.forEach((sec) => io.observe(sec));
  }

  buildSurfaceGrid(); renderClassicalTable(); renderAll();
  let lastW = document.body.clientWidth, timer;
  new ResizeObserver(() => {
    if (document.body.clientWidth === lastW) return;
    lastW = document.body.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(renderAll, 120);
  }).observe(document.body);
})();
