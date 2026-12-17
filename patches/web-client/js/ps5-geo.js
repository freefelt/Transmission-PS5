/* ps5: the country flag in front of the peer address (inspector, tab "Peers").
   The country comes from a local table (ps5-geo.bin, built by tools/build-geo-db.js from the RIR statistics): no request leaves the
   console. The table is loaded once, when the first peer address is drawn. The flag is the emoji of the two regional indicator letters;
   a browser without such emoji shows two letters or nothing special, the address stays as it was. Old WebKit: plain ES5 here. */
(function () {
  'use strict';
  var G = { state: 0, cc: null, v4s: null, v4c: null, v6s: null, v6c: null, pending: [] };   // state: 0 none, 1 loading, 2 ready, 3 failed

  function parse(b) {
    if (!b || b.length < 5 || b[0] !== 0x50 || b[1] !== 0x53 || b[2] !== 0x47 || b[3] !== 0x31) return false;
    var p = 4, n = b[p++], cc = [], i;
    for (i = 0; i < n; i++) { cc.push(String.fromCharCode(b[p], b[p + 1])); p += 2; }
    function varint() { var v = 0, m = 1, x; do { x = b[p++]; v += (x & 127) * m; m *= 128; } while (x & 128 && p < b.length); return v; }
    function list(wide) {
      var count = varint(), s = wide ? new Float64Array(count) : new Uint32Array(count), c = new Uint8Array(count), cur = 0, k;
      for (k = 0; k < count; k++) { cur += varint(); s[k] = cur; c[k] = b[p++]; }
      return [s, c];
    }
    var a = list(false), v = list(true);   // IPv4 in /24 units, IPv6 in /48 units
    if (p > b.length) return false;
    G.cc = cc; G.v4s = a[0]; G.v4c = a[1]; G.v6s = v[0]; G.v6c = v[1];
    return true;
  }

  function find(s, c, unit) {
    var lo = 0, hi = s.length - 1, r = -1, mid;
    while (lo <= hi) { mid = (lo + hi) >> 1; if (s[mid] <= unit) { r = mid; lo = mid + 1; } else hi = mid - 1; }
    if (r < 0) return null;
    var code = G.cc[c[r]];
    return code && code !== '--' ? code : null;
  }

  function v4(ip) {
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    if (!m) return null;
    var a = +m[1], b = +m[2], c = +m[3], d = +m[4];
    if (a > 255 || b > 255 || c > 255 || d > 255) return null;
    // private, loopback, link-local, CGNAT, "this network", multicast and reserved: no country
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && c === 2) ||
        (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) return null;
    return { v6: false, unit: a * 65536 + b * 256 + c };
  }

  function v6(ip) {
    if (ip.indexOf(':') < 0) return null;
    var s = ip.replace(/%.*$/, ''), parts, head, tail, i;
    var dot = /:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (dot && /^(::ffff:|::)/i.test(s)) return v4(dot[1]);            // IPv4-mapped
    var dbl = s.indexOf('::');
    if (dbl >= 0) {
      head = s.slice(0, dbl) ? s.slice(0, dbl).split(':') : [];
      tail = s.slice(dbl + 2) ? s.slice(dbl + 2).split(':') : [];
      if (head.length + tail.length > 7) return null;
      parts = head.slice();
      for (i = head.length + tail.length; i < 8; i++) parts.push('0');
      parts = parts.concat(tail);
    } else parts = s.split(':');
    if (parts.length !== 8) return null;
    for (i = 0; i < 8; i++) if (!/^[0-9a-f]{1,4}$/i.test(parts[i])) return null;
    var g0 = parseInt(parts[0], 16), g1 = parseInt(parts[1], 16), g2 = parseInt(parts[2], 16);
    // only global unicast 2000::/3; documentation 2001:db8::/32 has no country
    if ((g0 & 0xe000) !== 0x2000 || (g0 === 0x2001 && g1 === 0x0db8)) return null;
    return { v6: true, unit: (g0 * 65536 + g1) * 65536 + g2 };
  }

  function lookup(address) {
    if (G.state !== 2 || typeof address !== 'string') return null;
    var ip = address.replace(/^\[|\]$/g, '').replace(/^\[(.*)\]:\d+$/, '$1');
    var k = v4(ip) || v6(ip);
    if (!k) return null;
    return k.v6 ? find(G.v6s, G.v6c, k.unit) : find(G.v4s, G.v4c, k.unit);
  }

  function flag(code) {
    if (!/^[A-Z]{2}$/.test(code || '')) return '';
    // regional indicator A = U+1F1E6 = surrogates D83C DDE6
    return '\uD83C' + String.fromCharCode(0xDDE6 + code.charCodeAt(0) - 65) + '\uD83C' + String.fromCharCode(0xDDE6 + code.charCodeAt(1) - 65);
  }

  function paint(cell, address) {
    var old = cell.querySelector && cell.querySelector('.ps5-flag');
    if (old) old.parentNode.removeChild(old);
    var code = lookup(address);
    if (!code) return;
    var span = document.createElement('span');
    span.className = 'ps5-flag';
    span.setAttribute('title', code);
    span.setAttribute('data-cc', code);
    span.textContent = flag(code);
    cell.insertBefore(span, cell.firstChild);
  }

  function load() {
    G.state = 1;
    try {
      var x = new XMLHttpRequest();
      x.open('GET', 'ps5-geo.bin', true);
      x.responseType = 'arraybuffer';
      x.onload = function () {
        G.state = (x.status === 200 || x.status === 0) && x.response && parse(new Uint8Array(x.response)) ? 2 : 3;
        var list = G.pending; G.pending = [];
        if (G.state !== 2) return;
        for (var i = 0; i < list.length; i++) if (list[i][0].isConnected !== false) paint(list[i][0], list[i][1]);
      };
      x.onerror = function () { G.state = 3; G.pending = []; };
      x.send();
    } catch (e) { G.state = 3; G.pending = []; }
  }

  // called by the patched peer row of transmission-app.js after the address text was set; never throws
  window.ps5PeerFlag = function (cell, address) {
    try {
      if (G.state === 2) paint(cell, address);
      else if (G.state !== 3) { G.pending.push([cell, address]); if (G.pending.length > 500) G.pending.shift(); if (G.state === 0) load(); }
    } catch (e) { /* a flag is never worth an error */ }
  };
  window.ps5Geo = { lookup: lookup, flag: flag, parse: function (b) { var ok = parse(b); G.state = ok ? 2 : 3; return ok; } };
})();
