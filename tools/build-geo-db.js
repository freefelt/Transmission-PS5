#!/usr/bin/env node
// Builds patches/web-client/geo/ps5-geo.bin: a compact IP -> country table for the peer flags of the web interface.
//
// Source: the "delegated-*-extended-latest" statistics files of the five Regional Internet Registries (AFRINIC, APNIC, ARIN,
// LACNIC, RIPE NCC). They are published for free without a key; they list which country each IPv4/IPv6 block is allocated
// or assigned to (registration country, not the exact location; good enough for a flag). See THIRD_PARTY_NOTICES.md.
//
// Usage:
//   node tools/build-geo-db.js --fetch <dir>      download the five files into <dir> (needs network), then build
//   node tools/build-geo-db.js <dir>              build from files already in <dir>
//   [--out <file>]                                default: patches/web-client/geo/ps5-geo.bin
//
// Output format (binary, read by patches/web-client/js/ps5-geo.js):
//   "PSG1", N (byte), N two-letter codes (index 0 = "--" = no country),
//   then two lists (IPv4 in /24 units, IPv6 in /48 units = the top 48 bits): count (varint), count x (delta of the start (varint), code index (byte)).
//   A record covers the addresses up to the next record. Unassigned gaps take the country before them (they carry no peers).
'use strict';
const fs = require('fs');
const path = require('path');

const FILES = {
  'delegated-afrinic-extended-latest': 'https://ftp.afrinic.net/pub/stats/afrinic/delegated-afrinic-extended-latest',
  'delegated-apnic-extended-latest': 'https://ftp.apnic.net/stats/apnic/delegated-apnic-extended-latest',
  'delegated-arin-extended-latest': 'https://ftp.arin.net/pub/stats/arin/delegated-arin-extended-latest',
  'delegated-lacnic-extended-latest': 'https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-extended-latest',
  'delegated-ripencc-extended-latest': 'https://ftp.ripe.net/pub/stats/ripencc/delegated-ripencc-extended-latest',
};

function parseArgs(argv) {
  const a = { fetch: false, dir: null, out: path.join(__dirname, '..', 'patches', 'web-client', 'geo', 'ps5-geo.bin') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--fetch') a.fetch = true;
    else if (argv[i] === '--out') a.out = argv[++i];
    else a.dir = argv[i];
  }
  if (!a.dir) { console.error('usage: build-geo-db.js [--fetch] <dir> [--out file]'); process.exit(2); }
  return a;
}

async function fetchAll(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, url] of Object.entries(FILES)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    fs.writeFileSync(path.join(dir, name), Buffer.from(await r.arrayBuffer()));
    console.log('fetched', name);
  }
}

function v6top48(s) {
  // first 3 groups of an IPv6 address (the delegations are /48 or shorter in practice)
  let parts;
  if (s.includes('::')) {
    const [h, t] = s.split('::');
    const hp = h ? h.split(':') : [], tp = t ? t.split(':') : [];
    parts = hp.concat(new Array(8 - hp.length - tp.length).fill('0'), tp);
  } else parts = s.split(':');
  return BigInt('0x' + (parts[0] || '0')) << 32n | BigInt('0x' + (parts[1] || '0')) << 16n | BigInt('0x' + (parts[2] || '0'));
}

function build(dir) {
  const v4 = [], v6 = [];
  let date = '';
  for (const name of Object.keys(FILES)) {
    const text = fs.readFileSync(path.join(dir, name), 'latin1');
    for (const line of text.split('\n')) {
      if (!line || line[0] === '#') continue;
      const f = line.split('|');
      if (f.length < 7) continue;
      if (/^\d+(\.\d+)?$/.test(f[0]) && /^\d{8}$/.test(f[5] || '') && f[5] > date) date = f[5];  // version line: ...|enddate|...
      const cc = f[1], type = f[2], status = f[6];
      if (!/^[A-Z]{2}$/.test(cc) || (status !== 'allocated' && status !== 'assigned')) continue;
      if (type === 'ipv4') {
        const p = f[3].split('.').map(Number);
        const start = ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
        v4.push([start, start + Number(f[4]), cc]);
      } else if (type === 'ipv6') {
        const len = Number(f[4]);
        if (len > 48) continue;  // too fine for the 48-bit table (rare); the covering block decides
        const start = v6top48(f[3]);
        v6.push([start, start + (1n << BigInt(48 - len)), cc]);
      }
    }
  }
  return { v4, v6, date };
}

// a gap (no country) takes the country before it: unassigned space does not show up as peers, and a run is cheaper than a gap;
// records that fall onto the same unit keep the last one; neighbours of one country are merged
function runs(list) {
  const out = [];
  for (const [st, cc] of list) {
    if (cc === '--' && out.length) continue;
    if (out.length && out[out.length - 1][0] === st) { out[out.length - 1][1] = cc; }
    else out.push([st, cc]);
    if (out.length > 1 && out[out.length - 2][1] === out[out.length - 1][1]) out.pop();
  }
  return out;
}

// sorted [start,end,cc] -> [[start,cc]...] with gaps as '--' and neighbours of one country merged
function flatten(list, zero) {
  list.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const out = [];
  let end = zero;
  for (const [s, e, cc] of list) {
    if (e <= end) continue;                       // fully inside the previous block
    const st = s < end ? end : s;
    if (st > end && (!out.length || out[out.length - 1][1] !== '--')) out.push([end, '--']);
    if (!out.length || out[out.length - 1][1] !== cc) out.push([st, cc]);
    end = e;
  }
  out.push([end, '--']);
  if (out.length && out[0][0] !== zero) out.unshift([zero, '--']);
  return out;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.fetch) await fetchAll(a.dir);
  const { v4, v6, date } = build(a.dir);
  const r4 = flatten(v4, 0), r6 = flatten(v6, 0n);
  const ccs = ['--', ...[...new Set([...r4, ...r6].map((r) => r[1]).filter((c) => c !== '--'))].sort()];
  if (ccs.length > 255) throw new Error('too many countries');
  const idx = new Map(ccs.map((c, i) => [c, i]));
  const s4 = runs(r4.map(([st, cc]) => [Math.floor(Math.min(st, 0xffffffff) / 256), cc]));       // /24 units
  const s6 = runs(r6.map(([st, cc]) => [Number(st > 0xffffffffffffn ? 0xffffffffffffn : st), cc])); // /48 units
  const bytes = [];
  const varint = (v) => { while (v >= 128) { bytes.push((v % 128) | 128); v = Math.floor(v / 128); } bytes.push(v); };
  bytes.push(0x50, 0x53, 0x47, 0x31, ccs.length);              // "PSG1", number of codes
  for (const c of ccs) bytes.push(c.charCodeAt(0), c.charCodeAt(1));
  for (const list of [s4, s6]) {
    varint(list.length);
    let prev = 0;
    for (const [st, cc] of list) { varint(st - prev); bytes.push(idx.get(cc)); prev = st; }
  }
  const buf = Buffer.from(bytes);
  fs.mkdirSync(path.dirname(a.out), { recursive: true });
  fs.writeFileSync(a.out, buf);
  console.log(`geo: ${date}, ${ccs.length - 1} countries, ${s4.length} IPv4 and ${s6.length} IPv6 records, ${buf.length} bytes -> ${a.out}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
