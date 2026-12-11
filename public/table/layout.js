/* Ram's BJ Friend — LIVE TABLE LAYOUT: where the dealer and the boxes are
 *
 * The zones (dealer, box 1, box 2) used to sit where we guessed a table would
 * be. Filming the practice game they did not fit: both boxes fell in box 1's
 * zone, and nothing ever read as box 2. So the camera now finds them itself.
 *
 * From the corners read over the whole picture during a deal:
 *  - the two corners of one card (same code, close) are one card;
 *  - cards close together are one hand;
 *  - the hands on the lowest row are the boxes, left to right; the single hand
 *    above them is the dealer's. Anything else on view (a third row, a hand
 *    beside the dealer) and it is not a clear deal: keep looking. A lone
 *    corner beside real hands is a misread (a label), and is left out.
 * Then a zone around each, with room for the cards still to come: boxes take
 * hits to the right (a box's zone runs up to where the next box starts, so a
 * long hand never spills into it), the dealer draws to either side.
 *
 * Sizes are in "s", the size of one corner read, so the same rules work on a
 * laptop screen filmed close up and on a real table across the room.
 *
 * Pure logic, no DOM: tested with plain lists of reads.
 */
(function (root) {
  'use strict';

  var PAIR = 6;     // the two corners of one card are this close (a real card's are ~5 s apart)
  var JOIN = 4;     // cards of one hand have corners this close (practice cards ~2.6 s)
  var MIN_CONF = 0.5;

  function size(d) { return Math.max(d.w, d.h); }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function median(xs) { var v = xs.slice().sort(function (a, b) { return a - b; }); return v[v.length >> 1]; }

  /* reads: [{code, conf, x, y, w, h}] in frame pixels over the whole picture.
     W, H: the frame size. Returns null, or {rects: {D, B1, B2} as fractions of
     the frame, boxes: 1 or 2, s, hands: {D: [codes], B1: [...], B2: [...]}}. */
  function find(reads, W, H) {
    var dets = (reads || []).filter(function (d) { return d.conf >= MIN_CONF; });
    if (dets.length < 2) return null;
    var s = median(dets.map(size));
    // Odd sizes are not cards of this table (a label, a far-off read).
    dets = dets.filter(function (d) { var z = size(d); return z > 0.6 * s && z < 1.7 * s; });

    // Cards: pair the corners.
    var cards = [];
    dets.slice().sort(function (a, b) { return b.conf - a.conf; }).forEach(function (d) {
      var c = null;
      for (var i = 0; i < cards.length && !c; i++) {
        if (cards[i].code === d.code && cards[i].pts.length < 2 && dist(cards[i].pts[0], d) <= PAIR * s) c = cards[i];
      }
      if (c) c.pts.push(d); else cards.push({ code: d.code, pts: [d] });
    });

    // Hands: cards linked by corners within JOIN.
    var parent = cards.map(function (_, i) { return i; });
    function top(i) { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; }
    for (var i = 0; i < cards.length; i++) {
      for (var j = i + 1; j < cards.length; j++) {
        var near = cards[i].pts.some(function (p) { return cards[j].pts.some(function (q) { return dist(p, q) <= JOIN * s; }); });
        if (near) parent[top(i)] = top(j);
      }
    }
    var groups = {};
    cards.forEach(function (c, i) { (groups[top(i)] = groups[top(i)] || []).push(c); });
    // How far apart a card's two corners are, from the cards read at both; a
    // card read at one corner may stretch that far either way (which corner it
    // is cannot be told). Its "reach" is used to place the lines between zones.
    var both = cards.filter(function (c) { return c.pts.length === 2; });
    var dx = both.length ? median(both.map(function (c) { return Math.abs(c.pts[0].x - c.pts[1].x); })) : 2 * s;
    var dy = both.length ? median(both.map(function (c) { return Math.abs(c.pts[0].y - c.pts[1].y); })) : 3 * s;
    var hands = Object.keys(groups).map(function (k) {
      var h = { cards: groups[k], x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity,
                rx0: Infinity, ry0: Infinity, rx1: -Infinity, ry1: -Infinity };
      h.cards.forEach(function (c) {
        var ex = c.pts.length === 2 ? 0 : dx, ey = c.pts.length === 2 ? 0 : dy;
        c.pts.forEach(function (p) {
          h.x0 = Math.min(h.x0, p.x - p.w / 2); h.x1 = Math.max(h.x1, p.x + p.w / 2);
          h.y0 = Math.min(h.y0, p.y - p.h / 2); h.y1 = Math.max(h.y1, p.y + p.h / 2);
          h.rx0 = Math.min(h.rx0, p.x - p.w / 2 - ex); h.rx1 = Math.max(h.rx1, p.x + p.w / 2 + ex);
          h.ry0 = Math.min(h.ry0, p.y - p.h / 2 - ey); h.ry1 = Math.max(h.ry1, p.y + p.h / 2 + ey);
        });
      });
      h.cx = (h.x0 + h.x1) / 2;
      return h;
    });
    if (hands.length < 2) return null;

    // A lone corner beside real hands may be a misread (a label, a chip).
    var weak = function (h) { return h.cards.length === 1 && h.cards[0].pts.length === 1; };
    var strong = function (hs) { return hs.filter(function (h) { return !weak(h); }); };
    // The boxes: the lowest hand (of the solid ones, if any) and every hand
    // level with it; boxes may sit a step apart (the practice game's do).
    var low = (strong(hands).length ? strong(hands) : hands).reduce(function (a, b) { return b.y1 > a.y1 ? b : a; });
    var row = hands.filter(function (h) { return h.y1 >= low.y0 - 2 * s && h.y0 <= low.y1 + 2 * s; });
    var below = hands.filter(function (h) { return h.y0 > low.y1 + 2 * s; });
    if (strong(below).length) return null;            // a hand below the boxes: not a clear deal
    var rest = hands.filter(function (h) { return row.indexOf(h) === -1 && below.indexOf(h) === -1; });
    if (rest.length > 1 && strong(rest).length === 1) rest = strong(rest);
    if (row.length > 2 && strong(row).length >= 1) row = strong(row);
    // The dealer: one hand, above them.
    if (rest.length !== 1) return null;
    var dealer = rest[0];
    var rowTop = Math.min.apply(null, row.map(function (h) { return h.y0; }));
    if (dealer.y1 + s > rowTop) return null;
    // More boxes than two (other players): Ram's are the two nearest the middle.
    if (row.length > 2) {
      row.sort(function (a, b) { return Math.abs(a.cx - W / 2) - Math.abs(b.cx - W / 2); });
      row = row.slice(0, 2);
    }
    row.sort(function (a, b) { return a.cx - b.cx; });
    if (row.length === 2 && row[0].x1 > row[1].x0) return null;     // overlapping "boxes": not two hands side by side

    // The zones. A corner read may be either corner of its card, and a card
    // reaches CARD s beyond it, so every outer edge leaves at least that.
    var CARD = 6;
    var rowReach = Math.min.apply(null, row.map(function (h) { return h.ry0; }));
    // Half way between where the dealer's cards may reach down to and the boxes'
    // up to; never past a corner actually read.
    var splitY = Math.min(rowTop - 0.5 * s, Math.max(dealer.y1 + 0.5 * s, (dealer.ry1 + rowReach) / 2));
    var bottom = Math.max.apply(null, row.map(function (h) { return h.y1; })) + CARD * s;
    var D = { x0: dealer.x0 - 8 * s, x1: dealer.x1 + 8 * s, y0: dealer.y0 - CARD * s, y1: splitY };
    var B1, B2, L = row[0];
    if (row.length === 2) {
      // Box 2 starts where its first card does (hits go right, into its own
      // zone); a long box 1 may run up to it, so the line hugs box 2.
      var R = row[1], splitX = R.rx0 - 1.5 * s;
      if (splitX < L.rx1 + 0.5 * s) splitX = (L.rx1 + R.rx0) / 2;
      splitX = Math.min(R.x0 - 0.5 * s, Math.max(L.x1 + 0.5 * s, splitX));
      B1 = { x0: L.x0 - CARD * s, x1: splitX, y0: splitY, y1: bottom };
      B2 = { x0: splitX, x1: R.x1 + 10 * s, y0: splitY, y1: bottom };
    } else {
      // One box seen: box 2 is the next place to its right (or left, at the edge).
      B1 = { x0: L.x0 - CARD * s, x1: L.x1 + 10 * s, y0: splitY, y1: bottom };
      var wid = B1.x1 - B1.x0;
      B2 = B1.x1 + 2 * s < W ? { x0: B1.x1, x1: B1.x1 + wid, y0: splitY, y1: bottom }
                             : { x0: B1.x0 - wid, x1: B1.x0, y0: splitY, y1: bottom };
    }
    function frac(r) {
      var x0 = Math.max(0, Math.min(W, r.x0)), x1 = Math.max(0, Math.min(W, r.x1));
      var y0 = Math.max(0, Math.min(H, r.y0)), y1 = Math.max(0, Math.min(H, r.y1));
      return { x: x0 / W, y: y0 / H, w: Math.max(0, x1 - x0) / W, h: Math.max(0, y1 - y0) / H };
    }
    var codes = function (h) { return h ? h.cards.map(function (c) { return c.code; }) : []; };
    var corners = function (h) {
      var out = [];
      if (h) h.cards.forEach(function (c) { c.pts.forEach(function (p) { out.push(frac({ x0: p.x - p.w / 2, x1: p.x + p.w / 2, y0: p.y - p.h / 2, y1: p.y + p.h / 2 })); }); });
      return out;
    };
    return { rects: { D: frac(D), B1: frac(B1), B2: frac(B2) }, boxes: row.length, s: s,
             hands: { D: codes(dealer), B1: codes(row[0]), B2: codes(row[1]) },
             corners: { D: corners(dealer), B1: corners(row[0]), B2: corners(row[1]) },
             // a card's top-left to bottom-right corner, in frame pixels (measured: null if no card was read at both)
             pair: both.length ? { dx: dx, dy: dy } : null };
  }

  /* Two layouts close enough to be the same table: every zone within a few
     percent of the frame. */
  function same(a, b, tol) {
    if (!a || !b) return false;
    tol = tol || 0.04;
    return ['D', 'B1', 'B2'].every(function (z) {
      var p = a[z] || a.rects && a.rects[z], q = b[z] || b.rects && b.rects[z];
      if (!p || !q) return false;
      return Math.abs(p.x - q.x) < tol && Math.abs(p.y - q.y) < tol
        && Math.abs(p.x + p.w - q.x - q.w) < tol && Math.abs(p.y + p.h - q.y - q.h) < tol;
    });
  }

  /* The zones in use still hold this deal: every corner of the dealer's hand
     in the dealer's zone, of each box in its own zone. Then there is no reason
     to move them, though a fresh fit would differ a little. One box found: in
     either box zone, corner by corner (a long box 1 can run up to box 2 and be
     found as one hand with it). */
  function fits(rects, found) {
    if (!rects || !found) return false;
    var e = 0.005;
    var inside = function (a, r) {
      return !!r && a.x >= r.x - e && a.y >= r.y - e && a.x + a.w <= r.x + r.w + e && a.y + a.h <= r.y + r.h + e;
    };
    var all = function (pts, ok) { return pts.every(ok); };
    if (!all(found.corners.D, function (a) { return inside(a, rects.D); })) return false;
    if (found.boxes === 2) {
      return all(found.corners.B1, function (a) { return inside(a, rects.B1); })
        && all(found.corners.B2, function (a) { return inside(a, rects.B2); });
    }
    return all(found.corners.B1, function (a) { return inside(a, rects.B1) || inside(a, rects.B2); });
  }

  /* The whole picture as overlapping tiles, each about as big as a zone, so a
     corner is read at the size the zones read it. Fractions of the frame. */
  function tiles(W, H) {
    var cols = W >= H ? 3 : 2, rows = W >= H ? 2 : 3;
    var tw = Math.min(1, 1 / cols + 0.12), th = Math.min(1, 1 / rows + 0.15), out = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var x = cols === 1 ? 0 : c * (1 - tw) / (cols - 1), y = rows === 1 ? 0 : r * (1 - th) / (rows - 1);
        out.push({ x: x, y: y, w: tw, h: th });
      }
    }
    return out;
  }

  /* A card lying across two zones' border has a corner in each: the same code,
     one card apart (pair = {dx, dy}, top-left to bottom-right, frame pixels).
     The corner outside the zone that holds the card's middle is dropped from this
     cycle's reads, so the card counts once, in its own zone. reads: this cycle's
     {zone: [det]}; all: every zone's latest reads (a zone not read this cycle
     keeps its last); rects in fractions of the frame (W x H). */
  function dropStraddlers(reads, all, rects, W, H, pair) {
    if (!pair || !pair.dx || !pair.dy) return reads;
    var tol = 0.3 * Math.max(pair.dx, pair.dy), out = {};
    var zoneAt = function (x, y) {
      var fx = x / W, fy = y / H;
      return Object.keys(rects).filter(function (z) {
        var r = rects[z];
        return fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h;
      })[0] || null;
    };
    Object.keys(reads).forEach(function (zone) {
      out[zone] = (reads[zone] || []).filter(function (p) {
        return !Object.keys(all).some(function (other) {
          if (other === zone) return false;
          return (all[other] || []).some(function (q) {
            if (q.code !== p.code) return false;
            var dx = q.x - p.x, dy = q.y - p.y;
            if (dx * dy <= 0 || Math.abs(Math.abs(dx) - pair.dx) > tol || Math.abs(Math.abs(dy) - pair.dy) > tol) return false;
            return zoneAt((p.x + q.x) / 2, (p.y + q.y) / 2) === other;     // the card's middle is over there
          });
        });
      });
    });
    return out;
  }

  root.BJFLayout = { find: find, same: same, fits: fits, tiles: tiles, dropStraddlers: dropStraddlers };
})(typeof window !== 'undefined' ? window : globalThis);
