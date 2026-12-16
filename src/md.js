// HTML -> Markdown for AI agents.
//
// Serves a clean Markdown copy of any page at <page>.md (and to clients that send
// Accept: text/markdown). Ramp's 2026 test found Markdown was the one format that reliably showed
// up in AI answers, beating stripped HTML and schema-heavy pages. The Markdown carries the same
// words a visitor sees: callers must apply any paywall cut to the HTML BEFORE converting it.
//
// Pure string code with no Worker APIs, so `node src/md_test.mjs` can exercise it locally.

const SKIP = new Set([
  "script", "style", "svg", "noscript", "template", "iframe", "form", "button", "nav",
  "footer", "select", "dialog", "canvas", "video", "audio", "object", "head", "input", "label",
]);
const VOID = new Set(["br", "img", "hr", "meta", "link", "input", "source", "wbr", "area", "col", "track", "embed", "param", "base"]);
const BLOCK = new Set([
  "p", "div", "section", "article", "aside", "main", "figure", "figcaption", "header", "details",
  "summary", "dl", "dt", "dd", "address", "hgroup", "center",
]);

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–",
  hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", middot: "·", times: "×", minus: "−",
  rarr: "→", larr: "←", uarr: "↑", darr: "↓", copy: "©", reg: "®", trade: "™", deg: "°", plusmn: "±",
  bull: "•", euro: "€", pound: "£", yen: "¥", cent: "¢", sect: "§", para: "¶", le: "≤", ge: "≥",
  asymp: "≈", ne: "≠", thinsp: " ", ensp: " ", emsp: " ", zwj: "", zwnj: "", shy: "" };

export function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return m; }
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

function attrs(raw) {
  const out = {};
  const re = /([^\s=\/]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(raw))) out[m[1].toLowerCase()] = decode(m[3] ?? m[4] ?? m[5] ?? "");
  return out;
}

function absolute(href, base) {
  if (!href || href.startsWith("#") || href.startsWith("javascript:")) return null;
  try { return new URL(href, base).toString(); } catch { return null; }
}

// Should this element (and everything inside it) be left out of the Markdown?
function skipped(tag, a) {
  if (SKIP.has(tag)) return true;
  if (a["aria-hidden"] === "true" || "hidden" in a) return true;
  const cls = ` ${a.class || ""} `;
  if (tag === "header" && /\s(site-masthead|site-header)\s/.test(cls)) return true;
  if (/\s(skip-link|visually-hidden|sr-only|no-agent)\s/.test(cls)) return true;
  if (a["data-md"] === "skip") return true;
  return false;
}

/**
 * @param {string} html  full HTML document
 * @param {{url: string, site?: string}} opts  url = canonical HTML address of the page
 * @returns {string} Markdown
 */
export function htmlToMarkdown(html, opts) {
  const base = opts.url;
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").trim();
  const desc = (() => {
    const m = html.match(/<meta[^>]+name=["']description["'][^>]*>/i);
    return m ? (attrs(m[0]).content || "").trim() : "";
  })();

  // Prefer <main> when the page has one; otherwise the whole body minus chrome.
  let body = html;
  const mainStart = html.search(/<main[\s>]/i);
  const mainEnd = html.search(/<\/main>/i);
  if (mainStart >= 0 && mainEnd > mainStart) body = html.slice(mainStart, mainEnd + 7);
  else {
    const b = html.search(/<body[\s>]/i);
    if (b >= 0) body = html.slice(b);
  }

  // Frames hold the text being built for elements whose output must be post-processed.
  const root = { tag: "#root", buf: "" };
  const stack = [root];
  const lists = []; // {ordered, n}
  let skipDepth = 0, skipTag = null;
  let pre = 0;
  let table = null; // {rows: [[cell...]], row: null, cell: null, head: bool}

  const top = () => stack[stack.length - 1];
  const emit = (s) => {
    if (table && table.cell !== null) { table.cell += s; return; }
    top().buf += s;
  };
  const block = () => emit("\n\n");

  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!doctype[^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)|(<)/gi;
  let m;
  while ((m = re.exec(body))) {
    const [whole, close, rawTag, rawAttrs, text, lt] = m;
    if (text !== undefined || lt !== undefined) {
      if (skipDepth) continue;
      let t = decode(text ?? "<");
      if (!pre) t = t.replace(/\s+/g, " ");
      if (!pre && /^[ ]*$/.test(t)) {   // whitespace between tags: one space, never doubled
        const cur = table && table.cell !== null ? table.cell : top().buf;
        if (t && cur && !/\s$/.test(cur)) emit(" ");
        continue;
      }
      emit(pre ? t : t.replace(/([*_`\[\]])/g, "\\$1"));
      continue;
    }
    if (!rawTag) continue;
    const tag = rawTag.toLowerCase();
    const selfClose = /\/\s*$/.test(rawAttrs || "");

    // Inside a skipped element: only track nesting of the same tag.
    if (skipDepth) {
      if (tag === skipTag && !VOID.has(tag) && !selfClose) skipDepth += close ? -1 : 1;
      continue;
    }

    if (!close) {
      const a = attrs(rawAttrs || "");
      if (skipped(tag, a)) {
        if (!VOID.has(tag) && !selfClose) { skipDepth = 1; skipTag = tag; }
        continue;
      }
      switch (tag) {
        case "h1": case "h2": case "h3": case "h4": case "h5": case "h6":
          block(); emit("#".repeat(+tag[1]) + " "); break;
        case "br": emit(pre ? "\n" : "  \n"); break;
        case "hr": block(); emit("---"); block(); break;
        case "strong": case "b": emit("**"); break;
        case "em": case "i": emit("_"); break;
        case "code": if (!pre) emit("`"); break;
        case "pre": block(); emit("```\n"); pre++; break;
        case "ul": case "ol": lists.push({ ordered: tag === "ol", n: +(a.start || 1) }); if (lists.length === 1) block(); break;
        case "li": {
          const l = lists[lists.length - 1] || { ordered: false, n: 1 };
          const indent = "  ".repeat(Math.max(0, lists.length - 1));
          emit("\n" + indent + (l.ordered ? `${l.n++}. ` : "- "));
          break;
        }
        case "blockquote": stack.push({ tag, buf: "" }); break;
        case "a": {
          const href = absolute(a.href, base);
          stack.push({ tag, buf: "", href });
          break;
        }
        case "img": {
          const alt = (a.alt || "").trim();
          const src = absolute(a.src, base);
          if (alt && src) emit(`![${alt.replace(/[\[\]]/g, "")}](${src})`);
          break;
        }
        case "table": block(); table = { rows: [], row: null, cell: null, prevTable: table }; break;
        case "tr": if (table) table.row = []; break;
        case "td": case "th": if (table) table.cell = ""; break;
        case "dt": block(); emit("**"); break;
        default:
          if (BLOCK.has(tag)) block();
      }
      continue;
    }

    // Closing tags
    switch (tag) {
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": case "p": block(); break;
      case "strong": case "b": emit("**"); break;
      case "em": case "i": emit("_"); break;
      case "code": if (!pre) emit("`"); break;
      case "pre": pre = Math.max(0, pre - 1); emit("\n```"); block(); break;
      case "ul": case "ol": lists.pop(); if (!lists.length) block(); break;
      case "dt": emit("**"); block(); break;
      case "blockquote": {
        if (top().tag !== "blockquote") break;
        const f = stack.pop();
        const q = tidy(f.buf).split("\n").map((l) => (l ? "> " + l : ">")).join("\n");
        block(); emit(q); block();
        break;
      }
      case "a": {
        if (top().tag !== "a") break;
        const f = stack.pop();
        const label = f.buf.replace(/\s+/g, " ").trim();
        if (!label) break;
        emit(f.href && !/^\s*!\[/.test(label) ? `[${label}](${f.href})` : label);
        break;
      }
      case "td": case "th":
        if (table && table.cell !== null) {
          (table.row ||= []).push(table.cell.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim());
          table.cell = null;
        }
        break;
      case "tr": if (table && table.row) { table.rows.push(table.row); table.row = null; } break;
      case "table": {
        if (!table) break;
        const t = table; table = t.prevTable;
        const rows = t.rows.filter((r) => r.some((c) => c));
        if (!rows.length) break;
        const w = Math.max(...rows.map((r) => r.length));
        const pad = (r) => [...r, ...Array(w - r.length).fill("")];
        const lines = [`| ${pad(rows[0]).join(" | ")} |`, `|${" --- |".repeat(w)}`,
          ...rows.slice(1).map((r) => `| ${pad(r).join(" | ")} |`)];
        block(); emit(lines.join("\n")); block();
        break;
      }
      default:
        if (BLOCK.has(tag)) block();
    }
  }
  // Unclosed frames (malformed HTML): fold them back in order.
  while (stack.length > 1) { const f = stack.pop(); top().buf += f.buf; }

  const head = [];
  if (title) head.push(`# ${title}`);
  if (desc) head.push(`> ${desc}`);
  head.push(`Source: ${base}`);
  let md = tidy(root.buf);
  // Drop a leading H1 that repeats the <title>.
  const firstH1 = md.match(/^# (.+)\n/);
  if (firstH1 && title && title.startsWith(firstH1[1].trim().slice(0, 40))) md = md.slice(firstH1[0].length).trimStart();
  return head.join("\n\n") + "\n\n" + md + "\n";
}

function tidy(s) {
  return s
    .split("\n").map((l) => l.replace(/[ \t]+$/g, (t) => (t === "  " ? t : "")).replace(/^ (?=\S)/, "")).join("\n")
    .replace(/\*\*\s*\*\*/g, "").replace(/(^|\s)__(\s|$)/g, "$1$2")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Map a .md request path to the HTML page behind it: /index.md -> /, /a/index.md -> /a/, /a/b.md -> /a/b
export function htmlPathFor(mdPath) {
  if (!mdPath.endsWith(".md")) return null;
  let p = mdPath.slice(0, -3);
  if (p.endsWith("/index")) p = p.slice(0, -5);
  return p || "/";
}

// The .md address for an HTML page path: / -> /index.md, /a/ -> /a/index.md, /a/b -> /a/b.md
export function mdPathFor(htmlPath) {
  let p = htmlPath.replace(/\.html$/, "");
  if (p.endsWith("/")) p += "index";
  return p + ".md";
}

// Which AI agent (if any) sent this request. Used only for logging which bots read the Markdown.
export function agentName(ua) {
  const m = (ua || "").match(/GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai|PerplexityBot|Perplexity-User|Google-Extended|GoogleOther|Googlebot|bingbot|DuckAssistBot|MistralAI-User|meta-external\w+|Amazonbot|Applebot|Bytespider|CCBot|cohere-ai|YouBot|PhindBot|DeepSeek\w*|Grok\w*|xAI\w*|Kagibot/i);
  return m ? m[0] : null;
}

export function wantsMarkdown(request) {
  const accept = request.headers.get("Accept") || "";
  if (!/text\/markdown/i.test(accept)) return false;
  // Only when Markdown is preferred over HTML (or HTML isn't listed at all).
  const q = (type) => {
    const part = accept.split(",").find((p) => p.trim().toLowerCase().startsWith(type));
    if (!part) return -1;
    const qm = part.match(/;\s*q=([\d.]+)/);
    return qm ? parseFloat(qm[1]) : 1;
  };
  return q("text/markdown") >= q("text/html");
}
