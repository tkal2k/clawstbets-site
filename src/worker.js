// clawstbets.com on Cloudflare: static assets plus a few small routes.
//   /api/deedee-notes   DeeDee desk feed (alias: /.netlify/functions/deedee-notes)
//   /api/track          first-party funnel beacons -> D1 (no cookies, IPs or user agents)
//   /deedee/, /deedee/<issue-id>   desk pages with the issue server-rendered for search and AI crawlers
//   /sitemap.xml, /llms.txt, /deedee/feed.xml   generated from the live desk feed
//   /dd                 DeeDee's link-in-bio page (latest issue first, then a tap-a-post grid); /links and /bio redirect here
//   /<page>.md          Markdown copy of any page for AI agents (src/md.js)
//   /the-claw-machine   board table server-rendered from model-board.json, so bots see it too
//   /                   home page plus the ledger curve under the track-record tiles
//   /ledger             ledger page plus the same curve under its headline tiles
//   /dd/t/<media_id>.jpg grid thumbnails, proxied from the deedee-data branch (bio/thumbs/)
// Everything else is a static asset and never runs this code (see run_worker_first).
import { htmlToMarkdown, htmlPathFor, mdPathFor, agentName } from "./md.js";

const SITE = "https://clawstbets.com";
const NOTES_SOURCE = "https://raw.githubusercontent.com/tkal2k/clawstbets-site/refs/heads/deedee-data/notes.json";
const NOTES_PATHS = new Set(["/api/deedee-notes", "/.netlify/functions/deedee-notes"]);
const ISSUE_PATH = /^\/deedee\/(20\d\d-\d\d-\d\d-[a-z0-9]+(?:-[a-z0-9]+)*)(\/?)$/;
const SHARE_IMAGE = `${SITE}/deedee/assets/dd-share.jpg`;
const SLOTS = /^[a-z0-9_]{1,40}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DATA_RAW = "https://raw.githubusercontent.com/tkal2k/clawstbets-site/refs/heads/deedee-data/";
const THUMB_PATH = /^\/dd\/t\/(\d{5,25})\.jpg$/;
const BIO_ALIASES = new Set(["/dd/", "/links", "/links/", "/bio", "/bio/", "/deedee/links"]);
const BIO_LINKS = [
  { slot: "dd_bio_archive", label: "Every past issue", sub: "the whole desk", href: "/deedee/" },
  { slot: "dd_bio_tiktok", label: "TikTok", sub: "@clawstbetsdd", href: "https://www.tiktok.com/@clawstbetsdd" },
  { slot: "dd_bio_youtube", label: "YouTube", sub: "@ClawStBets", href: "https://www.youtube.com/@ClawStBets" },
  { slot: "dd_bio_instagram", label: "Instagram", sub: "@clawstbetsdd", href: "https://www.instagram.com/clawstbetsdd" },
  { slot: "dd_bio_x", label: "X", sub: "@clawstbets", href: "https://x.com/clawstbets" },
  { slot: "dd_bio_rss", label: "RSS feed", sub: "for the reader nerds", href: "/deedee/feed.xml" },
  { slot: "dd_bio_discord", label: "Free Discord", sub: "ClawStreetBets sports leans", href: "https://discord.gg/pfuRrzvwhc" },
];
const MOODS = new Set(["side-eye", "laugh", "sad", "gasp", "noted", "lip-lick", "naughty", "shook"]);
const moodImage = note => `/deedee/assets/moods/${
  [note?.mood, ...(note?.reactions ?? []).map(r => r?.mood)].find(m => MOODS.has(m)) ?? "default"}.webp`;
const ALLOWED_ORIGINS = new Set([SITE, "https://www.clawstbets.com"]);

// Static pages worth indexing, with the canonical (extensionless) path. Keep in sync with _headers.
const PAGES = [
  { path: "/", title: "ClawStBets: free daily leans and a graded public record", note: "Free daily sports leans, a public graded record, and a paid card only when the edge clears. Every staked play is graded against the closing line." },
  { path: "/ledger", title: "Full public ledger", note: "Every graded staked bet, row by row, with the unsized leans listed separately." },
  { path: "/the-claw-machine", title: "The Claw Machine: model board", note: "Model probability vs the de-vigged market for each play. A dated snapshot frozen since Aug 21, 2026, not current; the ledger is the live graded record." },
  { path: "/nfl-postmortem", title: "NFL post-mortem", note: "Weekly NFL pick'em and The Spread Sheet graded against the NFL.com experts." },
  { path: "/deedee/", title: "DeeDee's Daily DD", note: "Daily AI and chip-stock commentary from DeeDee, ClawStreetBets' fictional goth analyst: one stock, one story, the move against SOXX and the next thing to watch." },
  { path: "/dd", title: "DeeDee's links", note: "Today's DeeDee's Daily DD issue, past issues, and DeeDee's TikTok, YouTube and X." },
  { path: "/faq", title: "FAQ", note: "How ClawStBets picks, grades and publishes." },
  { path: "/terms", title: "Terms of service", note: "" },
  { path: "/privacy", title: "Privacy policy", note: "" },
  { path: "/accessibility", title: "Accessibility statement", note: "" },
  { path: "/refund", title: "Refund policy", note: "" },
];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Markdown copy of any page for AI agents: /ledger.md, /index.md, /deedee/<issue>.md (src/md.js)
    const mdTarget = htmlPathFor(url.pathname);
    if (mdTarget) return markdownPage(request, env, mdTarget);
    return route(request, env);
  },
};

async function route(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (NOTES_PATHS.has(pathname)) return notesResponse(request);
    if (pathname === "/api/track") return track(request, env);
    if (pathname.startsWith("/api/") || pathname.startsWith("/.netlify/")) return notFound();
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("method", { status: 405, headers: { Allow: "GET, HEAD" } });
    if (pathname === "/sitemap.xml") return sitemap(env, url);
    if (pathname === "/llms.txt") return llms(env, url);
    if (pathname === "/deedee/feed.xml") return rss(env, url);
    if (pathname === "/deedee/") return deskPage(request, env, null);
    if (pathname === "/dd") return bioPage(request, env);
    if (pathname === "/the-claw-machine") return clawMachinePage(request, env);
    if (pathname === "/") return homePage(request, env);
    if (pathname === "/ledger") return ledgerPage(request, env);
    const thumb = THUMB_PATH.exec(pathname);
    if (thumb) return bioThumb(thumb[1]);
    if (BIO_ALIASES.has(pathname)) return Response.redirect(`${SITE}/dd${url.search}`, 301);
    const issue = ISSUE_PATH.exec(pathname);
    if (issue) {
      if (issue[2]) return Response.redirect(`${SITE}/deedee/${issue[1]}`, 301);
      return deskPage(request, env, issue[1]);
    }
    return env.ASSETS.fetch(request);
}

// Home page: the record sync owns the TRACK RECORD block (it splices it in weekly and smoke-checks
// its data-rp-* attributes). This adds the bankroll curve under the three headline tiles at serve
// time, drawn from model-board.json's performance.ledgerCurve, ONLY when that curve ends on the
// block's own data-rp-net: a curve from a different snapshot is never shown beside the tiles. The
// inserted figure carries no data-rp-* attributes, so the sync's live checks read the block as before.
async function homePage(request, env) {
  const url = new URL(request.url);
  const page = await env.ASSETS.fetch(request);
  if (page.status !== 200 || !(page.headers.get("Content-Type") || "").includes("text/html")) return page;
  let curve = null;
  try {
    const r = await env.ASSETS.fetch(new Request(new URL("/model-board.json", url)));
    if (r.ok) curve = ((await r.json()).performance || {}).ledgerCurve || null;
  } catch { /* plain page */ }
  if (!curve || !Array.isArray(curve.points) || curve.points.length < 2 || typeof curve.net !== "number") return page;

  let blockNet = null;
  const out = new HTMLRewriter()
    .on("section#record", { element(el) { blockNet = el.getAttribute("data-rp-net"); } })
    .on("section#record > div.grid3", {
      element(el) {
        if (blockNet !== curve.net.toFixed(2)) return;   // different snapshot: leave the page as published
        el.after(homeCurveFigure(curve), { html: true });
      },
    })
    .transform(page);
  const res = new Response(out.body, out);
  res.headers.delete("Content-Length");
  res.headers.delete("ETag");
  return res;
}

// Ledger page: same curve, same guard. The record sync writes ledger.html weekly and checks its
// <body> data-rp-snapshot / data-rp-net; the curve goes under the headline tiles only when it ends
// on that data-rp-net, and the inserted figure carries no data-rp-* attributes.
async function ledgerPage(request, env) {
  const url = new URL(request.url);
  const page = await env.ASSETS.fetch(request);
  if (page.status !== 200 || !(page.headers.get("Content-Type") || "").includes("text/html")) return page;
  let curve = null;
  try {
    const r = await env.ASSETS.fetch(new Request(new URL("/model-board.json", url)));
    if (r.ok) curve = ((await r.json()).performance || {}).ledgerCurve || null;
  } catch { /* plain page */ }
  if (!curve || !Array.isArray(curve.points) || curve.points.length < 2 || typeof curve.net !== "number") return page;

  let pageNet = null, done = false;
  const out = new HTMLRewriter()
    .on("body", { element(el) { pageNet = el.getAttribute("data-rp-net"); } })
    .on("div.wrap > div.grid3", {
      element(el) {
        if (done || pageNet !== curve.net.toFixed(2)) return;   // different snapshot: leave the page as published
        done = true;
        el.after(homeCurveFigure(curve, true), { html: true });
      },
    })
    .transform(page);
  const res = new Response(out.body, out);
  res.headers.delete("Content-Length");
  res.headers.delete("ETag");
  return res;
}

function homeCurveFigure(c, onLedger = false) {
  const money = n => `${n < 0 ? "−" : "+"}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const pts = c.points.map(p => [String(p[0]), +p[1]]);
  const v = pts.map(p => p[1]);
  const mn = Math.min(0, ...v), mx = Math.max(0, ...v), sp = (mx - mn) || 1;
  const y = n => (44 - (n - mn) / sp * 40).toFixed(2);
  const hi = pts.reduce((a, p) => (p[1] > a[1] ? p : a)), lo = pts.reduce((a, p) => (p[1] < a[1] ? p : a));
  const last = v[v.length - 1];
  const color = last < 0 ? "var(--red)" : "var(--grn)";
  const line = pts.map((p, i) => `${(i / (pts.length - 1) * 100).toFixed(2)},${y(p[1])}`).join(" ");
  const short = iso => longDate(iso).replace(/, \d{4}$/, "");
  const label = `All-books net by graded day, ${longDate(c.first)} to ${longDate(c.last)}: high ${money(hi[1])} on ${longDate(hi[0])}, low ${money(lo[1])} on ${longDate(lo[0])}, ends ${money(last)}.`;
  const mono = "font-family:var(--mono);font-size:10px;color:var(--mut);text-transform:uppercase;letter-spacing:.05em";
  return `
  <figure class="rp-curve" style="margin:0 0 22px;padding:14px 16px 12px;border:1px solid var(--line);border-radius:12px;background:var(--panel)">
    <div style="${mono};display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><span>Bankroll curve · all books, by graded day</span> <span>now <b style="color:${color}">${money(last)}</b></span></div>
    <svg viewBox="0 0 100 48" preserveAspectRatio="none" role="img" aria-label="${esc(label)}" style="display:block;width:100%;height:120px;margin:8px 0 4px">
      <line x1="0" x2="100" y1="${y(0)}" y2="${y(0)}" stroke="var(--dim)" stroke-width="1" stroke-dasharray="2 2" vector-effect="non-scaling-stroke"/>
      <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/>
    </svg>
    <div style="${mono};display:flex;justify-content:space-between"><span>${esc(short(c.first))}</span> <span>${esc(short(c.last))}</span></div>
    <figcaption style="color:var(--mut);font-size:13px;margin-top:8px">High ${money(hi[1])} (${esc(short(hi[0]))}) · low ${money(lo[1])} (${esc(short(lo[0]))}) · dashed line = $0. ${onLedger ? "Every point is the running net of the staked rows listed below." : `Every point is the running net of the graded rows on the <a href="/ledger" style="color:var(--gold)">full public ledger</a>${c.asOf ? ` (published ${esc(longDate(c.asOf))})` : ""}.`}</figcaption>
  </figure>`;
}

// The Claw Machine draws its board in the browser from model-board.json, so crawlers saw only
// "Connecting…". Render the same table, feed line and cards on the server; the page script still
// re-renders on load for people. A frozenSince date (the bake stopped 2026-08-21) is shown as a
// dated snapshot with no track-record figures; the ledger is the live record.
async function clawMachinePage(request, env) {
  const url = new URL(request.url);
  const page = await env.ASSETS.fetch(new Request(new URL("/the-claw-machine", url)));
  if (page.status !== 200 || !(page.headers.get("Content-Type") || "").includes("text/html")) return page;
  let board = null;
  try {
    const r = await env.ASSETS.fetch(new Request(new URL("/model-board.json", url)));
    if (r.ok) board = await r.json();
  } catch { /* fall back to the plain page */ }
  if (!board || !Array.isArray(board.picks)) return page;

  const picks = board.picks.filter(p => p && p.away && p.home);
  const edgeOf = p => (p.edge != null ? +p.edge : +(p.modelProb - p.marketProb).toFixed(1));
  const gradeOf = p => p.grade || (p.confidence >= 80 ? "A" : p.confidence >= 70 ? "B+" : p.confidence >= 60 ? "B" : "PASS");
  const gcls = g => (g === "A" ? "a" : g === "B+" ? "bp" : g === "WATCH" ? "watch" : g === "PASS" ? "pass" : "");
  const odds = n => (n == null ? "—" : n > 0 ? `+${n}` : `${n}`);
  const pct = n => (typeof n === "number" ? `${n.toFixed(1)}%` : "—");
  const frozen = DAY.test(board.frozenSince || "") ? board.frozenSince : "";
  // The board's own day in Pacific time (generatedAt is UTC; an evening PT run is already "tomorrow" in UTC).
  const ptDay = iso => { const d = new Date(iso || ""); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }); };
  const when = frozen || ptDay(board.generatedAt);
  const whenLong = DAY.test(when) ? longDate(when) : "";
  const ledger = '<a href="/ledger" style="color:var(--gold)">ledger</a>';

  const rows = picks.map(p => {
    const e = edgeOf(p), g = gradeOf(p), sport = esc(p.sport || "");
    return `<tr><td><div class="match"><i class="${sport.toLowerCase()}" aria-hidden="true">${sport.slice(0, 1)}</i><span><b>${esc(p.away)} <small>@</small> ${esc(p.home)}</b> <em>${sport}${p.time ? " · " + esc(p.time) : ""}</em></span></div></td><td>${esc(p.market)}</td><td><b>${esc(p.play)}</b></td><td>${odds(p.odds)}</td><td>${pct(p.marketProb)}</td><td><b>${pct(p.modelProb)}</b></td><td><b class="${e >= 0 ? "pos" : "neg"}">${e >= 0 ? "+" : ""}${e.toFixed(1)}</b></td><td><mark class="${gcls(g)}">${esc(g)}</mark></td></tr>`;
  }).join("");
  const qualified = picks.filter(p => edgeOf(p) >= 3).length;
  const avg = (picks.reduce((a, p) => a + edgeOf(p), 0) / (picks.length || 1)).toFixed(1);
  const cards = [
    ["Qualified plays", `${qualified}<small> / ${picks.length}</small>`, "", "edge ≥ 3.0 pp"],
    ["Avg model edge", `${+avg >= 0 ? "+" : ""}${avg}<small> pp</small>`, "gold", "after de-vig"],
    ...(frozen ? [["Board date", esc(whenLong), "", "frozen · not current"], ["Live record", '<a href="/ledger" style="color:inherit">Ledger</a>', "gold", "every graded bet"]] : []),
  ].map(c => `<div class="kpi"><div class="l">${c[0]}</div><div class="n ${c[2]}">${c[1]}</div><div class="s">${c[3]}</div></div>`).join("");
  const feed = frozen
    ? `<b>Board frozen since ${esc(whenLong)}</b> · not current · the live record is on the ${ledger}`
    : `<b>Model board</b> · ${esc(whenLong || "date unknown")}`;
  const notes = Object.entries(board.meta || {})
    .filter(([, m]) => m && m.state)
    .map(([k, m]) => `<p><b>${esc(k.toUpperCase())}</b> · ${esc(m.state)}${m.summary ? ` — ${esc(clip(m.summary, 600))}` : ""}</p>`).join("");

  const set = html => ({ element(el) { el.setInnerContent(html, { html: true }); } });
  const leans = (board.performance || {}).leans || {};
  const leansLine = ["nba", "mlb", "wnba"].filter(k => leans[k] && leans[k].record).map(k => {
    const l = leans[k];
    const roi = typeof l.roiPct === "number" ? `, ${l.roiPct >= 0 ? "+" : "−"}${Math.abs(l.roiPct).toFixed(1)}% at a flat $100` : "";
    const hit = typeof l.hitPct === "number" ? `${l.hitPct.toFixed(1)}%` : "";
    return `${k.toUpperCase()} ${esc(l.record)}${hit || roi ? ` (${hit}${roi})` : ""}`;
  }).join(" · ");
  // Real bankroll curve (performance.ledgerCurve): the same panel the page script draws, so bots get it too.
  const curve = !frozen ? (board.performance || {}).ledgerCurve : null;
  const cents = n => `${n < 0 ? "−" : "+"}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  let curvePanel = null;
  if (curve && Array.isArray(curve.points) && curve.points.length > 1) {
    const v = curve.points.map(p => +p[1]);
    const mn = Math.min(0, ...v), mx = Math.max(0, ...v), sp = (mx - mn) || 1;
    const y = n => (44 - (n - mn) / sp * 40).toFixed(2);
    const last = v[v.length - 1], neg = last < 0 ? "neg" : "";
    const pts = v.map((n, i) => `${(i / (v.length - 1) * 100).toFixed(2)},${y(n)}`).join(" ");
    const label = `All-books net by graded day, ${curve.first} to ${curve.last}: ends ${cents(last)}, high ${cents(mx)}, low ${cents(mn)}`;
    const staked = `$${Math.round(curve.staked).toLocaleString("en-US")}`;
    curvePanel = {
      stats: [["Net P/L", cents(curve.net), curve.net < 0 ? "neg" : "pos"], ["ROI", `${curve.roiPct}%`, ""],
        ["Record", `${curve.won}-${curve.lost}-${curve.push}`, ""], ["Staked", staked, ""]]
        .map(x => `<div><div class="k">${x[0]}</div><div class="v ${x[2]}">${esc(x[1])}</div></div>`).join(""),
      svg: `<svg viewBox="0 0 100 48" preserveAspectRatio="none" role="img" aria-label="${esc(label)}"><line class="zero" x1="0" x2="100" y1="${y(0)}" y2="${y(0)}"/><polyline class="${neg}" points="${pts}"/><circle class="${neg}" cx="100" cy="${y(last)}" r="2.2"/></svg>`,
      cap: `Every graded staked bet, all books, ${esc(longDate(curve.first))} to ${esc(longDate(curve.last))}: ${cents(curve.net)} on ${staked} staked. Same rows as the ${ledger} (published ${esc(longDate(curve.asOf))}); dashed line = $0.`,
    };
  }
  const frozenTitle = `The Claw Machine — model board snapshot (frozen ${whenLong}) · ClawStBets`;
  const frozenDesc = `ClawStBets' model board as of ${whenLong}: model probability vs. the de-vigged market for that slate. Frozen, not current; the graded record is on the ledger. Entertainment & education only.`;
  const meta = value => ({ element(el) { el.setAttribute("content", value); } });
  const out = new HTMLRewriter()
    .on("title", frozen ? { element(el) { el.setInnerContent(frozenTitle); } } : {})
    .on('meta[name="description"]', frozen ? meta(frozenDesc) : {})
    .on('meta[property="og:title"]', frozen ? meta(frozenTitle) : {})
    .on('meta[property="og:description"]', frozen ? meta(frozenDesc) : {})
    .on('meta[name="twitter:title"]', frozen ? meta(frozenTitle) : {})
    .on('meta[name="twitter:description"]', frozen ? meta(frozenDesc) : {})
    .on("#feedDot", frozen ? { element(el) { el.setAttribute("class", "dot demo"); } } : {})
    .on("#feedText", set(feed))
    .on("#metrics", set(cards))
    .on("#rows", set(rows))
    .on("#slateLabel", set(frozen ? `Slate of ${esc(whenLong)} · frozen` : "Today's slate"))
    .on("#detail", set(notes ? `<div class="eyebrow">Model notes${whenLong ? " · " + esc(whenLong) : ""}</div>${notes}` : ""))
    .on("#trackLabel", curvePanel ? set("Track record · all books") : {})
    .on("#bigchart", curvePanel ? set(curvePanel.svg) : {})
    .on("#pstats", curvePanel ? set(curvePanel.stats) : frozen ? set(`<div><div class="k">Live record</div><div class="v">${ledger}</div></div>`) : {})
    .on("#perfCap", !frozen && (curvePanel || leansLine) ? set(`${curvePanel ? curvePanel.cap : ""}${leansLine ? ` Unsized leans: ${leansLine}.` : ""}`.trim()) : frozen ? set(`This board stopped updating on ${esc(whenLong)}, so it shows no track-record figures. Every graded bet, with the current totals, is on the ${ledger}.`) : {})
    .on("#guards", frozen ? set(`<div class="guard"><p><span>Board frozen since ${esc(whenLong)}</span><b>—</b></p></div>`) : {})
    .on("#guardFoot", frozen ? { element(el) { el.setAttribute("style", "display:none"); } } : {})
    .transform(page);
  const res = new Response(out.body, out);
  res.headers.delete("Content-Length");
  res.headers.delete("ETag");
  res.headers.set("Cache-Control", "public, max-age=300");
  return res;
}

// Builds the Markdown from the exact HTML a visitor gets (static page or server-rendered desk issue).
async function markdownPage(request, env, htmlPath) {
  const headers = new Headers({ Accept: "text/html" });
  let target = new URL(htmlPath, request.url);
  let res = await route(new Request(target, { headers }), env);
  const loc = res.headers.get("Location");
  if (res.status >= 300 && res.status < 400 && loc) {   // e.g. /ledger.html -> /ledger
    target = new URL(loc, target);
    if (target.origin !== new URL(request.url).origin) target = new URL(target.pathname, request.url);
    res = await route(new Request(target, { headers }), env);
  }
  if (res.status !== 200 || !(res.headers.get("Content-Type") || "").includes("text/html")) return notFound();
  const canonical = SITE + target.pathname;
  const md = htmlToMarkdown(await res.text(), { url: canonical });
  console.log(JSON.stringify({ md: target.pathname, agent: agentName(request.headers.get("User-Agent")) }));
  return new Response(request.method === "HEAD" ? null : md, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Link": `<${canonical}>; rel="canonical"`,   // same words as the HTML; search engines keep the HTML
      "Cache-Control": "public, max-age=900",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// ---------- feed ----------
async function loadFeed(env, url) {
  try {
    const upstream = await fetch(NOTES_SOURCE, {
      signal: AbortSignal.timeout(6000),
      cf: { cacheTtl: 180, cacheEverything: true },
    });
    if (!upstream.ok) throw new Error("Notes source unavailable");
    const data = await upstream.json();
    if (validFeed(data)) return data;
  } catch {}
  try {  // the bundled backup copy on main
    const backup = await env.ASSETS.fetch(new Request(new URL("/deedee/notes.json", url)));
    const data = backup.ok ? await backup.json() : null;
    if (validFeed(data)) return data;
  } catch {}
  return null;
}

function validFeed(data) {
  return Boolean(data?.notes?.length) && Number.isFinite(Date.parse(data.updatedAt));
}

async function notesResponse(request) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("method", { status: 405 });
  try {
    const upstream = await fetch(NOTES_SOURCE, {
      signal: AbortSignal.timeout(6000),
      cf: { cacheTtl: 180, cacheEverything: true },
    });
    if (!upstream.ok) throw new Error("Notes source unavailable");
    const data = await upstream.json();
    if (!validFeed(data)) throw new Error("Invalid notes");
    return Response.json(data, { headers: { "Cache-Control": "public, max-age=60", "X-Robots-Tag": "noindex" } });
  } catch {
    return Response.json({ error: "Desk feed unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

// ---------- desk pages ----------
async function deskPage(request, env, id) {
  const url = new URL(request.url);
  const shell = await env.ASSETS.fetch(new Request(new URL("/deedee/", url)));
  const feed = await loadFeed(env, url);
  if (!feed) return id ? notFound() : shell;  // the page still renders client-side from its backup copy
  const notes = feed.notes.filter(n => n?.id && n?.title && Array.isArray(n.body));
  const note = id ? notes.find(n => n.id === id) : notes[0];
  if (!note) return notFound();

  const canonical = id ? `${SITE}/deedee/${note.id}` : `${SITE}/deedee/`;
  const title = id ? `${note.searchTitle || note.title} · DeeDee’s Daily DD` : "DeeDee’s Daily DD · AI and chip stocks, explained · ClawStreetBets";
  const description = id
    ? clip(note.body[0], 155)
    : `Today: ${note.title} DeeDee covers one AI or chip stock a day: what moved, why, and the next thing to watch.`;
  const jsonld = id ? articleLd(note, canonical, description) : deskLd(notes);

  const setContent = value => ({ element(el) { el.setAttribute("content", value); } });
  const rewritten = new HTMLRewriter()
    .on("title", { element(el) { el.setInnerContent(title); } })
    .on('meta[name="description"]', setContent(description))
    .on('meta[property="og:title"]', setContent(id ? note.title : "DeeDee’s Daily DD"))
    .on('meta[property="og:description"]', setContent(description))
    .on('meta[property="og:url"]', setContent(canonical))
    .on('meta[property="og:type"]', setContent(id ? "article" : "website"))
    .on('meta[name="twitter:title"]', setContent(id ? note.title : "DeeDee’s Daily DD"))
    .on('meta[name="twitter:description"]', setContent(description))
    .on('link[rel="canonical"]', { element(el) { el.setAttribute("href", canonical); } })
    .on("head", { element(el) {
      el.append(`<link rel="alternate" type="application/rss+xml" title="DeeDee’s Daily DD" href="${SITE}/deedee/feed.xml">`, { html: true });
      if (id) el.append(`<meta property="article:published_time" content="${esc(note.date)}">`, { html: true });
      el.append(`<script type="application/ld+json">${ldJson(jsonld)}</script>`, { html: true });
    } })
    .on("img.portrait", { element(el) { el.setAttribute("src", moodImage(note)); el.setAttribute("width", "640"); el.setAttribute("height", "800"); } })
    .on("#notes-status", { element(el) { el.setInnerContent(`Issue date · ${longDate(note.date)}`); } })
    .on("#stories", { element(el) { el.setInnerContent(issueHtml(note), { html: true }); } })
    .on("section#notes", { element(el) { el.after(archiveHtml(notes, note.id), { html: true }); } })
    .transform(shell);
  const headers = new Headers(rewritten.headers);
  headers.set("Cache-Control", "public, max-age=120");
  headers.delete("ETag");
  return new Response(request.method === "HEAD" ? null : rewritten.body, { status: 200, headers });
}

function issueHtml(note) {
  const perf = note.performance ?? {};
  const label = [note.kind, note.ticker, longDate(note.date)].filter(Boolean).map(esc).join(" · ");
  const paragraphs = note.body.map(p => `<p>${esc(p)}</p>`).join("");
  const sources = (note.sources ?? [])
    .filter(s => /^https:\/\//.test(s?.url ?? ""))
    .map(s => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a></li>`).join("");
  const move = Number.isFinite(perf.stockPct) && Number.isFinite(perf.benchmarkPct)
    ? `<p class="ssr-perf"><strong>${esc(note.ticker)} ${signed(perf.stockPct)}</strong> vs ${esc(perf.benchmark)} ${signed(perf.benchmarkPct)} · ${esc(perf.window)}</p>`
    : "";
  return `<article class="story ssr-story" id="${esc(note.id)}">`
    + `<header class="issue-banner"><p class="eyebrow">${label}</p>`
    + `<h3 class="nb-headline"><a href="/deedee/${esc(note.id)}">${esc(note.title)}</a></h3></header>`
    + `<div class="blurb">${paragraphs}</div>${move}`
    + (note.flowRemark ? `<p class="ssr-flow"><em>Options desk:</em> ${esc(note.flowRemark)}</p>` : "")
    + (sources ? `<h4>Sources</h4><ul class="ssr-sources">${sources}</ul>` : "")
    + `<p class="ssr-disclaimer">DeeDee is a fictional commentator. Not financial advice.</p></article>`;
}

function archiveHtml(notes, currentId) {
  const items = notes.slice(0, 60).map(n => n.id === currentId
    ? `<li><span aria-current="page">${esc(longDate(n.date))} · ${esc(n.ticker)} · ${esc(n.title)}</span></li>`
    : `<li><a href="/deedee/${esc(n.id)}">${esc(longDate(n.date))} · ${esc(n.ticker)} · ${esc(n.title)}</a></li>`).join("");
  return `<nav class="nb-archive" aria-label="Past issues"><h2 class="nb-block">Past issues</h2><ul>${items}</ul></nav>`;
}

function articleLd(note, canonical, description) {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: note.title,
    ...(note.searchTitle ? { alternativeHeadline: note.searchTitle } : {}),
    description,
    url: canonical,
    mainEntityOfPage: canonical,
    datePublished: note.date,
    image: SHARE_IMAGE,
    articleSection: note.kind,
    keywords: [note.ticker, note.symbol, note.kind, "AI stocks", "semiconductors"].filter(Boolean),
    isAccessibleForFree: true,
    author: { "@type": "Organization", name: "ClawStreetBets (DeeDee, a fictional commentator)", url: `${SITE}/deedee/` },
    publisher: { "@type": "Organization", name: "ClawStreetBets", url: SITE, logo: { "@type": "ImageObject", url: `${SITE}/favicon-180.png` } },
    isPartOf: { "@type": "Blog", name: "DeeDee’s Daily DD", url: `${SITE}/deedee/` },
    citation: (note.sources ?? []).map(s => s.url).filter(u => /^https:\/\//.test(u ?? "")),
  };
}

function deskLd(notes) {
  return {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: "DeeDee’s Daily DD",
    url: `${SITE}/deedee/`,
    description: "Daily AI and chip-stock commentary: one stock, one story, the move against SOXX and the next thing to watch. Not financial advice.",
    publisher: { "@type": "Organization", name: "ClawStreetBets", url: SITE },
    blogPost: notes.slice(0, 30).map(n => ({ "@type": "BlogPosting", headline: n.title, url: `${SITE}/deedee/${n.id}`, datePublished: n.date })),
  };
}

// ---------- discovery files ----------
async function sitemap(env, url) {
  const feed = await loadFeed(env, url);
  const notes = feed?.notes?.filter(n => n?.id) ?? [];
  const latest = notes[0]?.date;
  const rows = PAGES.map(p => urlEntry(`${SITE}${p.path}`, p.path === "/deedee/" ? latest : null));
  for (const n of notes) rows.push(urlEntry(`${SITE}/deedee/${n.id}`, n.date));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=900" } });
}

function urlEntry(loc, lastmod) {
  return `  <url><loc>${esc(loc)}</loc>${lastmod && DAY.test(lastmod) ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`;
}

async function llms(env, url) {
  const feed = await loadFeed(env, url);
  const notes = feed?.notes?.filter(n => n?.id && Array.isArray(n.body)) ?? [];
  const lines = [
    "# ClawStreetBets (clawstbets.com)",
    "",
    "> Free daily sports leans with a public, graded betting record, plus DeeDee's Daily DD: short daily commentary on one AI or semiconductor stock. Entertainment and education only; not financial or betting advice. 21+.",
    "",
    "Every staked play on the sports side is graded against the closing line and listed on the public ledger. DeeDee is a fictional illustrated analyst; her desk links primary sources (company releases, filings, price history) for every issue.",
    "",
    "Every page has a plain Markdown copy with the same text: add .md to its address (/ledger.md, /deedee/<issue>.md; the home page is /index.md).",
    "",
    "## Main pages",
    ...PAGES.filter(p => p.note).map(p => `- [${p.title}](${SITE}${p.path}) ([Markdown](${SITE}${mdPathFor(p.path)})): ${p.note}`),
    "",
    "## DeeDee's Daily DD: recent issues",
    ...notes.slice(0, 30).map(n => `- [${n.title}](${SITE}/deedee/${n.id}) ([Markdown](${SITE}/deedee/${n.id}.md)): ${n.date} · ${n.ticker} · ${clip(n.body[0], 160)}`),
    "",
    "## Machine-readable",
    `- [Sitemap](${SITE}/sitemap.xml)`,
    `- [DeeDee RSS feed, full text](${SITE}/deedee/feed.xml)`,
    "",
    "## Policies",
    `- [Terms](${SITE}/terms) · [Privacy](${SITE}/privacy) · [Accessibility](${SITE}/accessibility) · [Refunds](${SITE}/refund)`,
    "",
  ];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=900" } });
}

async function rss(env, url) {
  const feed = await loadFeed(env, url);
  const notes = feed?.notes?.filter(n => n?.id && Array.isArray(n.body)) ?? [];
  const items = notes.slice(0, 30).map(n => {
    const link = `${SITE}/deedee/${n.id}`;
    const html = n.body.map(p => `<p>${esc(p)}</p>`).join("");
    return `<item><title>${esc(n.title)}</title><link>${link}</link><guid isPermaLink="true">${link}</guid>`
      + `<pubDate>${new Date(`${n.date}T20:00:00Z`).toUTCString()}</pubDate><category>${esc(n.ticker)}</category>`
      + `<description>${esc(clip(n.body[0], 300))}</description><content:encoded><![CDATA[${html.replaceAll("]]>", "]]&gt;")}]]></content:encoded></item>`;
  }).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom"><channel>`
    + `<title>DeeDee’s Daily DD</title><link>${SITE}/deedee/</link><atom:link href="${SITE}/deedee/feed.xml" rel="self" type="application/rss+xml"/>`
    + `<description>One AI or chip stock a day: what moved, why, and the next thing to watch. Not financial advice.</description><language>en-us</language>\n${items}\n</channel></rss>\n`;
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=900" } });
}

// ---------- funnel tracker ----------
async function track(request, env) {
  const noindex = { "X-Robots-Tag": "noindex", "Cache-Control": "no-store" };
  if (request.method === "GET") {
    // Daily rollup for the owner: /api/track?day=YYYY-MM-DD&key=<TRACK_READ_KEY>
    const url = new URL(request.url);
    if (!env.TRACK_READ_KEY || !(await sameSecret(url.searchParams.get("key") || "", env.TRACK_READ_KEY))) {
      return new Response("forbidden", { status: 403, headers: noindex });
    }
    const day = url.searchParams.get("day") || new Date().toISOString().slice(0, 10);
    if (!DAY.test(day)) return new Response("bad day", { status: 400, headers: noindex });
    const next = new Date(Date.parse(day + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
    const { results } = await env.DB.prepare(
      "SELECT ev, slot, v, COUNT(*) AS n FROM funnel WHERE t >= ?1 AND t < ?2 GROUP BY ev, slot, v",
    ).bind(day, next).all();
    const counts = {};
    for (const row of results) counts[`${row.ev}:${row.slot}:${row.v}`] = row.n;
    return Response.json({ day, counts }, { headers: noindex });
  }
  if (request.method !== "POST") return new Response("method", { status: 405, headers: noindex });
  // Beacons come only from our own pages: same-origin browsers always send Origin on POST.
  if (!ALLOWED_ORIGINS.has(request.headers.get("Origin") || "")) return new Response(null, { status: 403, headers: noindex });
  if (Number(request.headers.get("Content-Length") || 0) > 1024) return new Response("too big", { status: 413, headers: noindex });
  let body;
  try { body = JSON.parse((await request.text()).slice(0, 1024)); } catch { return new Response("bad", { status: 400, headers: noindex }); }
  const ev = body?.ev === "view" ? "view" : body?.ev === "click" ? "click" : null;
  const slot = String(body?.slot || "");
  const v = body?.v === "a" || body?.v === "b" ? body.v : "-";
  if (!ev || !SLOTS.test(slot)) return new Response("bad", { status: 400, headers: noindex });
  const ref = String(body?.ref || "").slice(0, 80).replace(/[^a-z0-9.\-]/gi, "");
  await env.DB.prepare("INSERT INTO funnel (t, ev, slot, v, ref) VALUES (?1, ?2, ?3, ?4, ?5)")
    .bind(new Date().toISOString(), ev, slot, v, ref).run();
  return new Response(null, { status: 204, headers: noindex });
}


// ---------- link-in-bio ----------
async function loadBioPosts() {
  try {
    const r = await fetch(DATA_RAW + "bio/posts.json", { signal: AbortSignal.timeout(5000), cf: { cacheTtl: 180, cacheEverything: true } });
    const data = r.ok ? await r.json() : null;
    return Array.isArray(data?.posts) ? data.posts.filter(p => /^\d+$/.test(p?.media_id) && /^https:\/\//.test(p?.link)) : [];
  } catch { return []; }
}

async function bioThumb(id) {
  const r = await fetch(`${DATA_RAW}bio/thumbs/${id}.jpg`, { cf: { cacheTtl: 86400, cacheEverything: true } });
  if (!r.ok) return notFound();
  return new Response(r.body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400", "X-Robots-Tag": "noindex" } });
}

async function bioPage(request, env) {
  const url = new URL(request.url);
  const [feed, posts] = await Promise.all([loadFeed(env, url), loadBioPosts()]);
  const notes = (feed?.notes ?? []).filter(n => n?.id && n?.title);
  const [latest, ...older] = notes;
  const issueLink = n => `/deedee/${encodeURIComponent(n.id)}`;
  const hero = latest
    ? `<a class="today" href="${issueLink(latest)}" data-slot="dd_bio_today">
        <span class="tag">Today’s DD · ${esc(longDate(latest.date))}</span>
        <span class="kick">${esc(latest.kicker || latest.ticker || "")}</span>
        <span class="ttl">${esc(latest.title)}</span>
        <span class="go">Read it →</span></a>`
    : `<a class="today" href="/deedee/" data-slot="dd_bio_today"><span class="ttl">Today’s issue</span><span class="go">Read it →</span></a>`;
  const recent = older.slice(0, 3).map(n =>
    `<li><a href="${issueLink(n)}" data-slot="dd_bio_recent"><span class="d">${esc(longDate(n.date))}${n.ticker ? " · " + esc(n.ticker) : ""}</span>${esc(n.title)}</a></li>`).join("");
  const links = BIO_LINKS.map(l => {
    const ext = l.href.startsWith("http");
    return `<a class="lnk" href="${l.href}" data-slot="${l.slot}"${ext ? ' target="_blank" rel="noopener"' : ""}><b>${esc(l.label)}</b><span>${esc(l.sub)}</span></a>`;
  }).join("");
  const grid = posts.slice(0, 12).map(p => {
    const ext = !p.link.startsWith(SITE);
    const href = ext ? p.link : p.link.slice(SITE.length) || "/";
    return `<a class="tile" href="${esc(href)}" data-slot="dd_bio_post_${esc(p.kind || "x")}"${ext ? ' target="_blank" rel="noopener"' : ""}>`
      + `<img src="/dd/t/${p.media_id}.jpg" loading="lazy" width="270" height="480" alt=""><span>${esc(p.title)}</span></a>`;
  }).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DeeDee · links · ClawStreetBets</title>
<meta name="description" content="DeeDee’s links: today’s Daily DD on AI and chip stocks, past issues, TikTok, YouTube and X.">
<link rel="canonical" href="${SITE}/dd">
<meta property="og:title" content="DeeDee’s links"><meta property="og:description" content="Today’s Daily DD and everywhere else DeeDee posts.">
<meta property="og:url" content="${SITE}/dd"><meta property="og:type" content="website"><meta property="og:image" content="${SHARE_IMAGE}">
<meta name="twitter:card" content="summary"><meta name="theme-color" content="#24211e">
<link rel="icon" type="image/svg+xml" href="/deedee/assets/kiss.svg"><link rel="apple-touch-icon" href="/deedee/assets/dd-share.jpg">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Caveat:wght@700&family=Special+Elite&family=Inter:wght@400;600;800&display=swap">
<style>
:root{color-scheme:light;--desk:#24211e;--paper:#fbfaf6;--ink:#1f1f22;--muted:#55525a;--blue:#23409a;--red:#c8251f;--gold:#ffd84a;--pink:#ff5fa8;--rule:rgba(84,132,204,.32)}
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:var(--desk);color:var(--ink);font:16px/1.45 Inter,system-ui,sans-serif;padding:22px 16px 40px}
main{max-width:460px;margin:0 auto;background:var(--paper);background-image:repeating-linear-gradient(180deg,transparent 0 27px,var(--rule) 27px 28px);border-radius:6px;padding:28px 20px 24px;box-shadow:0 18px 40px rgba(0,0,0,.45)}
header{text-align:center}
.pol{margin:4px auto 8px;width:200px;background:#f7f3ea;padding:10px 10px 0;transform:rotate(-3deg);box-shadow:0 10px 22px rgba(0,0,0,.3),0 1px 2px rgba(0,0,0,.25)}
.pol img{display:block;width:100%;height:auto;aspect-ratio:4/5;object-fit:cover;box-shadow:inset 0 0 0 1px rgba(0,0,0,.08)}
.pol figcaption{font:700 1.35rem/2.3rem Caveat,cursive;color:var(--blue)}
h1{font:700 2.3rem/1 Caveat,cursive;margin:10px 0 2px}.h{font:.95rem "Special Elite",monospace;color:var(--muted);margin:0}.dek{margin:8px 0 18px;font-size:.95rem}
a{color:inherit;text-decoration:none}
.today{display:block;background:var(--gold);border:2px solid var(--ink);border-radius:8px;padding:14px 16px;box-shadow:4px 4px 0 var(--ink);transform:rotate(-.6deg);margin-bottom:22px}
.today span{display:block}.tag{font:.8rem "Special Elite",monospace;text-transform:uppercase;letter-spacing:.04em}.kick{font-weight:800;color:#a81d18;margin-top:6px;font-size:.9rem}
.ttl{font-weight:800;font-size:1.15rem;line-height:1.25;margin-top:2px}.go{margin-top:8px;font:700 1.3rem Caveat,cursive;color:var(--blue)}
.lnk{display:flex;justify-content:space-between;align-items:center;gap:10px;background:#fff;border:2px solid var(--ink);border-radius:8px;padding:12px 14px;margin-bottom:10px;box-shadow:3px 3px 0 var(--ink)}
.lnk span{color:var(--muted);font-size:.85rem;text-align:right}.lnk:hover,.today:hover{transform:translate(-1px,-1px);box-shadow:5px 5px 0 var(--pink)}
h2{font:700 1.5rem Caveat,cursive;margin:22px 0 6px;color:var(--blue)}ul{list-style:none;margin:0;padding:0}
li a{display:block;padding:8px 0;border-bottom:1px dashed #bbb;font-weight:600;font-size:.95rem}li .d{display:block;font:400 .78rem "Special Elite",monospace;color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin:0 -8px}
.tile{position:relative;display:block;aspect-ratio:3/4;overflow:hidden;background:#222;border-radius:3px}
.tile img{width:100%;height:100%;object-fit:cover;display:block}
.tile span{position:absolute;inset:auto 0 0 0;padding:16px 6px 5px;font-size:.66rem;line-height:1.2;font-weight:600;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.82));display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.tile:hover img{opacity:.85}.gnote{margin:-2px 0 8px;font:.8rem "Special Elite",monospace;color:var(--muted)}
footer{margin-top:22px;text-align:center;font:.8rem "Special Elite",monospace;color:var(--muted)}a:focus-visible{outline:2px dashed var(--red);outline-offset:3px}
</style><style id="a11y-base">a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,summary:focus-visible,[tabindex]:focus-visible{outline:3px solid #23409a;outline-offset:2px}.skip-link{position:absolute;left:8px;top:-60px;z-index:10000;padding:10px 14px;background:#15171C;color:#fff;font:600 14px/1.2 system-ui,sans-serif;border-radius:4px;text-decoration:none}.skip-link:focus{top:8px}@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}</style><script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "79a414acd13c4c2a82d2cebbe2640607"}'></script></head><body><a class="skip-link" href="#main-content">Skip to content</a><main id="main-content">
<header><figure class="pol"><img src="${moodImage(latest)}" width="640" height="800" alt="DeeDee, today’s mood"><figcaption>today’s mood</figcaption></figure><h1>DeeDee</h1><p class="h">@clawstbetsdd</p>
<p class="dek">One AI or chip stock a day: what moved, why, and the next thing I’m watching.</p></header>
${hero}
${grid ? `<h2>Tap a post</h2><p class="gnote">Saw it on my feed? Tap it for the link.</p><div class="grid">${grid}</div>` : ""}
<h2>Everywhere else</h2>
${links}
${recent ? `<h2>Last few issues</h2><ul>${recent}</ul>` : ""}
<footer>Not financial advice, just dd. · <a href="/">ClawStreetBets</a></footer>
</main>
<script>
(function(){function b(ev,slot){try{var d=JSON.stringify({ev:ev,slot:slot,ref:(document.referrer?new URL(document.referrer).hostname:"")});if(navigator.sendBeacon)navigator.sendBeacon("/api/track",new Blob([d],{type:"application/json"}));else fetch("/api/track",{method:"POST",body:d,keepalive:true,headers:{"Content-Type":"application/json"}})}catch(e){}}
b("view","dd_bio");document.addEventListener("click",function(e){var a=e.target.closest("a[data-slot]");if(a)b("click",a.dataset.slot)});})();
</script></body></html>`;
  return new Response(request.method === "HEAD" ? null : html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=120" },
  });
}

// ---------- helpers ----------
function notFound() {
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Not found · ClawStreetBets</title>`
    + `<p>That page isn’t here. Try <a href="/">ClawStreetBets</a> or <a href="/deedee/">DeeDee’s Daily DD</a>.</p>`,
    { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60" } },
  );
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function ldJson(obj) {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}

function clip(text, max) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : cut.length) + "…";
}

function longDate(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function signed(n) {
  return `${n > 0 ? "+" : ""}${Number(n).toFixed(2)}%`;
}

async function sameSecret(given, expected) {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, expected].map(s => crypto.subtle.digest("SHA-256", enc.encode(s))));
  return crypto.subtle.timingSafeEqual(a, b);
}
