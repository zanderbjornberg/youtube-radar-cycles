(function () {
  "use strict";
  const D = window.RADAR;
  const Y0 = 2006, Y1 = 2032, FULL = Y1 - Y0;
  const COLOR = { games: "#ff7ab6", "3d": "#ffa45c", code: "#5fd4ff", science: "#ffd166", anim: "#a88bff", zosya: "#3ef2b5", lane: "#8aa4c8" };
  const PHASE_BANDS = [[70, 100, "ПИК"], [45, 70, "ПОДЪЁМ"], [20, 45, "СПАД"], [0, 20, "ДНО"]];
  const KIND_TEXT = {
    obs: "Наблюдение · реальные метрики",
    est: "Оценка · модель, метрик нет",
    catalog: "Каталог · метрик нет",
    fc: "Прогноз · сценарий, не факт",
    zosya: "Линия Зоси · оценка аналитика",
    lane: "Соседняя ниша · оценка аналитика"
  };

  const $ = (id) => document.getElementById(id);
  const chartEl = $("chart"), svg = $("svg"), tip = $("tip"), detail = $("detail");
  const spanEl = $("span"), spanOut = $("spanOut");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Show the complete registry on first load; chips remain available to hide a series.
  const state = { center: (Y0 + Y1) / 2, span: 26, sine: true, kinds: { obs: true, est: true, catalog: true, fc: true, zosya: true }, fmt: "all", group: "all", q: "", selected: null };

  // ---- данные ----
  const points = D.points;
  const kindKey = (p) => (p.kind === "lane" ? "zosya" : p.kind);
  const zosyaPoint = points.find((p) => p.kind === "zosya");
  const lanes = points.filter((p) => p.kind === "lane" || p.kind === "zosya");

  // среднее по месяцам (только наблюдения, оценки и прогнозы), сглаженное за 12 месяцев
  const NM = (Y1 - Y0) * 12;
  const sum = new Float64Array(NM), cnt = new Float64Array(NM);
  points.forEach((p) => {
    if (p.kind === "zosya" || p.kind === "lane") return;
    const [y, m] = p.ym.split("-").map(Number);
    const idx = (y - Y0) * 12 + (m - 1);
    if (idx >= 0 && idx < NM) { sum[idx] += p.y; cnt[idx] += 1; }
  });
  const meanCurve = [];
  for (let i = 0; i < NM; i++) {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - 6); j <= Math.min(NM - 1, i + 6); j++) { s += sum[j]; c += cnt[j]; }
    if (c > 0) meanCurve.push([Y0 + i / 12 + 1 / 24, s / c]);
  }

  // ---- утилиты ----
  function yearsWord(n) {
    const isInt = Math.abs(n - Math.round(n)) < 1e-9;
    const v = isInt ? Math.round(n) : n;
    const txt = isInt ? String(v) : v.toFixed(1);
    if (!isInt) return txt + " года";
    const d10 = v % 10, d100 = v % 100;
    if (d10 === 1 && d100 !== 11) return txt + " год";
    if (d10 >= 2 && d10 <= 4 && (d100 < 12 || d100 > 14)) return txt + " года";
    return txt + " лет";
  }
  function fmtNum(n) {
    if (n == null) return "нет";
    if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + " млн";
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + " тыс";
    return String(Math.round(n * 1000) / 1000);
  }
  const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
  function ymText(ym) { const [y, m] = ym.split("-").map(Number); return MONTHS[m - 1] + " " + y; }
  function phaseOf(y) { return y < 20 ? "дно" : y < 45 ? "спуск" : y < 70 ? "подъём" : "пик"; }

  // ---- домен и масштаб ----
  function clampView() {
    state.span = Math.min(FULL, Math.max(0.5, state.span));
    const half = state.span / 2;
    state.center = Math.min(Y1 - half, Math.max(Y0 + half, state.center));
  }
  function domain() { return [state.center - state.span / 2, state.center + state.span / 2]; }

  // ---- фильтрация ----
  function passes(p) {
    if (!state.kinds[kindKey(p)]) return false;
    if (p.kind !== "zosya" && p.kind !== "lane") {
      if (state.fmt !== "all" && p.fmt !== state.fmt && !(state.fmt === "long" && p.fmt === "mixed")) return false;
      if (state.group !== "all" && p.group !== state.group) return false;
    } else if (state.group !== "all" && state.group !== "zosya" && state.group !== "lane") {
      return false;
    }
    if (state.q) {
      const q = state.q.toLowerCase();
      if (!(p.name + " " + p.nameEn).toLowerCase().includes(q)) return false;
    }
    return true;
  }

  // ---- подписи без наложений ----
  const measureCtx = document.createElement("canvas").getContext("2d");
  function prio(p) {
    return { zosya: 0, lane: 1, obs: 2, est: 3, catalog: 4, fc: 5 }[p.kind] ?? 6;
  }
  function placeLabels(vis, plot) {
    measureCtx.font = "500 11.5px -apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif";
    const placed = [];
    const out = [];
    const sorted = vis.slice().sort((a, b) => prio(a.p) - prio(b.p) || b.p.y - a.p.y);
    const H = 14;
    const dys = [0, -14, 14, -28, 28, -42, 42, -56, 56];
    for (const v of sorted) {
      if (out.length >= 10) break;
      const text = v.p.name.length > 46 ? v.p.name.slice(0, 45) + "…" : v.p.name;
      const w = measureCtx.measureText(text).width + 4;
      let found = null;
      for (const side of [1, -1]) {
        for (const dy of dys) {
          const bx = side > 0 ? v.px + 8 : v.px - 8 - w;
          const by = v.py + dy - H / 2;
          if (bx < plot.x0 + 2 || bx + w > plot.x1 - 2 || by < plot.y0 + 2 || by + H > plot.y1 - 2) continue;
          const clash = placed.some((b) => bx < b.x + b.w + 4 && bx + w + 4 > b.x && by < b.y + b.h + 2 && by + H + 2 > b.y);
          if (clash) continue;
          found = { x: bx, y: by, w, h: H, text, side };
          break;
        }
        if (found) break;
      }
      if (found) { placed.push(found); out.push({ ...found, p: v.p, px: v.px, py: v.py }); }
    }
    return out;
  }

  // ---- отрисовка ----
  let hitList = [];
  let scheduled = false;
  function requestRender() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; render(); });
  }

  function render() {
    clampView();
    const W = chartEl.clientWidth, H = chartEl.clientHeight;
    if (!W || !H) return;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const narrow = W < 640;
    const plot = { x0: narrow ? 62 : 96, x1: W - 16, y0: 16, y1: H - 34 };
    const [d0, d1] = domain();
    const X = (x) => plot.x0 + ((x - d0) / (d1 - d0)) * (plot.x1 - plot.x0);
    const Y = (y) => plot.y0 + (1 - y / 100) * (plot.y1 - plot.y0);

    let s = "";

    // полосы фаз
    PHASE_BANDS.forEach(([lo, hi, name], i) => {
      const yt = Y(hi), yb = Y(lo);
      s += `<rect x="${plot.x0}" y="${yt}" width="${plot.x1 - plot.x0}" height="${yb - yt}" fill="${i % 2 ? "#0a1322" : "#0c1729"}"/>`;
      s += `<text x="${plot.x0 - 10}" y="${(yt + yb) / 2 + 3}" text-anchor="end" font-size="${narrow ? 9 : 10.5}" fill="#4f6486" letter-spacing=".08em">${name}</text>`;
    });
    [0, 20, 45, 70, 100].forEach((v) => {
      s += `<line x1="${plot.x0}" x2="${plot.x1}" y1="${Y(v)}" y2="${Y(v)}" stroke="#1d2e49" stroke-dasharray="2 4"/>`;
      s += `<text x="${plot.x0 - 6}" y="${Y(v) + 3.5}" text-anchor="end" font-size="10" fill="#6d83a4">${v}</text>`;
    });

    // ось времени
    const step = state.span <= 1.6 ? 0.25 : state.span <= 4 ? 1 : state.span <= 10 ? 2 : 5;
    const first = Math.ceil(d0 / step) * step;
    for (let t = first; t <= d1 + 1e-9; t += step) {
      const xx = X(t);
      if (xx < plot.x0 || xx > plot.x1) continue;
      s += `<line x1="${xx}" x2="${xx}" y1="${plot.y0}" y2="${plot.y1}" stroke="#15233a"/>`;
      let lbl;
      if (step < 1) {
        const yr = Math.floor(t + 1e-9), mo = Math.round((t - yr) * 12);
        lbl = MONTHS[Math.min(11, mo)] + " " + String(yr).slice(2);
      } else {
        lbl = String(Math.round(t));
      }
      s += `<text x="${xx}" y="${plot.y1 + 18}" text-anchor="middle" font-size="10.5" fill="#6d83a4">${lbl}</text>`;
    }

    // линия «сейчас»
    const nx = X(D.nowX);
    if (nx >= plot.x0 && nx <= plot.x1) {
      s += `<line x1="${nx}" x2="${nx}" y1="${plot.y0}" y2="${plot.y1}" stroke="#a477ff" stroke-opacity=".8" stroke-width="1.5"/>`;
      s += `<text x="${nx}" y="${plot.y1 + 34}" text-anchor="middle" font-size="11" font-weight="700" fill="#a477ff">СЕЙЧАС (2026)</text>`;
    }

    // схема синусоиды: условная волна, не данные
    if (state.sine) {
      const pts = [];
      for (let t = d0; t <= d1 + 1e-9; t += Math.max(0.02, (d1 - d0) / 600)) {
        pts.push([X(t), Y(50 + 38 * Math.sin((2 * Math.PI * (t - Y0)) / 10))]);
      }
      if (pts.length > 1) {
        const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
        const base = plot.y1;
        s += `<defs><linearGradient id="waveG" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#a477ff"/><stop offset=".55" stop-color="#6ee7ff"/><stop offset="1" stop-color="#4fd1ff" stop-opacity=".7"/></linearGradient><linearGradient id="fillG" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#a477ff" stop-opacity=".22"/><stop offset="1" stop-color="#a477ff" stop-opacity="0"/></linearGradient></defs>`;
        s += `<path d="${line} L${pts[pts.length - 1][0].toFixed(1)},${base} L${pts[0][0].toFixed(1)},${base} Z" fill="url(#fillG)"/>`;
        s += `<path d="${line}" fill="none" stroke="url(#waveG)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
        s += `<text x="${plot.x0 + 8}" y="${plot.y1 - 8}" text-anchor="start" font-size="10.5" fill="#8ea2bf">схема волны: условная синусоида, период 10 лет, не данные</text>`;
      }
    }

    // среднее по точкам
    const curve = meanCurve.filter(([x]) => x >= d0 - 0.5 && x <= d1 + 0.5);
    if (curve.length > 1) {
      const path = curve.map(([x, y], i) => `${i ? "L" : "M"}${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(" ");
      s += `<path d="${path}" fill="none" stroke="#6ee7ff" stroke-opacity=".35" stroke-width="10" stroke-linejoin="round"/>`;
      s += `<path d="${path}" fill="none" stroke="#6ee7ff" stroke-opacity=".9" stroke-width="1.6" stroke-linejoin="round"/>`;
    }

    // точки
    const vis = [];
    for (const p of points) {
      if (!passes(p)) continue;
      if (p.x < d0 - 0.6 || p.x > d1 + 0.6) continue;
      vis.push({ p, px: X(p.x), py: Y(p.y) });
    }
    hitList = vis;
    for (const v of vis) {
      const c = COLOR[p_group(v.p)];
      const { p, px, py } = v;
      if (p.kind === "zosya") {
        s += `<circle cx="${px}" cy="${py}" r="18" fill="${c}" fill-opacity=".14"/>`;
        s += `<circle cx="${px}" cy="${py}" r="8" fill="${c}" stroke="#eafff6" stroke-width="2"/>`;
      } else if (p.kind === "lane") {
        s += `<circle cx="${px}" cy="${py}" r="5" fill="${c}" stroke="#0b1322" stroke-width="1.5"/>`;
      } else if (p.kind === "obs") {
        s += `<circle cx="${px}" cy="${py}" r="5.2" fill="${c}" stroke="#f4f9ff" stroke-width="1.2"/>`;
      } else if (p.kind === "fc") {
        s += `<circle cx="${px}" cy="${py}" r="3.6" fill="${c}" fill-opacity=".08" stroke="${c}" stroke-width="1.3" stroke-dasharray="2 2"/>`;
      } else {
        s += `<circle cx="${px}" cy="${py}" r="3.2" fill="${c}" fill-opacity=".55"/>`;
      }
      if (state.selected === p.id) {
        s += `<circle cx="${px}" cy="${py}" r="12" fill="none" stroke="#ffffff" stroke-width="1.6"/>`;
      }
    }

    // подписи
    const labs = placeLabels(vis, plot);
    for (const l of labs) {
      const anchor = l.side > 0 ? "start" : "end";
      const tx = l.side > 0 ? l.x : l.x + l.w;
      const col = l.p.kind === "zosya" ? "#c9ffec" : "#e8eef8";
      s += `<text x="${tx}" y="${l.y + 10.5}" text-anchor="${anchor}" font-size="11.5" font-weight="${l.p.kind === "zosya" ? 650 : 500}" fill="${col}" stroke="#060c17" stroke-width="3" paint-order="stroke" stroke-linejoin="round">${esc(l.text)}</text>`;
    }

    svg.innerHTML = s;
    $("visibleCount").textContent = `Видно точек: ${vis.length} из ${points.length} · ${labs.length} подписей · окно ${ymText(yearToYM(d0))} — ${ymText(yearToYM(d1))}`;
    svg._geom = { plot, X, Y, d0, d1 };
  }

  function yearToYM(y) {
    const yr = Math.floor(y + 1e-9);
    const m = Math.min(12, Math.max(1, Math.round((y - yr) * 12) + 1));
    return `${yr}-${String(m).padStart(2, "0")}`;
  }
  function p_group(p) { return p.kind === "zosya" ? "zosya" : p.kind === "lane" ? "lane" : p.group; }

  // ---- всплывающее окошко ----
  function showTip(v) {
    const { p, px, py } = v;
    const meta = p.kind === "lane" || p.kind === "zosya" ? (p.wave || p.phase) : `${p.groupLabel} · ${p.cat}`;
    tip.innerHTML = `<strong>${esc(p.name)}</strong>` +
      (p.nameEn && p.nameEn !== p.name ? `<div class="en">${esc(p.nameEn)}</div>` : "") +
      `<div class="row2">${esc(meta)}</div>` +
      `<div class="row2">${ymText(p.ym)} · позиция <b>${p.y.toFixed(0)}</b>/100 · ${esc(p.phase)}</div>` +
      `<span class="kind">${esc(KIND_TEXT[kindKey(p)] || KIND_TEXT.est)}</span>`;
    tip.style.display = "block";
    const W = chartEl.clientWidth, H = chartEl.clientHeight;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = px + 16, top = py - th - 12;
    if (left + tw > W - 8) left = px - tw - 16;
    if (top < 8) top = py + 16;
    if (top + th > H - 8) top = H - th - 8;
    tip.style.left = Math.max(8, left) + "px";
    tip.style.top = Math.max(8, top) + "px";
  }
  function hideTip() { tip.style.display = "none"; }

  function nearest(mx, my) {
    let best = null, bd = 12 * 12;
    for (const v of hitList) {
      const dx = v.px - mx, dy = v.py - my, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  // ---- детали ----
  function detailHTML(p) {
    if (!p) return `<h3>Данные недоступны</h3><p class="warn">Для выбранной точки нет записи в наборе данных.</p>`;
    const k = kindKey(p);
    const urls = Array.isArray(p.urls) ? p.urls : [];
    let body = "";
    if (p.kind === "obs") {
      body += `<div class="kv">
        <div><small>Просмотры (лучший ролик)</small><b>${fmtNum(p.views)}</b></div>
        <div><small>Подписчики канала</small><b>${fmtNum(p.subs)}</b></div>
        <div><small>Outlier</small><b>${p.outlier == null ? "нет" : p.outlier.toFixed(1) + "×"}</b></div>
        <div><small>Просмотров в день</small><b>${fmtNum(p.vpd)}</b></div>
      </div>`;
      body += urls.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>`).join("");
    } else if (p.kind === "est") {
      body += `<p class="warn">Метрик нет: позиция на волне — результат генератора, не измерение.</p>`;
      body += `<p>${esc(p.status)}</p>`;
      body += urls.slice(0, 2).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>`).join("");
    } else if (p.kind === "catalog") {
      body += `<p class="warn">Это каталожная строка без подтверждённых метрик. Позиция на волне не является измерением.</p>`;
      body += `<p>${esc(p.status)}</p>`;
      body += urls.slice(0, 2).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>`).join("");
    } else if (p.kind === "fc") {
      body += `<p><b>Горизонт:</b> ${esc(p.horizon || "2027–2031")}</p>`;
      body += `<p><b>Допущения:</b> ${esc(p.assumptions)}</p>`;
      body += `<p class="warn">Прогноз, не наблюдение. Позиция рассчитана формулой.</p>`;
    } else {
      body += `<div class="kv">
        <div><small>Позиция</small><b>${p.y.toFixed(0)}/100</b></div>
        <div><small>Статус</small><b>${esc(p.phase)}</b></div>
        <div><small>Уверенность</small><b>${esc(p.conf)}</b></div>
        ${p.prob != null ? `<div><small>Шанс лучшей линии</small><b>${Math.round(p.prob * 100)}%</b></div>` : ""}
        ${p.dies != null ? `<div><small>Шанс «умрёт за 2–3 мес.»</small><b>${Math.round(p.dies * 100)}%</b></div>` : ""}
      </div>`;
      body += `<p>${esc(p.status)}</p>`;
      if (p.assumptions) body += `<p><b>Оценка по критериям:</b> ${esc(p.assumptions)}</p>`;
      body += `<p class="warn">Оценка аналитика по одному сканированию. Не измеренный тренд.</p>`;
    }
    return `<h3>${esc(p.name)}</h3>
      ${p.nameEn && p.nameEn !== p.name ? `<div class="en">${esc(p.nameEn)}</div>` : ""}
      <p>${esc(KIND_TEXT[k] || "")} · ${ymText(p.ym)} · ${esc(p.groupLabel || "")} · формат: ${esc(p.fmt)}</p>
      ${body}`;
  }

  // ---- зося и соседние ниши ----
  function renderZosyaCard() {
    const z = zosyaPoint;
    const others = lanes.filter((p) => p.kind === "lane");
    if (!z) {
      $("zosyaCard").innerHTML = `<div><h2>Линия Зоси</h2><p class="note">В текущем наборе нет отдельной аналитической точки Зоси.</p></div>`;
      return;
    }
    $("zosyaCard").innerHTML = `
      <div class="score">${z.y.toFixed(0)}<small>/100</small></div>
      <div>
        <h2>Где Зося: ${esc(z.name)}</h2>
        <p>Статус: <b>${esc(z.phase)}</b> · уверенность: <b>${esc(z.conf)}</b> · стадия рассчитана аналитиком, не измерена.</p>
        <p>${esc(z.status)}</p>
        <div class="lanes">${others.map((o) => `<span>${esc(o.name)}<b>${o.y.toFixed(0)}</b></span>`).join("")}</div>
        <p class="note">Сильнейший сигнал в этой линии — 3D-канал Exploded Works (5 роликов, 230k–870k просмотров). Зося — 2D на Python: тема та же, производство другое.</p>
      </div>`;
  }

  function renderHonesty() {
    const c = D.counts;
    $("honesty").innerHTML = `
      <span class="pill obs"><i></i><b>${c.obs}</b> наблюдений — реальные метрики</span>
      <span class="pill est"><i></i><b>${c.est}</b> оценок — без метрик</span>
      <span class="pill est"><i></i><b>${c.catalog}</b> каталогов — без метрик</span>
      <span class="pill fc"><i></i><b>${c.fc}</b> прогнозов 2027–2031</span>
      <span class="pill"><i style="background:${COLOR.zosya}"></i><b>${c.zosya + c.lane}</b> точек линии Зоси</span>`;
  }

  function renderLegend() {
    const items = [
      [COLOR.games, "Игровые миры"], [COLOR["3d"], "3D и движки"], [COLOR.code, "Код и симуляции"],
      [COLOR.science, "Наука"], [COLOR.anim, "Анимация и визуал"], [COLOR.zosya, "Зося"]
    ];
    $("legend").innerHTML = items.map(([c, t]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join("") +
      `<span><i style="background:transparent;border:1.5px dashed #8ea2bf"></i>прогноз</span>` +
      `<span><i style="background:transparent;border:1.5px solid #8ea2bf"></i>оценка</span>` +
      `<span><i style="background:#f4f9ff"></i>наблюдение</span>` +
      `<span><i style="background:#6ee7ff;height:3px;width:18px;border-radius:2px"></i>среднее по точкам</span>`;
  }

  function fillGroups() {
    const sel = $("group");
    const seen = new Map();
    D.groups.forEach((g) => seen.set(g.key, g.label));
    sel.innerHTML = `<option value="all">Все группы</option>` +
      [...seen].map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("");
  }

  function updateCounts() {
    $("cObs").textContent = D.counts.obs;
    $("cEst").textContent = D.counts.est;
    $("cCatalog").textContent = D.counts.catalog;
    $("cFc").textContent = D.counts.fc;
  }

  // ---- управление ----
  function setSpan(v) { state.span = v; spanEl.value = state.span; spanOut.textContent = yearsWord(state.span); }

  spanEl.addEventListener("input", () => { setSpan(parseFloat(spanEl.value)); requestRender(); });
  $("zoomIn").addEventListener("click", () => { setSpan(state.span / 1.5); requestRender(); });
  $("zoomOut").addEventListener("click", () => { setSpan(state.span * 1.5); requestRender(); });
  $("goNow").addEventListener("click", () => { state.center = D.nowX; requestRender(); });
  document.querySelectorAll(".presets .chip").forEach((b) => b.addEventListener("click", () => {
    setSpan(parseFloat(b.dataset.span));
    document.querySelectorAll(".presets .chip").forEach((x) => x.classList.toggle("on", x === b));
    requestRender();
  }));
  $("timeline").addEventListener("input", (e) => {
    state.center = parseFloat(e.target.value);
    requestRender();
  });
  $("sineToggle").addEventListener("click", (e) => {
    state.sine = !state.sine;
    e.currentTarget.classList.toggle("on", state.sine);
    requestRender();
  });
  $("goAll").addEventListener("click", () => { setSpan(FULL); state.center = (Y0 + Y1) / 2; requestRender(); });

  document.querySelectorAll("#kindChips .chip").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.kind;
    state.kinds[k] = !state.kinds[k];
    b.classList.toggle("on", state.kinds[k]);
    requestRender();
  }));
  document.querySelectorAll("#fmtChips .chip").forEach((b) => b.addEventListener("click", () => {
    state.fmt = b.dataset.fmt;
    document.querySelectorAll("#fmtChips .chip").forEach((x) => x.classList.toggle("on", x === b));
    requestRender();
  }));
  $("group").addEventListener("change", (e) => { state.group = e.target.value; requestRender(); });
  $("q").addEventListener("input", (e) => { state.q = e.target.value.trim(); requestRender(); });

  // перетаскивание, колесо, щипок
  const ptrs = new Map();
  let drag = null;
  function eventPoint(e) {
    const rect = chartEl.getBoundingClientRect();
    return { x: Number.isFinite(e.offsetX) ? e.offsetX : e.clientX - rect.left, y: Number.isFinite(e.offsetY) ? e.offsetY : e.clientY - rect.top };
  }
  function pxToYears(dx) {
    const g = svg._geom; if (!g) return 0;
    return -(dx / (g.plot.x1 - g.plot.x0)) * (g.d1 - g.d0);
  }
  chartEl.addEventListener("pointerdown", (e) => {
    if (typeof chartEl.setPointerCapture === "function" && e.pointerId != null) {
      try { chartEl.setPointerCapture(e.pointerId); } catch (_) { /* pointer may already be released */ }
    }
    const pt = eventPoint(e);
    ptrs.set(e.pointerId, pt);
    if (ptrs.size === 1) {
      drag = { x: pt.x, y: pt.y, center: state.center, moved: false };
    } else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      drag = { pinch: true, dist: Math.hypot(a.x - b.x, a.y - b.y), span: state.span };
    }
  });
  chartEl.addEventListener("pointermove", (e) => {
    const pt = eventPoint(e);
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, pt);
    if (drag && drag.pinch && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      setSpan(drag.span * (drag.dist / d));
      requestRender();
      return;
    }
    if (drag && ptrs.size === 1 && e.buttons) {
      const dx = pt.x - drag.x;
      if (Math.abs(dx) > 3) drag.moved = true;
      if (drag.moved) {
        state.center = drag.center + pxToYears(dx);
        hideTip();
        requestRender();
      }
      return;
    }
    const g = svg._geom; if (!g) return;
    const v = nearest(pt.x, pt.y);
    if (v) showTip(v); else hideTip();
    chartEl.style.cursor = v ? "pointer" : "";
  });
  function endPtr(e) {
    const wasDrag = drag && !drag.pinch && !drag.moved;
    ptrs.delete(e.pointerId);
    if (ptrs.size === 0) {
      if (wasDrag && e.type === "pointerup") {
        const pt = eventPoint(e);
        const v = nearest(pt.x, pt.y);
        if (v) { state.selected = v.p.id; detail.innerHTML = detailHTML(v.p); requestRender(); }
        else if (state.selected) { state.selected = null; requestRender(); }
      }
      drag = null;
    } else if (ptrs.size === 1) {
      const [pt] = [...ptrs.values()];
      drag = { x: pt.x, y: pt.y, center: state.center, moved: true };
    }
  }
  chartEl.addEventListener("pointerup", endPtr);
  chartEl.addEventListener("pointercancel", endPtr);
  chartEl.addEventListener("pointerleave", () => hideTip());

  chartEl.addEventListener("wheel", (e) => {
    e.preventDefault();
    const g = svg._geom; if (!g) return;
    const pt = eventPoint(e);
    const before = g.d0 + ((pt.x - g.plot.x0) / (g.plot.x1 - g.plot.x0)) * (g.d1 - g.d0);
    setSpan(state.span * Math.exp(e.deltaY * 0.0017));
    const frac = (pt.x - g.plot.x0) / (g.plot.x1 - g.plot.x0);
    state.center = before - (frac - 0.5) * state.span;
    requestRender();
  }, { passive: false });

  chartEl.addEventListener("keydown", (e) => {
    const step = state.span * 0.15;
    if (e.key === "ArrowLeft") state.center -= step;
    else if (e.key === "ArrowRight") state.center += step;
    else if (e.key === "ArrowUp") setSpan(state.span / 1.2);
    else if (e.key === "ArrowDown") setSpan(state.span * 1.2);
    else return;
    e.preventDefault();
    requestRender();
  });

  window.addEventListener("resize", requestRender);

  // ---- старт ----
  fillGroups();
  renderHonesty();
  renderZosyaCard();
  renderLegend();
  updateCounts();
  setSpan(FULL);
  state.center = (Y0 + Y1) / 2;
  if (zosyaPoint) {
    state.selected = zosyaPoint.id;
    detail.innerHTML = detailHTML(zosyaPoint);
  }
  requestRender();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(requestRender);
})();
