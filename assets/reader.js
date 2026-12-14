/* 《中觀論疏》/《心經》共用閱讀器
 *
 * 頁面用 <body data-text="T08n0251"> 指定文本；其餘（標題、作者、模式、
 * 分段）全由 text/<id>.json 的 meta 決定。注釋存 annotations/<id>.json，
 * 術語存 glossary/terms.json。
 *
 * 兩種模式：
 *   long  —— 多卷本，按卷切頁，有目錄；單元為段內「問答回合」
 *   short —— 單篇，一屏到底，無目錄；單元為句
 *
 * 一條注可分三截（parts）：原義 / 觀義 / 串講，各帶小標籤；
 * 舊注只有 note 一字串，照原樣顯示，不強制遷移。
 */
(function () {
"use strict";

const $ = s => document.querySelector(s);
const CIR = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
const circle = n => n <= 20 ? CIR[n - 1] : "(" + n + ")";
const esc = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const escA = s => esc(s).replace(/"/g, "&quot;");

const TEXT = document.body.dataset.text || "T42n1824";
// 靜態託管（GitHub Pages）判別：只有本機才會有 serve.py 的 api/*
const STATIC_HOST = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
// KDP Select 獨家：線上只公開《金剛經》《心經》的節選注文（annotations/<id>.web.json）；
// 完整注文只留本機，故線上改讀 web 版，本機仍用完整檔。
const WEB_EXCERPT = STATIC_HOST && (TEXT === "T08n0235" || TEXT === "T08n0251");
// 欄位（parts 的 k）可由 text/<id>.json 的 layers 指定；未指定者用舊三欄。
// 心經、金剛經用原義／觀義／串講；《中觀論疏》用所破／疏義／對頌。
const DEF_SLOTS = ["原義", "觀義", "串講"];
const DEF_KIND = { "原義": "yuan", "觀義": "guan", "串講": "chuan" };
let SLOTS = DEF_SLOTS.slice();
let KIND = Object.assign({}, DEF_KIND);
const ED_IDS = ["#edYuan", "#edGuan", "#edChuan", "#edFour"];
// 舊注的層名可能仍是簡體；比對與顯示都先歸繁，免兩套寫法各認一套
const KZ = { "原義": "原義", "觀義": "觀義", "串講": "串講" };
const kn = k => KZ[k] || k;

let DOC = null, NOTES = [], META = {}, MODE = "long";
let TERMS = [], AUTO = [], TMAP = new Map(), NLIST = [];
let JUAN = 1, LIVE = true, FS = +(localStorage.getItem("nz_fs") || 18);
// 靜態託管（GitHub Pages）沒有 api/*，此時 LIVE=false、READONLY=true：
// 注文改讀 annotations/<id>.json，頁面只供閱讀，不給加注、改注、刪注的入口。
let READONLY = false;
let editing = null, pending = null, REANCHOR = null;

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 2200);
}

/* 打不開時的落地頁：給出可直接點的地址，並探一下服務是否已在跑。
   頁面檔名即文本 id（T42n1824.html / T08n0251.html），與 text/<id>.json 對應。 */
const PAGE_TITLE = { T42n1824: "中觀論疏", T08n0251: "般若心經" };
const PAGE_CMD = { T42n1824: "開啟論疏.command", T08n0251: "開啟心經.command" };
function fail(msg) {
  // 線上沒有本地服務可開，別把「跑 serve.py」的提示推給讀者
  if (STATIC_HOST) {
    $("#body").innerHTML =
      '<div class="err">' +
      '<p class="err-t">' + msg + "</p>" +
      '<p class="err-h">線上為靜態檔，多半是網絡一時未到，刷新即可；也可回<a href="reading.html">閱讀目錄</a>另開一頁。</p>' +
      "</div>";
    return;
  }
  const page = TEXT + ".html";
  const url = "http://127.0.0.1:8765/" + page;
  const other = TEXT === "T08n0251" ? "T42n1824" : "T08n0251";
  const cmd = PAGE_CMD[TEXT] || "開啟論疏.command";
  $("#body").innerHTML =
    '<div class="err">' +
    '<p class="err-t">' + msg + "</p>" +
    '<p class="err-u"><a href="' + url + '">' + url + "</a></p>" +
    '<p class="err-h" id="errHint">在終端機執行 <code>python3 serve.py</code>，或雙擊項目裡的 <code>' + cmd + "</code>。</p>" +
    '<p class="err-h">另一頁：<a href="' + other + '.html">' + (PAGE_TITLE[other] || other) + "</a></p>" +
    "</div>";

  const hint = document.getElementById("errHint");
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 1500);
  fetch(url, { mode: "no-cors", signal: ac.signal, cache: "no-store" })
    .then(() => { if (hint) hint.innerHTML = "服務已在運行，直接點上面的紅色地址即可。"; })
    .catch(() => {});
}

/* ---------- 術語 ---------- */

/* 取數據的網址一律加時間戳。服務端雖已發 no-store，但瀏覽器（尤其 Safari）
   對同址 GET 仍可能直接吐內存裡的舊響應，連普通刷新都不走網絡。
   換個網址就沒有緩存可命中了。 */
function bust(u) {
  return u + (u.indexOf("?") < 0 ? "?" : "&") + "_=" + Date.now();
}

async function loadTerms() {
  let d = null;
  try {
    const r = await fetch(bust("api/terms"), { cache: "no-store" });
    if (r.ok) d = await r.json();
  } catch (e) { /* 靜態託管時無此接口，改用檔案 */ }
  if (!d) {
    try {
      const r = await fetch(bust("glossary/terms.json"), { cache: "no-store" });
      if (r.ok) d = await r.json();
    } catch (e) { /* 無術語檔案也能照常讀經 */ }
  }
  TERMS = (d && d.terms) || [];
  NLIST = (d && d.nolink) || [];   // 術語表頂層 nolink：此中字串不自動加鏈
  buildTermIndex();
}

function buildTermIndex() {
  TMAP = new Map();
  for (const t of TERMS) {
    if (t.k) TMAP.set(t.k, t);
    for (const a of (t.aka || [])) if (a && !TMAP.has(a)) TMAP.set(a, t);
  }
  // 只自動加鏈有釋義的詞；空釋義留在術語表裡當待辦，不污染正文
  AUTO = TERMS
    .filter(t => t.auto && t.k && t.t && t.t.trim())
    .map(t => ({ k: t.k, aka: (t.aka || []).filter(Boolean) }))
    .sort((a, b) => b.k.length - a.k.length);
}

/* 注文渲染：{{術語}} 顯式標記一律可點；其餘按術語表自動補鏈，
   每個詞只鏈文中首次出現，且不與既有標記重疊。 */
function termize(text, seen) {
  if (!text) return "";
  const spans = [];
  let out = "", last = 0;
  const re = /\{\{([^{}\n]{1,24})\}\}/g;
  let m;
  while ((m = re.exec(text))) {
    out += text.slice(last, m.index);
    spans.push({ a: out.length, b: out.length + m[1].length, key: m[1] });
    out += m[1];
    last = m.index + m[0].length;
  }
  out += text.slice(last);

  // 短詞不得落在長詞之中：「須菩提」裡的「菩提」、「三藐三菩提」裡的「菩提」皆不鏈
  const occAll = [];
  for (const t of AUTO) for (const c of [t.k].concat(t.aka)) {
    let i = out.indexOf(c);
    while (i >= 0) { occAll.push({ a: i, b: i + c.length, len: c.length }); i = out.indexOf(c, i + 1); }
  }
  const insideLonger = (i, len) =>
    occAll.some(o => o.len > len && o.a <= i && i + len <= o.b);

  // 術語只是某個固定複合詞的構詞成分時，不鏈。如「假名」在「假名生」「假名滅」
  // 中只是詞素，不是所說的那個術語。名單由術語表頂層 nolink 給出，改詞不必動注文。
  const blocks = [];
  for (const w of NLIST) {
    if (!w) continue;
    let i = out.indexOf(w);
    while (i >= 0) { blocks.push({ a: i, b: i + w.length }); i = out.indexOf(w, i + 1); }
  }
  const insideNoLink = (i, len) =>
    blocks.some(o => o.a <= i && i + len <= o.b);

  for (const t of AUTO) {
    if (seen && seen.has(t.k)) continue;
    if (spans.some(s => s.key === t.k)) continue;
    let hit = -1, len = 0;
    for (const c of [t.k].concat(t.aka)) {
      let i = out.indexOf(c);
      while (i >= 0 && (insideLonger(i, c.length) || insideNoLink(i, c.length))) i = out.indexOf(c, i + 1);
      if (i >= 0 && (hit < 0 || i < hit)) { hit = i; len = c.length; }
    }
    if (hit < 0) continue;
    if (spans.some(s => !(hit + len <= s.a || hit >= s.b))) continue;
    spans.push({ a: hit, b: hit + len, key: t.k });
  }
  if (seen) for (const s of spans) seen.add(s.key);

  spans.sort((x, y) => x.a - y.a);
  let html = "", cur = 0;
  for (const s of spans) {
    html += esc(out.slice(cur, s.a));
    html += '<span class="term" data-k="' + escA(s.key) + '">' + esc(out.slice(s.a, s.b)) + "</span>";
    cur = s.b;
  }
  return html + esc(out.slice(cur));
}

function showTerm(k, el) {
  const card = $("#tcard");
  if (!card) return;
  const t = TMAP.get(k);
  card.hidden = false;
  $("#tcTerm").textContent = k;
  let html = "";
  if (t && t.t && t.t.trim()) {
    // 釋義可分數段：空行分段，逐段渲染，段內仍自動補術語鏈
    html = String(t.t).split(/\n+/).map(s => s.trim()).filter(Boolean)
      .map(s => "<p>" + termize(s) + "</p>").join("");
  } else {
    html = '<span class="tc-empty">釋義待撰</span>';
  }
  // 所引：術語亦可附經論文句，與注文所引同一格式（w 書名 / p 品名 / q 引文 / l 行號）
  if (t && t.src && t.src.length) {
    html += '<div class="tc-quote"><div class="tq-k">所引</div>' + t.src.map(s => {
      const o = typeof s === "string" ? { w: s } : s;
      let h = '<div class="tq-h">' + esc([o.w, o.p].filter(Boolean).join("　")) + "</div>";
      if (o.q) h += '<div class="tq-q">' + esc(o.q) + "</div>";
      if (o.l) h += '<div class="tq-l">' + esc(o.l) + "</div>";
      return h;
    }).join("") + "</div>";
  }
  if (t && t.refs && t.refs.length) {
    html += '<div class="tc-src">所據　' + esc(t.refs.join("　")) + "</div>";
  }
  html += '<div class="tc-act"><a href="glossary.html#' + encodeURIComponent(k) + '">' +
    (READONLY ? "在術語表中查看 →" : "在術語表中編輯 →") + "</a></div>";
  $("#tcBody").innerHTML = html;

  const r = el.getBoundingClientRect();
  const w = card.offsetWidth;
  const maxLeft = window.scrollX + document.documentElement.clientWidth - w - 12;
  card.style.left = Math.max(12, Math.min(r.left + window.scrollX - 10, maxLeft)) + "px";
  card.style.top = (r.bottom + window.scrollY + 8) + "px";
}
function hideTerm() { const c = $("#tcard"); if (c) c.hidden = true; }

async function boot() {
  if (location.protocol === "file:") {
    return fail("這一頁要由本地服務提供，直接用檔案打開讀不到正文，注也存不了盤。");
  }
  document.documentElement.style.setProperty("--fs", FS + "px");
  if (localStorage.getItem("nz_clean") === "1") {
    document.body.classList.add("clean");
    $("#cleanBtn").setAttribute("aria-pressed", "true");
  }

  try {
    const r = await fetch(bust("text/" + TEXT + ".json"), { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    DOC = await r.json();
  } catch (e) {
    return fail("未能讀取正文數據（text/" + esc(TEXT) + ".json）。");
  }

  MODE = DOC.mode || document.body.dataset.mode || "long";
  document.body.dataset.mode = MODE;
  META = DOC;
  applyLayers();
  document.title = (DOC.title || "") + " · 閱讀";

  try {
    const r = await fetch(bust("api/notes?t=" + encodeURIComponent(TEXT)), { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    NOTES = (await r.json()).notes || [];
  } catch (e) {
    LIVE = false;
    // 本地服務不在，就退回倉庫裡的注釋檔（線上即走這一路）。
    // 線上這兩部經只取節選版 web.json，完整注文不公開。
    try {
      const src = WEB_EXCERPT ? "annotations/" + TEXT + ".web.json" : "annotations/" + TEXT + ".json";
      const r = await fetch(bust(src), { cache: "no-store" });
      if (r.ok) {
        const d = await r.json();
        NOTES = (Array.isArray(d) ? d : d.notes) || [];
      }
    } catch (e2) { /* 沒有注釋檔也照常讀經 */ }
    READONLY = true;
    document.body.classList.add("ro");
    toast(WEB_EXCERPT ? "唯讀：線上只公開節選注文，完整注釋請見出版書" : "唯讀：注文取自倉庫，只能看不能改");
  }

  await loadTerms();

  // 有目次屏的書，頂欄書名即回首屏（不刷新，只換畫面）
  const brand = document.querySelector(".top .brand");
  if (brand && DOC.front) {
    brand.onclick = e => {
      e.preventDefault();
      history.pushState(null, "", location.pathname);
      renderFront();
    };
  }

  if (MODE === "short") {
    renderAll();
  } else {
    buildToc();
    const m = location.hash.match(/^#s(\d+)$/), mj = location.hash.match(/^#j(\d+)$/);
    if (m) go(+m[1], true);
    else if (mj) go(firstPageOfJuan(+mj[1]), true);
    else if (DOC.front) renderFront();   // 有目次屏的書（金剛經）：先開目次，不直接進正文
    else go(1, true);
  }
}

/* ---------- 目次屏（一書一屏，點分入正文） ----------
   金剛經三十二分，短者四十餘字，若一進來就落在第一分，讀者不知全經規模；
   故首屏列三十二分，點一條方入正文。地址留空即此屏，#j5 直達第五分。 */
const CN = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

function cnNum(n) {
  if (n <= 10) return CN[n];
  if (n < 20) return "十" + CN[n - 10];
  if (n === 20) return "二十";
  if (n < 30) return "二十" + CN[n - 20];
  return "三" + "十" + (n === 30 ? "" : CN[n - 30]);
}

function renderFront() {
  document.body.classList.add("frontview");
  const js = DOC.blocks.filter(b => b.k === "juan");
  const wrap = $("#body");
  const el = document.createElement("div");
  el.className = "front";
  // 兩欄按列排：左欄讀完再讀右欄，不按行折（按行折會成一、三、五…）
  const half = Math.ceil(js.length / 2);
  const col = arr => '<div class="front-col">' + arr.map(b =>
    '<a class="front-i" href="#j' + b.n + '" data-j="' + b.n + '">' +
    "<b>" + esc(b.short || b.label || "") + esc(b.ord || "") + "</b>" +
    "<small>" + esc(b.page || "") + "</small></a>"
  ).join("") + "</div>";
  el.innerHTML =
    '<h1 class="front-t">' + esc(DOC.title || "") + "</h1>" +
    (DOC.author ? '<p class="front-a">' + esc(DOC.author) + "</p>" : "") +
    '<p class="front-n">' + js.length + " 分　·　點一分即讀一分　·　鍵盤 ← → 可翻" +
    (WEB_EXCERPT ? "　·　線上公開前二分注文為節選" :
      DOC.progress ? "　·　" + esc(DOC.progress) : "") + "</p>" +
    '<div class="front-list">' + col(js.slice(0, half)) + col(js.slice(half)) + "</div>" +
    '<p class="front-note">分名依通行本，相傳梁昭明太子所分，非經本文；大正藏羅什本無此分。</p>';
  wrap.innerHTML = "";
  wrap.appendChild(el);
  el.querySelectorAll(".front-i").forEach(a => {
    a.onclick = e => { e.preventDefault(); go(firstPageOfJuan(+a.dataset.j), false, true); };
  });
  document.querySelectorAll(".toc-j").forEach(a => a.classList.remove("on"));
  $("#where").innerHTML = esc(DOC.title || "") + " <em>目次</em>";
  window.scrollTo({ top: 0 });
}


function pageOfBlock(i) {
  let lo = 0, hi = PAGES.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (PAGES[mid].i <= i) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

function buildToc() {
  if (!PAGES.length) buildPages();
  const list = $("#tocList");
  list.innerHTML = "";
  let lastJuan = null;
  const addJuan = n => {
    const j = DOC.blocks.find(b => b.k === "juan" && b.n === n);
    const h = document.createElement("a");
    h.className = "toc-j"; h.dataset.p = firstPageOfJuan(n); h.href = "#s" + firstPageOfJuan(n);
    h.innerHTML = esc(j ? (j.short || j.label) : "") + "<small>" + esc(j ? j.page : "") + "</small>";
    h.onclick = e => { e.preventDefault(); go(firstPageOfJuan(n), false, true); $("#toc").classList.remove("on"); };
    list.appendChild(h);
  };
  DOC.blocks.forEach((b, i) => {
    if (b.k === "juan") {
      if (b.n !== lastJuan) { lastJuan = b.n; if (PAGES.some(p => p.juan === b.n)) addJuan(b.n); }
      return;
    }
    if (b.k === "xu" || (b.k === "pin" && !b.repeat)) {
      const a = document.createElement("a");
      a.className = "toc-p"; a.dataset.p = pageOfBlock(i);
      a.textContent = b.t || "";
      a.onclick = e => { e.preventDefault(); go(pageOfBlock(i), false, true); $("#toc").classList.remove("on"); };
      list.appendChild(a);
      return;
    }
    if (b.k === "sec") {
      const a = document.createElement("a");
      a.className = "toc-s lv" + (b.lv || 2);
      a.dataset.p = pageOfBlock(i);
      a.textContent = b.t || "";
      a.onclick = e => { e.preventDefault(); go(pageOfBlock(i), false, true); $("#toc").classList.remove("on"); };
      list.appendChild(a);
    }
  });
  const t = document.querySelector(".toc-t");
  if (t) t.textContent = (DOC.title || "") + " · 目錄";
}

/* 分頁單位：吉藏自立的科判（sec 塊）為頁，無科之處以品題為頁。
   卷前的〈中論序疏〉不屬任何一卷，自成一頁，附於卷首之前。 */
let PAGES = [], PAGE = 1;

function buildPages() {
  const B = DOC.blocks;
  const secs = [];
  B.forEach((b, i) => { if (b.k === "sec") secs.push(i); });
  // 葉科：其後若無更深一層的科，即為最底層，作一頁
  // 有子科之科亦作頁首：其下先有一段總敘，若不另起一頁，科題便落在上一頁之末，
  // 目錄一點反而跳到前一頁去。
  const leaf = new Set(), lead = new Set();
  secs.forEach((i, n) => {
    const lv = B[i].lv || 2;
    const nx = secs[n + 1];
    if (nx === undefined || (B[nx].lv || 2) <= lv) leaf.add(i);
    else lead.add(i);
  });
  const hasText = (a, b) => B.slice(a, b).some(x => x.k === "p" || x.k === "verse");
  PAGES = [];
  let juan = 1, pin = null, last = -1, pending = -1;
  const push = (i, b, lv, label) => {
    PAGES.push({ i, juan, pin: pin ? (pin.t || "") : "", label, lv });
    last = i;
  };
  B.forEach((b, i) => {
    if (b.k === "juan") { juan = b.n; pending = i; return; }
    if (b.k === "pin") pin = b;
    const start = i === 0 || b.k === "xu" || (b.k === "pin" && !b.repeat) || leaf.has(i) || lead.has(i);
    if (!start) {
      // 卷首之後已有正文：卷首自成一頁。此頁含正文，不是只有三行的空扉頁。
      if (pending >= 0 && (b.k === "p" || b.k === "verse")) {
        push(pending, B[pending], 0, B[pending].short || "");
        pending = -1;
      }
      return;
    }
    // 卷首與其後第一科同頁：卷首三行置於頁首，科題緊接其下，不另立空扉頁。
    let from = i;
    if (pending >= 0 && !hasText(pending + 1, i)) from = pending;
    else if (pending >= 0) push(pending, B[pending], 0, B[pending].short || "");
    pending = -1;
    // 與上一頁之間全是科題、無正文者，并入上一頁，免得一頁只有兩個標題。
    // 惟自卷首起頁者不併，否則卷首又落回上一頁之末，卷次目錄跟着跳錯。
    if (PAGES.length && from === i && !hasText(last, i)) return;
    const label = b.k === "sec" ? (b.t || "")
      : (b.k === "pin" ? (pin ? (pin.t || "") : "") : "序疏");
    push(from, b, b.k === "sec" ? (b.lv || 2) : 0, label);
  });
  if (!PAGES.length) PAGES.push({ i: 0, juan: 1, pin: "", label: "", lv: 0 });
}

function pageEnd(k) {
  return (PAGES[k + 1] ? PAGES[k + 1].i : DOC.blocks.length);
}
function blocksPage(k) {
  return DOC.blocks.slice(PAGES[k].i, pageEnd(k));
}
function firstPageOfJuan(n) {
  const i = DOC.blocks.findIndex(b => b.k === "juan" && b.n === n);
  // 卷首若落在某科之中（該卷無頁首），仍指到所含之頁
  return i < 0 ? 1 : pageOfBlock(i);
}

/* ---------- 渲染 ---------- */
/* 科判圖：以縮進樹呈現，連線由 CSS 畫。數據在 text 的 fig 塊，tree 為嵌套數組，
   結點 {t:科文, n:附註, c:[子科]}。不屬疏文，故另立塊類，不與 sec 混。 */
function figList(nodes, depth) {
  const d = depth || 1;
  const ul = document.createElement("ul");
  nodes.forEach(n => {
    const li = document.createElement("li");
    // 層級寫進 data-d，字號由 CSS 按層遞減至末梢
    li.dataset.d = String(Math.min(d, 8));
    const s = document.createElement("span");
    // 品名（以書名號起）落到最末一檔，與注文「所引」的書名同字號字體
    s.className = /^〈/.test((n.t || "").trim()) ? "kn kpin" : "kn";
    s.textContent = n.t || "";
    li.appendChild(s);
    if (n.n) {
      const e = document.createElement("span");
      e.className = "knote"; e.textContent = n.n;
      li.appendChild(e);
    }
    if (n.c && n.c.length) li.appendChild(figList(n.c, d + 1));
    ul.appendChild(li);
  });
  return ul;
}

function figNode(b) {
  const d = document.createElement("figure");
  d.className = "kepan";
  if (b.id) d.dataset.fig = b.id;
  const cap = document.createElement("figcaption");
  cap.className = "kepan-h"; cap.textContent = b.t || "科判";
  d.appendChild(cap);
  const box = document.createElement("div");
  box.className = "kepan-tree";
  box.appendChild(figList(b.tree || []));
  d.appendChild(box);
  return d;
}

function renderBlocks(frag, blocks) {
  for (const b of blocks) {
    if (b.k === "p" || b.k === "verse") addPara(frag, b);
    else if (b.k === "juan") {
      const d = document.createElement("div");
      if (b.ord) {
        // 一分一頁之書：分題居中作頁題，短分亦不致空落
        d.className = "sec-h";
        d.innerHTML = '<h2 class="sec-t">' + esc(b.short || "") +
          '<span class="sec-o">' + esc(b.ord) + "</span></h2>" +
          '<span class="sec-p">' + esc(DOC.base || "") + " · " + esc(b.page) + "</span>";
      } else {
        d.className = "juan-h";
        d.innerHTML = "<span>" + esc(b.short || b.label) + "</span><span>" +
          esc(DOC.base || "") + " · " + esc(b.page) + "</span>";
      }
      frag.appendChild(d);
    } else if (b.k === "head" || b.k === "pin" || b.k === "xu") {
      const d = document.createElement("div");
      d.className = "pin";
      d.innerHTML = "<h2>" + esc(b.t) + (b.repeat ? '<span style="font-size:.6em;letter-spacing:.1em;color:var(--ink-3)">（續）</span>' : "") +
        '</h2><span class="sub">' + esc(b.sub || (b.k === "xu" ? "序疏" : b.k === "pin" ? "品第" : "")) + "</span>";
      frag.appendChild(d);
    } else if (b.k === "sh") {
      const d = document.createElement("div");
      d.className = "sh"; d.textContent = b.t || "";
      frag.appendChild(d);
    } else if (b.k === "sec") {
      // 吉藏自己的科判，作閱讀的層級；不屬疏文，故用細線與小字
      const d = document.createElement("div");
      d.className = "sec lv" + (b.lv || 2);
      d.dataset.sec = b.id;
      d.textContent = b.t || "";
      frag.appendChild(d);
    } else if (b.k === "quote") {
      // 疏所牒的原文，取自《中論》或青目釋，與疏文分開排：縮進、小一號、淡一檔
      const d = document.createElement("div");
      d.className = "quote";
      d.innerHTML = '<span class="qs">' + esc(b.s || "") + "</span>" +
        '<span class="qt">' + esc(b.t) + "</span>";
      frag.appendChild(d);
    } else if (b.k === "byline") {
      const d = document.createElement("div");
      d.className = "byline"; d.textContent = b.t;
      frag.appendChild(d);
    } else if (b.k === "trailer") {
      const d = document.createElement("div");
      d.className = "trailer"; d.textContent = b.t;
      frag.appendChild(d);
    } else if (b.k === "fig") {
      frag.appendChild(figNode(b));
    }
  }
}

function go(p, silent, push) {
  if (!PAGES.length) buildPages();
  p = Math.max(1, Math.min(PAGES.length, p));
  PAGE = p;
  JUAN = PAGES[p - 1].juan;
  document.body.classList.remove("frontview");
  document.querySelectorAll(".toc-j").forEach(a => a.classList.toggle("on", +a.dataset.p === p));
  const wrap = $("#body");
  const frag = document.createDocumentFragment();
  renderBlocks(frag, blocksPage(p - 1));
  wrap.innerHTML = "";
  wrap.appendChild(frag);
  const nav = pnav(p);
  if (nav) wrap.appendChild(nav);
  updateWhere();
  if (!silent) window.scrollTo({ top: 0, behavior: "smooth" });
  if (push) history.pushState({ p: p }, "", "#s" + p);
  else history.replaceState(null, "", "#s" + p);
}

/* 頁末翻頁：一科讀完，下一科就手，不必回頭拉目次 */
function pnav(p) {
  const d = document.createElement("div");
  d.className = "pnav";
  const prev = PAGES[p - 2], next = PAGES[p];
  const name = x => x.lv === 0 ? x.label : (x.pin ? x.pin + "·" : "") + x.label;
  d.innerHTML =
    (prev ? '<a class="pn-a" data-p="' + (p - 1) + '">← ' + esc(name(prev)) + "</a>"
          : '<span class="pn-x"></span>') +
    '<span class="pn-c">' + p + " / " + PAGES.length + "</span>" +
    (next ? '<a class="pn-a pn-r" data-p="' + (p + 1) + '">' + esc(name(next)) + " →</a>"
          : '<span class="pn-x"></span>');
  d.querySelectorAll("a").forEach(a => a.onclick = e => { e.preventDefault(); go(+a.dataset.p); });
  return d;
}

function renderAll(silent) {
  const y = window.scrollY;
  const wrap = $("#body");
  const frag = document.createDocumentFragment();
  renderBlocks(frag, DOC.blocks);
  wrap.innerHTML = "";
  wrap.appendChild(frag);
  updateWhere();
  if (silent) window.scrollTo({ top: y });
}

/* 角標畫在所注文字的右端，不畫在左端。
   這樣整句之注落在句末，句中之詞注依次在前，讀時自然先詞後句；
   若一律畫在左端，句注與句首詞注會擠在同一處，先後就亂了。
   舊注只存了選區起點 offset，用 offset + 引文長度補出右端；新注另存 end。 */
function markAt(n) {
  if (typeof n.end === "number") return n.end;
  return n.offset + (n.quote || "").length;
}

function addPara(frag, p) {
  // 以碼位（code point）計，與注釋、cuts 的 offset 一致。
  // 若用 p.t.slice，BMP 以外的字在 JS 佔兩個單位，其後所有位置都會錯一格。
  const chars = Array.from(p.t);
  const cuts = (p.cuts && p.cuts.length > 1) ? p.cuts : [0, chars.length];
  // 底本分段的引文，照大正藏體例只在引文最終處收號，中間各段僅段首開號。
  // 本段止處若引文未收，末尾補一個淡色收號，免讀者以為漏排；真收號處不補。
  const fill = Math.max(0, (p.t.match(/「/g) || []).length - (p.t.match(/」/g) || []).length);
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1], last = i === cuts.length - 2;
    // 編號：本單元內自 ① 起，與古籍「頁下注」同理；按右端位置排序，
    // 右端相同者短注在前（詞注先於包住它的句注）。
    const ns = NOTES.filter(n => {
      if (n.para !== p.id) return false;
      const m = markAt(n);
      // 落點恰在單元邊界（即句末標點之後）者歸前一段：本段止處即彼注之所在，
      // 若歸後一段，角標會跑到下一句句首去。
      return (i === 0 ? m >= a : m > a) && m <= b;
    }).sort((x, y) => (markAt(x) - markAt(y)) || (y.offset - x.offset));

    let html = "", cur = a, tail = "";
    ns.forEach((n, k) => {
      const sup = '<sup class="mark" data-nid="' + n.id + '" data-no="' + circle(k + 1) + '"></sup>';
      const cut = Math.max(a, Math.min(markAt(n), b));
      // 落在段末的注，要排在補收號之後，否則會插進引號裡面
      if (cut >= b) { tail += sup; return; }
      html += esc(chars.slice(cur, cut).join("")) + sup;
      cur = cut;
    });
    html += esc(chars.slice(cur, b).join(""));
    // 「問：」著紅；唯「答第四問／第五問／第六問」三處的「問」不著（那是答語的標題，非問句起頭）
    html = html.replace(/(答第[四五六]問：)|問：/g, (m, keep) => keep || '<span class="qw">問：</span>')
               .replace(/答：/g, '<span class="aw">答：</span>');
    if (last && fill) {
      html += '<span class="qfill" title="底本此段止處引文未收，此號為便讀補足，非原文">' +
        "」".repeat(fill) + "</span>";
    }
    html += tail;

    const el = document.createElement("p");
    el.className = "unit" + (p.dh ? " dh" : "") + (p.k === "verse" ? " verse" : "");
    // 問答各為一節：問頂格，答縮進一字，段間留白
    if (/^[問答]/.test(p.t || "")) {
      el.classList.add("qa");
      if (/^答/.test(p.t)) el.classList.add("qa-a");
    }
    el.dataset.pid = p.id; el.dataset.start = a; el.dataset.end = b;
    el.innerHTML = html;
    frag.appendChild(el);

    if (ns.length) {
      const box = document.createElement("div");
      box.className = "notes";
      ns.forEach((n, k) => box.appendChild(noteEl(n, circle(k + 1))));
      frag.appendChild(box);
    }
  }
}

/* 注文分段（古籍體）：首段緊接標籤、不縮進；其後各段不空行，只在段首縮進兩格。
   所引原文（.nsq）不走這裡，仍照底本換行。 */
function paraHtml(t, seen) {
  const ps = String(t || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
  if (!ps.length) return "";
  return '<span class="np">' + termize(ps[0], seen) + "</span>" +
    ps.slice(1).map(s => '<p class="np-p">' + termize(s, seen) + "</p>").join("");
}

function noteEl(n, no) {
  const d = document.createElement("div");
  d.className = "nt"; d.id = "n-" + n.id; d.dataset.nid = n.id;

  // 注文前列出所注原文（即劃線部分），便於對讀；過長者截斷，全文留在 title 裡
  let q = "";
  if (n.quote) {
    const LIM = 48, cut = n.quote.length > LIM;
    const shown = cut ? n.quote.slice(0, LIM) + "…" : n.quote;
    q = '<span class="nq"' + (cut ? ' title="' + escA(n.quote) + '"' : "") +
        ">" + esc(shown) + '</span><span class="nc">：</span>';
  }

  const parts = Array.isArray(n.parts) ? n.parts.filter(p => p && p.k && p.t && p.t.trim()) : [];
  let body = "";
  // 同一條注內，一個術語只加一次鏈，免得原義、觀義各鏈一遍
  const seen = new Set();
  if (parts.length) {
    body = '<div class="nparts">' + parts.map(p =>
      '<div class="npart"><span class="nk k-' + (KIND[kn(p.k)] || "other") + '">' + esc(kn(p.k)) + "</span>" +
      paraHtml(p.t, seen) + "</div>").join("") + "</div>";
  }
  if (n.note) {
    body += (parts.length ? '<div class="nplain">' : '<div class="nb-i">') + paraHtml(n.note, seen) + "</div>";
  }
  if (n.src && n.src.length) {
    // 一書一條：書名／品名／原文／出處，舊數據為純字符串，照舊顯示
    const items = n.src.map(s => (typeof s === "string" ? { w: s } : (s || {})))
      .filter(o => o.w || o.p || o.q || o.l);
    if (items.length) {
      body += '<div class="nsrc"><i>所引</i><div class="nsrc-l">' + items.map(it => {
        let h = '<div class="nsrc-i">';
        const head = [it.w, it.p].filter(Boolean).join("　");
        if (head) h += '<div class="nsw">' + esc(head) + "</div>";
        if (it.q) h += '<div class="nsq">' + esc(it.q) + "</div>";
        if (it.l) h += '<div class="nsl">' + esc(it.l) + "</div>";
        return h + "</div>";
      }).join("") + "</div></div>";
    }
  }

  d.innerHTML = '<span class="nn">' + no + '</span><div class="nb">' + q + body +
    '</div>' + (READONLY ? "" : '<button class="nd" title="刪除">×</button>');
  return d;
}

function updateWhere() {
  if (MODE === "short") {
    $("#where").innerHTML = esc(DOC.title || "") +
      (DOC.author ? ' <em>' + esc(DOC.author) + "</em>" : "");
    return;
  }
  const pg = PAGES[PAGE - 1] || {};
  const j = DOC.blocks.find(b => b.k === "juan" && b.n === pg.juan);
  const label = j ? (j.short || j.label || "") : "";
  const pin = pg.pin || ([...document.querySelectorAll(".pin h2")].map(x => x.textContent)[0] || "");
  const sec = pg.lv ? ' <i>' + esc(pg.label) + "</i>" : "";
  $("#where").innerHTML = esc(label) + (pin ? ' <em>' + esc(pin) + "</em>" : "") + sec;
}

/* ---------- 點擊 ---------- */
document.addEventListener("click", e => {
  const tm = e.target.closest(".term");
  if (tm) { showTerm(tm.dataset.k, tm); return; }

  const mk = e.target.closest(".mark");
  if (mk) {
    const t = document.getElementById("n-" + mk.dataset.nid);
    if (t) {
      t.scrollIntoView({ block: "center", behavior: "smooth" });
      t.classList.add("flash"); setTimeout(() => t.classList.remove("flash"), 900);
    }
    return;
  }
  const nn = e.target.closest(".nn");
  if (nn) {
    const m = document.querySelector('.mark[data-nid="' + nn.closest(".nt").dataset.nid + '"]');
    if (m) {
      m.scrollIntoView({ block: "center", behavior: "smooth" });
      m.classList.add("flash"); setTimeout(() => m.classList.remove("flash"), 900);
    }
    return;
  }
  const del = e.target.closest(".nd");
  if (del) {
    if (READONLY) return;
    if (!confirm("刪去這條注？")) return;
    removeNote(del.closest(".nt").dataset.nid);
    return;
  }
  const nb = e.target.closest(".nb");
  if (nb) {
    if (READONLY) return;
    const id = nb.closest(".nt").dataset.nid;
    const n = NOTES.find(x => x.id === id);
    if (n) openEditor(n, nb.closest(".nt"));
    return;
  }
  if (!e.target.closest("#tcard")) hideTerm();
  if (!e.target.closest(".tip")) $("#tip").style.display = "none";
});

/* 把選區換成錨點：只認同一 .unit 內、非空的選取 */
function rangeAnchor(r) {
  if (!r) return null;
  const u1 = (r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer).closest(".unit");
  const u2 = (r.endContainer.nodeType === 3 ? r.endContainer.parentElement : r.endContainer).closest(".unit");
  if (!u1 || u1 !== u2) return null;
  const pre = document.createRange();
  pre.setStart(u1, 0);
  pre.setEnd(r.startContainer, r.startOffset);
  const raw = r.toString();
  const lead = raw.length - raw.replace(/^\s+/, "").length;   // 去掉選區前端空白，錨點才準
  const quote = raw.trim();
  if (!quote) return null;
  const offset = +u1.dataset.start + pre.toString().length + lead;
  return { para: u1.dataset.pid, offset, end: offset + quote.length, quote };
}

/* ---------- 選注 ---------- */
document.addEventListener("mouseup", e => {
  if (READONLY) return;
  if (e.target.closest(".editor") || e.target.closest("#toc") || e.target.closest(".notes") || e.target.closest("#tcard")) return;
  setTimeout(() => {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) { $("#tip").style.display = "none"; return; }
    const r = sel.getRangeAt(0);
    // 改錨點：拖選後直接以新選區重開該注，不必再點「加注」
    if (REANCHOR) {
      const a = rangeAnchor(r);
      $("#tip").style.display = "none";
      if (!a) { toast("請在同一段內選取"); return; }
      const base = REANCHOR; REANCHOR = null;
      openEditor(Object.assign({}, base, a), null);
      editing.anchorChanged = true;
      sel.removeAllRanges();
      return;
    }
    const u1 = (r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer).closest(".unit");
    const u2 = (r.endContainer.nodeType === 3 ? r.endContainer.parentElement : r.endContainer).closest(".unit");
    if (!u1 || u1 !== u2) { $("#tip").style.display = "none"; return; }
    const rect = r.getBoundingClientRect();
    const tip = $("#tip");
    tip.style.display = "block";
    tip.style.left = (rect.left + rect.width / 2 + window.scrollX) + "px";
    tip.style.top = (rect.top + window.scrollY - 9) + "px";
    pending = r.cloneRange();
  }, 10);
});

$("#tip").onclick = () => {
  if (!pending) return;
  const a = rangeAnchor(pending);
  $("#tip").style.display = "none";
  if (!a) return;
  openEditor(Object.assign({ id: null }, a), null);
};

/* ---------- 編輯器（三欄：原義 / 觀義 / 串講，另附所引） ---------- */
const grow = el => { el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight + 2, 220) + "px"; };

function growAll() {
  ["#edYuan", "#edGuan", "#edChuan", "#edFour", "#edLegacy"].forEach(s => { const el = $(s); if (el) grow(el); });
}

/* ---------- 所引：一書一條，可記品名、原文與出處 ---------- */
function srcRow(it) {
  it = typeof it === "string" ? { w: it } : (it || {});
  const d = document.createElement("div");
  d.className = "ed-srow";
  d.innerHTML =
    '<div class="ed-srow-h">' +
      '<input class="sw" placeholder="書名，如《中論》">' +
      '<input class="sp" placeholder="品名，如觀行品第十三">' +
      '<button type="button" class="sdel" title="刪去此條">×</button>' +
    "</div>" +
    '<textarea class="sq" rows="2" placeholder="原文，可空；換行照錄，與底本同"></textarea>' +
    '<input class="sl" placeholder="出處，如 T30.1564.0018c16–17，可空">';
  d.querySelector(".sw").value = it.w || "";
  d.querySelector(".sp").value = it.p || "";
  d.querySelector(".sq").value = it.q || "";
  d.querySelector(".sl").value = it.l || "";
  d.querySelector(".sdel").onclick = () => { d.remove(); ensureSrcRow(); };
  grow(d.querySelector(".sq"));
  return d;
}

// 至少留一條空行，免得刪空後無處下筆
function ensureSrcRow() {
  if (!$("#edSrcList").children.length) $("#edSrcList").appendChild(srcRow({}));
}

// 依 text JSON 的 layers 改三欄名目、占位、行數與樣式；無 layers 者不動（心經、金剛經）
function applyLayers() {
  const L = DOC && Array.isArray(DOC.layers) ? DOC.layers : null;
  if (!L || !L.length) return;
  SLOTS = L.map(l => l.k);
  KIND = {};
  L.forEach(l => { KIND[l.k] = l.kind || "other"; });
  ED_IDS.forEach((sel, i) => {
    const box = $(sel); if (!box) return;
    const f = box.closest(".ed-f");
    if (i >= L.length) { if (f) f.style.display = "none"; return; }   // 三欄之書不顯示第四欄
    if (f) f.style.display = "";
    const l = L[i];
    const lab = f && f.querySelector(".ed-k");
    if (lab) { lab.textContent = l.k; lab.className = "ed-k k-" + (l.kind || "other"); }
    if (l.ph) box.placeholder = l.ph;
    if (l.rows) box.rows = l.rows;
  });
}

function openEditor(n, ntEl) {
  editing = { note: n, el: ntEl };
  $("#editor").classList.add("on");
  $("#edQuote").innerHTML = n.id
    ? "改注：<b>" + (n.quote ? esc(n.quote) : "（句末串講）") + "</b>"
    : n.quote
      ? "原文：" + esc(n.quote.slice(0, 80)) + (n.quote.length > 80 ? "…" : "")
      : "句末串講：不引原文，只通釋這一句";

  const oldRa = $("#edReanchor"); if (oldRa) oldRa.remove();
  if (n.id) {
    const b = document.createElement("button");
    b.id = "edReanchor"; b.type = "button"; b.className = "ed-reanchor";
    b.textContent = "重選原文";
    b.onclick = () => {
      if (!editing || !editing.note.id) return;
      REANCHOR = editing.note;
      $("#editor").classList.remove("on");
      editing = null;
      toast("在正文中拖選新的詞句，放開即改");
    };
    $("#edQuote").after(b);
  }

  const parts = Array.isArray(n.parts) ? n.parts : [];
  const get = k => { const p = parts.find(x => x && kn(x.k) === k); return p && p.t ? p.t : ""; };
  ED_IDS.forEach((sel, i) => { $(sel).value = SLOTS[i] ? get(SLOTS[i]) : ""; });
  const srcList = $("#edSrcList");
  srcList.innerHTML = "";
  (Array.isArray(n.src) ? n.src : []).forEach(s => srcList.appendChild(srcRow(s)));
  ensureSrcRow();

  const legacy = n.id ? (n.note || "") : "";
  $("#edLegacy").value = legacy;
  $("#edLegacyWrap").style.display = legacy ? "" : "none";
  $("#edHint").textContent = legacy ? "舊注可剪入上三欄；留空則原樣保留" : (DOC.hint || "三欄皆可空，填一欄即可存");

  growAll();
  // 舊注尚未分層時，光標落在舊注框裡——那才是要剪的東西
  const f = legacy ? $("#edLegacy") : $("#edYuan");
  f.focus();
  f.setSelectionRange(f.value.length, f.value.length);
}

function closeEditor() {
  $("#editor").classList.remove("on");
  editing = null; pending = null; REANCHOR = null;
}

$("#edCancel").onclick = closeEditor;
$("#edSave").onclick = saveNote;
$("#edAddSrc").onclick = () => {
  const row = srcRow({});
  $("#edSrcList").appendChild(row);
  row.querySelector(".sw").focus();
};
["#edYuan", "#edGuan", "#edChuan", "#edFour", "#edLegacy"].forEach(s => {
  const el = $(s); if (el) el.addEventListener("input", () => grow(el));
});
/* 編集框內不綁任何快捷鍵：輸入法用 Esc 取消候選、用 Enter 上屏，
   若這裡攔鍵盤，正好會把整段注文吞掉。存與取消一律點按鈕。 */

function readForm() {
  const parts = [];
  ED_IDS.forEach((sel, i) => {
    const k = SLOTS[i] || DEF_SLOTS[i];
    const v = $(sel).value.trim();
    if (v) parts.push({ k: k, t: v });
  });
  // 頁面上沒有的欄（如舊稿另立之欄）原樣保留，勿因改一處而失全文
  const known = new Set(SLOTS);
  const old = (editing && editing.note && editing.note.parts) || [];
  old.forEach(p => { if (p && p.k && !known.has(kn(p.k)) && p.t) parts.push(p); });
  const src = [...$("#edSrcList").querySelectorAll(".ed-srow")].map(r => ({
    w: r.querySelector(".sw").value.trim(),
    p: r.querySelector(".sp").value.trim(),
    q: r.querySelector(".sq").value.trim(),
    l: r.querySelector(".sl").value.trim(),
  })).filter(o => o.w || o.p || o.q || o.l);
  const legacy = $("#edLegacy").value.trim();
  return { parts, src, legacy };
}

async function saveNote() {
  if (!editing) return;
  const { parts, src, legacy } = readForm();
  if (!parts.length && !legacy) { toast("注文為空"); return; }
  // 舊注若已被剪進某一欄，就不再另存一份，免得頁上重複
  let keep = legacy;
  if (keep && parts.length && parts.map(p => p.t).join("\n").indexOf(keep) >= 0) keep = "";
  const n = editing.note;

  if (n.id) {
    const old = NOTES.find(x => x.id === n.id) || n;
    let upd = Object.assign({}, old, { parts, src, ts: new Date().toISOString() });
    if (editing.anchorChanged) {   // 重選過原文：錨點一併寫回
      upd.para = n.para; upd.offset = n.offset; upd.end = n.end; upd.quote = n.quote;
    }
    if (keep) upd.note = keep; else delete upd.note;
    if (LIVE) {
      const r = await post({ op: "update", t: TEXT, note: upd });
      if (!r) return;
      if (r.note) upd = r.note;   // 服務端已把簡體轉繁，取回轉過的那份
    }
    NOTES[NOTES.indexOf(old)] = upd;
    closeEditor();
    refreshTo(upd.id);
    toast("已改");
    return;
  }

  let note = {
    id: "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    para: n.para, offset: n.offset, end: n.end, quote: n.quote,
    parts, src, ts: new Date().toISOString()
  };
  if (keep) note.note = keep;
  if (LIVE) {
    const r = await post({ op: "add", t: TEXT, note });
    if (!r) return;
    if (r.note) note = r.note;
  }
  NOTES.push(note);
  closeEditor();
  refreshTo(note.id);
  toast(LIVE ? "已存盤" : "已加（唯讀模式，未存盤）");
}

async function post(body) {
  try {
    const r = await fetch("api/note", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    const j = await r.json();
    if (!j.ok) { toast("保存失敗：" + (j.error || "")); return null; }
    return j;
  } catch (e) {
    toast("保存失敗：未連上本地服務");
    return null;
  }
}

async function removeNote(id) {
  if (LIVE) { if (!await post({ op: "delete", t: TEXT, note: { id } })) return; }
  NOTES = NOTES.filter(x => x.id !== id);
  rerender();
  toast("已刪");
}

function rerender() {
  if (MODE === "short") renderAll(true);
  else go(PAGE, true);
}

function refreshTo(id) {
  const y = window.scrollY;
  rerender();
  const el = document.getElementById("n-" + id);
  if (el) {
    el.scrollIntoView({ block: "center" });
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 900);
  } else {
    window.scrollTo({ top: y });
  }
}

/* ---------- 工具 ---------- */
const tcClose = $("#tcClose");
if (tcClose) tcClose.onclick = hideTerm;
$("#cleanBtn").onclick = () => {
  const on = document.body.classList.toggle("clean");
  $("#cleanBtn").setAttribute("aria-pressed", on);
  localStorage.setItem("nz_clean", on ? "1" : "0");
};
$("#tocBtn").onclick = () => {
  const on = $("#toc").classList.toggle("on");
  $("#tocBtn").setAttribute("aria-pressed", on);
};
function setFs(v) {
  FS = Math.max(15, Math.min(30, v));
  document.documentElement.style.setProperty("--fs", FS + "px");
  localStorage.setItem("nz_fs", FS);
}
$("#fsPlus").onclick = () => setFs(FS + 1);
$("#fsMinus").onclick = () => setFs(FS - 1);

addEventListener("scroll", () => {
  const h = document.documentElement;
  $("#bar").style.width = (h.scrollTop / (h.scrollHeight - h.clientHeight || 1) * 100) + "%";
  $("#tip").style.display = "none";
  hideTerm();
  if (MODE === "short" || !DOC) return;
  const heads = [...document.querySelectorAll(".pin h2")];
  let cur = "";
  for (const x of heads) { if (x.getBoundingClientRect().top < 110) cur = x.textContent; }
  const j = DOC.blocks.find(b => b.k === "juan" && b.n === JUAN);
  if (j) $("#where").innerHTML = esc(j.short || j.label || "") + (cur ? ' <em>' + esc(cur) + "</em>" : "");
}, { passive: true });

addEventListener("keydown", e => {
  if (REANCHOR && e.key === "Escape") { REANCHOR = null; toast("已取消重選"); return; }
  if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT" || MODE === "short" || !DOC) return;
  if (document.body.classList.contains("frontview")) return;
  if (e.key === "ArrowRight" && PAGE < PAGES.length) go(PAGE + 1);
  if (e.key === "ArrowLeft" && PAGE > 1) go(PAGE - 1);
});

/* 目次屏與正文之間的前進後退：地址無 hash 即目次 */
addEventListener("popstate", () => {
  if (!DOC) return;
  const m = location.hash.match(/^#s(\d+)$/), mj = location.hash.match(/^#j(\d+)$/);
  if (m) go(+m[1], true);
  else if (mj) go(firstPageOfJuan(+mj[1]), true);
  else if (DOC.front) renderFront();
});

/* 直接改 hash（貼網址、外部連結）不一定發 popstate，補一道 */
addEventListener("hashchange", () => {
  if (!DOC) return;
  const m = location.hash.match(/^#s(\d+)$/), mj = location.hash.match(/^#j(\d+)$/);
  if (m) { if (+m[1] !== PAGE) go(+m[1], true); }
  else if (mj) { const q = firstPageOfJuan(+mj[1]); if (q !== PAGE) go(q, true); }
  else if (DOC.front && !document.body.classList.contains("frontview")) renderFront();
});

boot();
})();