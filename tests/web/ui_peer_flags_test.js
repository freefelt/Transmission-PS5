// The country flag in front of the peer address (ps5-geo.js + ps5-geo.bin, inspector tab "Peers").
// Self-contained: no daemon. Part 1 checks the lookup in Node against the real table; part 2 serves the patched web client
// (PS5TM_WEB_DIR, default .deps/build/generated/web_public_html) with a mock RPC that returns peers, opens it in Chrome and checks
// the DOM (the emoji itself is checked as text: whether Chrome can draw it depends on the fonts of the system).
// Also checks that the page makes no request outside the test server (everything is local).
const fs = require("fs"), path = require("path"), http = require("http"), vm = require("vm");
let pass = 0, fail = 0; const check = (n, ok, e) => { (ok ? pass++ : fail++); console.log((ok ? "PASS " : "FAIL ") + n + (e !== undefined ? "  -> " + String(e).slice(0, 300) : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = path.join(__dirname, "..", "..");
const webDir = process.env.PS5TM_WEB_DIR || path.join(root, ".deps/build/generated/web_public_html");
const flagOf = (cc) => String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

// addresses whose country is stable for years (big, old allocations) and the ones that must get no flag
const PEERS = [
  ["8.8.8.8", "US"], ["193.0.6.139", "NL"], ["81.169.145.1", "DE"], ["133.242.0.1", "JP"], ["200.160.2.3", "BR"], ["196.216.64.1", "MU"],
  ["2001:4860:4860::8888", "US"], ["2001:67c:2e8:22::c100:68b", "NL"], ["[2a01:238:20a:202:1000::1]", "DE"], ["::ffff:81.169.145.1", "DE"],
  ["192.168.1.20", null], ["10.0.0.5", null], ["127.0.0.1", null], ["100.64.1.1", null], ["fe80::1", null], ["fd00::1", null], ["2001:db8::1", null], ["garbage", null],
];

function unit() {
  const win = { XMLHttpRequest: function () {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, "patches/web-client/js/ps5-geo.js"), "utf8"), { window: win, document: {} });
  const g = win.ps5Geo;
  check("ps5-geo.js defines window.ps5PeerFlag and window.ps5Geo", typeof win.ps5PeerFlag === "function" && g && typeof g.lookup === "function");
  check("before the table is loaded the lookup returns null and does not throw", g.lookup("8.8.8.8") === null);
  const bin = fs.readFileSync(path.join(root, "patches/web-client/geo/ps5-geo.bin"));
  check(`the table ps5-geo.bin parses (${bin.length} bytes, at most 600 KB)`, g.parse(new Uint8Array(bin)) && bin.length < 600 * 1024);
  const bad = PEERS.filter(([ip, cc]) => g.lookup(ip) !== cc).map(([ip, cc]) => `${ip}: ${g.lookup(ip)} != ${cc}`);
  check("lookup: public IPv4/IPv6/IPv4-mapped addresses give their country, private/local/documentation/invalid give none", bad.length === 0, bad.join("; "));
  check("flag(): two regional indicator letters (DE -> \u{1F1E9}\u{1F1EA}), nothing for a bad code", g.flag("DE") === flagOf("DE") && g.flag("x") === "" && g.flag(null) === "");
  const pl = fs.readFileSync(path.join(root, "patches/web-client/web_patch.pl"), "utf8");
  check("web_patch.pl copies ps5-geo.js and ps5-geo.bin and hooks the peer address cell (exactly once)", /ps5-geo\.bin/.test(pl) && /\$n_peer == 1 or die/.test(pl) && /<script src="ps5-geo\.js">/.test(pl));
  const js = fs.readFileSync(path.join(root, "patches/web-client/js/ps5-geo.js"), "utf8");
  check("ps5-geo.js asks no outside address (no http/https URL)", !/https?:\/\//.test(js));
}

function torrent() {
  return {
    id: 1, name: "Flags test", hash_string: "a".repeat(40), status: 4, error: 0, error_string: "", eta: 600, is_finished: false, is_stalled: false,
    labels: [], left_until_done: 50, metadata_percent_complete: 1, peers_connected: PEERS.length, peers_getting_from_us: 0, peers_sending_to_us: PEERS.length,
    percent_done: 0.5, queue_position: 0, rate_download: 1000, rate_upload: 0, recheck_progress: 0, seed_ratio_mode: 0, seed_ratio_limit: 2,
    size_when_done: 100, total_size: 100, trackers: [], download_dir: "/data/torrents", uploaded_ever: 0, upload_ratio: 0, webseeds_sending_to_us: 0,
    added_date: 1700000000, file_count: 1, primary_mime_type: "application/octet-stream", ps5_in_folder: false, priority: 0, have_valid: 50, have_unchecked: 0,
    comment: "", creator: "", date_created: 0, files: [{ name: "a.bin", length: 100, bytes_completed: 50 }], is_private: false, magnet_link: "", piece_count: 1, piece_size: 100,
    activity_date: 1700000000, corrupt_ever: 0, desired_available: 50, downloaded_ever: 50, file_stats: [{ bytes_completed: 50, wanted: true, priority: 0 }],
    start_date: 1700000000, tracker_stats: [], bandwidth_priority: 0, honors_session_limits: true, download_limit: 0, download_limited: false, upload_limit: 0, upload_limited: false,
    peer_limit: 50, peers: PEERS.map(([ip]) => ({ address: ip, client_name: "Test", flag_str: "D", progress: 0.5, rate_to_client: 1000, rate_to_peer: 0, is_encrypted: false, port: 51413 })),
  };
}

function rpc(body) {
  const q = JSON.parse(body || "{}");
  const ok = (result) => JSON.stringify({ jsonrpc: "2.0", id: q.id, result });
  if (q.method === "session_get") return ok({ version: "4.1.4", rpc_version: 18, rpc_version_semver: "6.0.0", download_dir: "/data/torrents", units: { speed_units: ["kB/s", "MB/s", "GB/s", "TB/s"], speed_bytes: 1000, size_units: ["kB", "MB", "GB", "TB"], size_bytes: 1000, memory_units: ["KiB", "MiB", "GiB", "TiB"], memory_bytes: 1024 }, alt_speed_enabled: false, speed_limit_down_enabled: false, speed_limit_up_enabled: false, peer_port: 51413 });
  if (q.method === "session_stats") return ok({ download_speed: 0, upload_speed: 0, torrent_count: 1, active_torrent_count: 1, paused_torrent_count: 0, cumulative_stats: {}, current_stats: {} });
  if (q.method === "torrent_get") {
    const t = torrent(), fields = (q.params && q.params.fields) || Object.keys(t);
    if (q.params && q.params.format === "table") return ok({ torrents: [fields, fields.map((f) => t[f] === undefined ? null : t[f])], removed: [] });
    return ok({ torrents: [Object.fromEntries(fields.map((f) => [f, t[f]]))], removed: [] });
  }
  return ok({});
}

async function browser() {
  if (!fs.existsSync(path.join(webDir, "ps5-geo.bin"))) { check(`the patched web client is in ${webDir}`, false, "run ./build.sh or set PS5TM_WEB_DIR"); return; }
  const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
  const outside = [];
  const srv = http.createServer((req, res) => {
    let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
      if (req.url.startsWith("/transmission/rpc")) { res.writeHead(200, { "Content-Type": "application/json", "X-Transmission-Session-Id": "x" }); return res.end(rpc(body)); }
      let rel = decodeURIComponent(req.url.split("?")[0]).replace(/^\/transmission\/web\/?/, "") || "index.html";
      const f = path.join(webDir, rel);
      if (!f.startsWith(webDir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port, base = `http://127.0.0.1:${port}`;
  const puppeteer = require("puppeteer-core");
  const os = require("os"), prof = fs.mkdtempSync(path.join(os.tmpdir(), "ps5tm-flags-chrome-"));
  const b = await puppeteer.launch({ executablePath: require("./chrome"), userDataDir: prof, args: ["--no-sandbox", "--disable-gpu", "--no-first-run", "--disable-extensions"], headless: "new" });
  try {
    const page = await b.newPage(); await page.setViewport({ width: 1100, height: 800 });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", (r) => { if (!r.url().startsWith(base) && !r.url().startsWith("data:")) { outside.push(r.url()); r.abort(); } else r.continue(); });
    await page.goto(`${base}/transmission/web/`, { waitUntil: "networkidle2" }); await sleep(1500);
    await page.click("#torrent-list li"); await sleep(300);
    await page.evaluate(() => document.getElementById("toolbar-inspector").click()); await sleep(800);
    await page.evaluate(() => { const t = document.querySelector("#inspector input[type=radio][data-page=peers], #inspector [data-page=peers], #inspector-tab-peers"); if (t) t.click(); else { const x = [...document.querySelectorAll("#inspector button, #inspector input, #inspector label")].find((e) => /peers/i.test(e.id + " " + e.getAttribute("aria-label") + " " + e.textContent)); x && x.click(); } });
    await sleep(1500);
    const rows = await page.evaluate(() => [...document.querySelectorAll(".peer-list tr.peer-row td.peer-address")].map((td) => {
      const f = td.querySelector(".ps5-flag");
      return { text: td.textContent, title: td.getAttribute("title"), cc: f ? f.getAttribute("data-cc") : null, flag: f ? f.textContent : null, first: td.firstChild === f };
    }));
    check(`the Peers tab lists all ${PEERS.length} peers`, rows.length === PEERS.length, rows.length);
    const bad = PEERS.filter(([ip, cc]) => { const r = rows.find((x) => x.title === ip); return !r || r.cc !== cc || (cc && (r.flag !== flagOf(cc) || !r.first || r.text !== flagOf(cc) + ip)) || (!cc && r.text !== ip); });
    check("each public address starts with the emoji flag of its country; private, local and IPv6 link-local/ULA addresses have none and stay unchanged", bad.length === 0, bad.map((x) => x[0]).join(", ") + " | " + JSON.stringify(rows.slice(0, 3)));
    await sleep(3500);   // the inspector redraws the rows every 3 s: still exactly one flag per cell
    const dup = await page.evaluate(() => [...document.querySelectorAll(".peer-list td.peer-address")].filter((td) => td.querySelectorAll(".ps5-flag").length > 1).length);
    check("after a refresh each cell still has at most one flag", dup === 0, dup);
    check("no script errors on the page", errors.length === 0, errors.join(" | "));
    check("the page made no request outside the local server", outside.length === 0, outside.join(" "));
    if (process.env.PS5TM_SHOT) await page.screenshot({ path: process.env.PS5TM_SHOT });
  } finally { await b.close(); srv.close(); fs.rmSync(prof, { recursive: true, force: true }); }
}

(async () => {
  unit();
  try { await browser(); } catch (e) { check("browser part ran", false, e.stack); }
  console.log(`peer flags: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
