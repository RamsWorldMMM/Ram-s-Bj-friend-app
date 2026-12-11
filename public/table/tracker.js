/* Ram's BJ Friend — LIVE TABLE CARD TRACKER
 *
 * Turns a stream of noisy per-frame reads into "this card was dealt, here".
 *
 * What the model gives: corner indices ("pips"), not cards. A card shows up to
 * two (top-left and bottom-right), a card under another shows one, and a read
 * can flicker or be wrong for a frame or two (on our test deck a Queen's "Q"
 * sometimes reads as a 9 of the same suit).
 *
 * So, per zone (dealer, box 1, box 2):
 *  - a PIP TRACK is a position on the table. Each frame's read at that spot is
 *    a vote for a code, weighted by confidence. A flickering misread is outvoted.
 *  - a track becomes a CARD once it has been seen in MIN_SEEN frames and one code
 *    holds MAJORITY of its votes.
 *  - a code counts once per zone per round: both corners of one card are two
 *    tracks with the same code, and must not count twice. (Two identical cards in
 *    one hand, possible with six decks, then need the + button. It is rare.)
 *  - the ROUND ENDS when nothing at all has been read on the table for CLEAR_MS:
 *    the dealer has collected the cards;
 *  - or as soon as the table has been RE-DEALT: every card of this round has
 *    gone from view (absent from its zone's last two reads) and new cards have
 *    settled in its place. A screen game (the practice game filmed off a laptop)
 *    draws the next round straight over the last, with no empty table between,
 *    and a quick dealer can re-deal inside CLEAR_MS. Mid-round this cannot fire:
 *    the earlier cards stay on the table while new ones are dealt.
 *  - a card of this round drawn again ELSEWHERE once its own place is empty
 *    (the practice game's results screen) is not a new card;
 *  - nor is a code read at the far corner of a card already counted (one of
 *    its corners misread), once the layout has measured a card's size;
 *  - nor a code read where a counted card now lies after the whole hand MOVED
 *    (the practice game slides a finished box's cards down; a bumped phone
 *    moves every card): another card of the hand gone from its spot and read
 *    the same distance away says so;
 *  - a hand that moved as a whole keeps what was read of it: each new spot
 *    takes over its old spot's reads, once two corners agree on the move (a
 *    card read once where it lay and once where it slid to is read twice);
 *  - a zone showing another zone's cards (gone from there) is a SUMMARY, the
 *    practice game's results screen: nothing new is counted in it while it does;
 *  - once the table has been seen EMPTY, or showing a summary, the cards that
 *    come back are a new round if most of them are new to their zones, even
 *    before CLEAR_MS (the practice game's betting screen is up for a second or
 *    two, read once if at all), though one of them may be the same code as last
 *    round's card in that box.
 *
 * Pure logic, no DOM, so it is tested with plain streams of detections.
 */
(function (root) {
  'use strict';

  var RECENT = 6;   // reads kept per spot to notice a card dealt on top of it

  function Tracker(opts) {
    opts = opts || {};
    this.minSeen = opts.minSeen || 3;       // frames a spot must be seen
    this.majority = opts.majority || 0.6;   // share of votes the winning code needs
    this.clearMs = opts.clearMs || 2500;    // empty table for this long = round over
    this.expireMs = opts.expireMs || 6000;  // a spot unseen this long is forgotten
    this.pair = null;                       // {dx, dy}: a card's corner to corner, from the layout
    this.reset();
  }

  Tracker.prototype.reset = function () {
    this.tracks = [];               // {zone,x,y,r,votes:{code:w},seen,last,card}
    this.counted = {};              // zone -> {code: true} for this round
    this.roundCards = 0;
    this.emptySince = null;
    this.zoneHas = {};              // zone -> anything read there the last time it was read
    this.history = {};              // zone -> the codes in its last two reads, [{code:true}, …]
    this.onCamera = {};             // zone -> {code: true}: read by the camera this round
    this.readTimes = {};            // zone -> when it was last read, the last two times
    this.summary = {};              // zone -> its last read showed another zone's cards
    this.before = null;             // {zone: {code: true}}: this round's cards, kept when the table emptied
  };

  /* Every card of this round that the camera has seen is gone from its zone's
     last two reads, and some zone has read the same new code twice running.
     (A card entered by hand and never seen by the camera does not count.) */
  Tracker.prototype.redealt = function () {
    var self = this, old = 0;
    if (this.before && this.afterEmpty()) return true;
    var zones = Object.keys(this.counted);
    for (var i = 0; i < zones.length; i++) {
      var zone = zones[i], h = this.history[zone] || [], codes = Object.keys(this.counted[zone]);
      for (var j = 0; j < codes.length; j++) {
        if (!(this.onCamera[zone] && this.onCamera[zone][codes[j]])) continue;
        old += 1;
        if (h.length < 2 || this.stillThere(zone, codes[j])) return false;
      }
    }
    if (!old) return false;
    return Object.keys(this.history).some(function (zone) {
      var h = self.history[zone];
      return h.length === 2 && Object.keys(h[1]).some(function (c) { return h[0][c]; });
    });
  };

  /* The table was seen empty (or showing a summary); it is decided the first
     time a zone reads a code twice running, once no summary is on view: a new
     round if more of what is read is new to its zone than is this round's (one
     card of the new deal may repeat a code), else the camera looked away and
     came back to the same cards. */
  Tracker.prototype.afterEmpty = function () {
    var self = this, fresh = 0, back = 0, twice = false;
    if (Object.keys(this.summary).some(function (z) { return self.summary[z]; })) return false;
    Object.keys(this.history).forEach(function (zone) {
      var h = self.history[zone], last = h[h.length - 1] || {}, was = self.before[zone] || {};
      Object.keys(last).forEach(function (c) {
        var again = h.length === 2 && !!h[0][c];
        if (again) twice = true;
        if (was[c]) back += 1; else if (again) fresh += 1;
      });
    });
    if (!twice) return false;
    this.before = null;
    return fresh > back;
  };

  /* A counted card is still on the table: its code read in one of its zone's
     last two reads, at its own spot or a new one, but not at a spot that holds
     another card of this round. The next round can deal the same code to the
     same box (six or eight decks), where another card was: that is not the old
     card still lying there. */
  Tracker.prototype.stillThere = function (zone, code) {
    var since = (this.readTimes[zone] || [])[0];
    return this.tracks.some(function (t) {
      return t.zone === zone && (!t.card || t.card === code) && t.codeAt && t.codeAt[code] >= since;
    });
  };

  /* A spot at the other corner of a card already settled in this zone (the
     layout knows how far apart a card's two corners are: pair = {dx, dy}, top
     left to bottom right) is that card, even read as another code: one corner
     misread (an upside-down 3 taken for a 5) is not a second card. Returns that
     spot. Which code is the card's: see count(). */
  Tracker.prototype.otherCorner = function (t) {
    var p = this.pair;
    if (!p || !p.dx || !p.dy) return null;
    var tol = 0.25 * Math.max(p.dx, p.dy);
    return this.tracks.filter(function (u) {
      if (u === t || u.zone !== t.zone || !u.card) return false;
      var ddx = t.x - u.x, ddy = t.y - u.y;
      return ddx * ddy > 0 && Math.abs(Math.abs(ddx) - p.dx) < tol && Math.abs(Math.abs(ddy) - p.dy) < tol;
    })[0] || null;
  };

  /* A spot where a counted card of this zone now lies, after the hand moved:
     the card's old spot s is no longer read, t appeared after it, and another
     card of the zone moved the same way (its code gone from spot u and first
     read at u + (t - s) after that). A move, not a jitter: at least a corner's
     size. A new card dealt while the cards stay put has no such witness. */
  Tracker.prototype.moved = function (t, code) {
    var mine = this.tracks.filter(function (u) { return u.zone === t.zone && u !== t; });
    var top = function (u) {
      return u.card || Object.keys(u.votes).sort(function (a, b) { return u.votes[b] - u.votes[a]; })[0];
    };
    return mine.some(function (s) {
      if (!s.card || s.card === code || s.last >= t.first) return false;
      var vx = t.x - s.x, vy = t.y - s.y, tol = 0.6 * Math.max(s.r, t.r);
      if (Math.hypot(vx, vy) < Math.max(s.r, t.r)) return false;
      return mine.some(function (u) {
        if (u === s || !u.card || u.last >= t.first) return false;
        return mine.some(function (w) {
          return w !== s && w !== u && w.first > u.last && top(w) === u.card
            && Math.abs(w.x - u.x - vx) < tol && Math.abs(w.y - u.y - vy) < tol;
        });
      });
    });
  };

  /* New spots in a zone that are its old spots moved as one (the practice game
     slides a box's cards up when its turn comes; a phone is bumped): the move
     most pairs agree on (old spot unread now, new spot first read now, the same
     code), if two or more do. A new spot so paired takes over its old spot's
     reads, so a card read once before and once after the move has been read
     twice. Spots already a card stay: their code is counted already. */
  Tracker.prototype.carryOver = function (zone, now) {
    var born = this.tracks.filter(function (t) { return t.zone === zone && t.first === now; });
    var gone = this.tracks.filter(function (t) { return t.zone === zone && t.last < now; });
    if (!born.length || !gone.length) return;
    var top = function (u) {
      return u.card || Object.keys(u.votes).sort(function (a, b) { return u.votes[b] - u.votes[a]; })[0];
    };
    var near = function (w, u, vx, vy) {
      var r = 0.6 * Math.max(u.r, w.r);
      return top(u) === top(w) && Math.abs(w.x - u.x - vx) < r && Math.abs(w.y - u.y - vy) < r;
    };
    var best = null, most = 1;
    born.forEach(function (w) {
      gone.forEach(function (u) {
        if (top(u) !== top(w)) return;
        var vx = w.x - u.x, vy = w.y - u.y;
        if (Math.hypot(vx, vy) < Math.max(u.r, w.r)) return;
        var n = 0;
        born.forEach(function (w2) { if (gone.some(function (u2) { return near(w2, u2, vx, vy); })) n += 1; });
        if (n > most) { most = n; best = { vx: vx, vy: vy }; }
      });
    });
    if (!best) return;
    var merged = [];
    born.forEach(function (w) {
      var u = gone.filter(function (u) { return !u.card && merged.indexOf(u) < 0 && near(w, u, best.vx, best.vy); })[0];
      if (!u) return;
      merged.push(u);
      Object.keys(u.votes).forEach(function (c) { w.votes[c] = (w.votes[c] || 0) + u.votes[c]; });
      w.seen += u.seen;
      w.recent = (u.recent || []).concat(w.recent || []).slice(-RECENT);
      Object.keys(u.codeAt || {}).forEach(function (c) { if (!(c in w.codeAt)) w.codeAt[c] = u.codeAt[c]; });
    });
    if (merged.length) this.tracks = this.tracks.filter(function (t) { return merged.indexOf(t) < 0; });
  };

  /* The zone's last read shows two or more cards counted in another zone (and
     not here), which that zone's last read no longer shows: a summary of the
     round (the practice game's results screen), not cards dealt here. One such
     card is not enough: a card lying across two zones' border is read in both. */
  Tracker.prototype.showsSummary = function (zone) {
    var self = this, h = this.history[zone] || [], last = h[h.length - 1] || {};
    var mine = this.counted[zone] || {};
    return Object.keys(last).filter(function (code) {
      if (mine[code]) return false;
      return Object.keys(self.counted).some(function (z) {
        if (z === zone || !self.counted[z][code] || !(self.onCamera[z] && self.onCamera[z][code])) return false;
        var hz = self.history[z] || [];
        return hz.length > 0 && !hz[hz.length - 1][code];
      });
    }).length >= 2;
  };

  /* A card already counted in another zone this round, read again here while
     its own zone no longer shows it: the same card drawn somewhere else, not a
     new one. The practice game's results screen lists every hand again, in
     other places (box 2's cards land in box 1's zone). A second card of the
     same code dealt to another hand counts: the first is still in view. */
  Tracker.prototype.reshown = function (zone, code) {
    var self = this;
    return Object.keys(this.counted).some(function (z) {
      if (z === zone || !self.counted[z][code] || !(self.onCamera[z] && self.onCamera[z][code])) return false;
      var h = self.history[z] || [];
      return h.length > 0 && h.every(function (read) { return !read[code]; });
    });
  };

  /* A new round over a re-dealt table: what is on view now is the new round's.
     Every settled spot starts again from its newer reads without its old code:
     a counted card's, or one refused last round (a misread corner), which
     would otherwise hold its spot against the new card dealt there. */
  Tracker.prototype.newRoundInView = function () {
    var self = this;
    this.counted = {};
    this.roundCards = 0;
    this.emptySince = null;
    this.before = null;
    this.summary = {};
    this.onCamera = {};
    Object.keys(this.history).forEach(function (zone) {
      var z = self.onCamera[zone] = {};
      self.history[zone].forEach(function (read) { Object.keys(read).forEach(function (c) { z[c] = true; }); });
    });
    this.tracks.forEach(function (t) {
      if (!t.card) return;
      var old = t.card;
      t.recent = (t.recent || []).filter(function (c) { return c !== old; });
      t.card = null; t.votes = {}; t.seen = t.recent.length;
      t.recent.forEach(function (c) { t.votes[c] = (t.votes[c] || 0) + 0.75; });
    });
  };

  /* zoneDets: {zone: [{code, conf, x, y, w, h}]} in frame pixels, for the zones
     READ this cycle; a zone left out was not looked at (its picture had not
     changed) and keeps what it had. now: ms.
     Returns events: {type:'card', zone, code, conf}, {type:'fix', zone, from,
     to} (a card counted as `from` is `to`) and {type:'roundEnd'}. */
  Tracker.prototype.update = function (zoneDets, now) {
    var self = this, events = [];

    Object.keys(zoneDets).forEach(function (zone) {
      self.zoneHas[zone] = (zoneDets[zone] || []).length > 0;
      var read = {}, seen = self.onCamera[zone] || (self.onCamera[zone] = {});
      (zoneDets[zone] || []).forEach(function (d) { read[d.code] = true; seen[d.code] = true; });
      self.history[zone] = (self.history[zone] || []).concat([read]).slice(-2);
      self.readTimes[zone] = (self.readTimes[zone] || []).concat([now]).slice(-2);
      (zoneDets[zone] || []).forEach(function (d) {
        var size = Math.max(d.w, d.h);
        var t = self.nearest(zone, d.x, d.y, size);
        if (!t) {
          t = { zone: zone, x: d.x, y: d.y, r: size, votes: {}, seen: 0, first: now, last: now, card: null };
          self.tracks.push(t);
        } else {
          t.x = 0.7 * t.x + 0.3 * d.x; t.y = 0.7 * t.y + 0.3 * d.y;
          t.r = 0.7 * t.r + 0.3 * size;
        }
        if (t.lastFrame !== now) {
          t.seen += 1; t.lastFrame = now;
          t.recent = (t.recent || []).concat(d.code).slice(-RECENT);
        }
        t.votes[d.code] = (t.votes[d.code] || 0) + d.conf;
        (t.codeAt || (t.codeAt = {}))[d.code] = now;
        t.last = now;
      });
    });

    Object.keys(zoneDets).forEach(function (zone) { self.carryOver(zone, now); });

    // The table re-dealt without ever looking empty: close the round first, so
    // the new cards are counted into a new one.
    if (this.roundCards > 0 && this.redealt()) {
      events.push({ type: 'roundEnd' });
      this.newRoundInView();
    }
    Object.keys(zoneDets).forEach(function (zone) { self.summary[zone] = self.showsSummary(zone); });

    var count = function (t, code) {
      var z = self.counted[t.zone] || (self.counted[t.zone] = {});
      if (z[code]) return;              // the other corner of a card already counted
      if (self.reshown(t.zone, code)) return;
      var twin = self.otherCorner(t);
      if (twin) {
        // One card read as two codes. The upright (top-left) corner is read
        // better than the upside-down one (a 3 taken for a 5, a 6 for an 8): if
        // the misread corner was counted first, the card is corrected.
        if (t.y > twin.y) return;              // t is the upside-down corner: the card is twin's
        if (z[twin.card]) {                     // t is upright, twin's misread was counted
          delete z[twin.card];
          z[code] = true;
          events.push({ type: 'fix', zone: t.zone, from: twin.card, to: code });
          twin.card = code;
          return;
        }
        // twin's code is not counted here (removed by hand): t is counted.
      }
      if (self.moved(t, code)) return;
      z[code] = true;
      self.roundCards += 1;
      events.push({ type: 'card', zone: t.zone, code: code, conf: (t.votes[code] || 0) / t.seen });
    };

    // Left to right: cards counted in the same look (the moment the camera
    // finds the table, mid-deal) go into the hand in the order they were dealt.
    this.tracks.slice().sort(function (a, b) { return a.x - b.x; }).forEach(function (t) {
      // A summary on view: nothing in the zone settles, and a spot read on it
      // is the summary's (forgotten once it has gone: a summary's misread is
      // not a card, and the next round's card there starts afresh).
      if (self.summary[t.zone]) { if (t.last === now) t.onSummary = true; return; }
      if (t.onSummary) return;
      // A settled spot whose reads have CHANGED: a new card was dealt on top,
      // close enough to sit on the old corner (8♦ dealt over 8♠). Only a steady
      // change counts — two-thirds of the latest reads — never a flicker.
      if (t.card) {
        var r = t.recent || [];
        if (r.length < RECENT) return;
        var tally = {};
        r.forEach(function (c) { tally[c] = (tally[c] || 0) + 1; });
        var top = Object.keys(tally).sort(function (a, b) { return tally[b] - tally[a]; })[0];
        if (top !== t.card && tally[top] >= Math.ceil(RECENT * 2 / 3)) { t.card = top; count(t, top); }
        return;
      }
      // Promote a new spot to a card once it has settled.
      if (t.seen < self.minSeen) return;
      var best = null, total = 0;
      Object.keys(t.votes).forEach(function (c) {
        total += t.votes[c];
        if (best === null || t.votes[c] > t.votes[best]) best = c;
      });
      if (!best || t.votes[best] < self.majority * total) return;
      t.card = best;
      count(t, best);
    });

    // Forget spots not seen for a while (a card picked up, a passing hand), in
    // zones that were looked at: a zone not read keeps its spots.
    this.tracks = this.tracks.filter(function (t) {
      if (t.onSummary && !self.summary[t.zone]) return false;
      return !(t.zone in zoneDets) || now - t.last < self.expireMs;
    });

    // An empty table ends the round.
    var any = Object.keys(this.zoneHas).some(function (z) { return self.zoneHas[z]; });
    if (any) this.emptySince = null;
    else if (this.emptySince === null) this.emptySince = now;
    // Empty, or a summary on view: keep this round's cards, to tell the next deal by.
    var summary = Object.keys(this.summary).some(function (z) { return self.summary[z]; });
    if ((!any || summary) && this.roundCards > 0 && !this.before) {
      var keep = this.before = {};
      Object.keys(this.counted).forEach(function (z) { keep[z] = Object.assign({}, self.counted[z]); });
    }
    if (!any && this.roundCards > 0 && now - this.emptySince >= this.clearMs) {
      events.push({ type: 'roundEnd' });
      this.reset();
    }
    return events;
  };

  Tracker.prototype.nearest = function (zone, x, y, size) {
    var best = null, bestD = Infinity;
    this.tracks.forEach(function (t) {
      if (t.zone !== zone) return;
      var d = Math.hypot(t.x - x, t.y - y);
      if (d < Math.max(10, 0.9 * Math.max(t.r, size)) && d < bestD) { best = t; bestD = d; }
    });
    return best;
  };

  /* The app removed a card by hand. The spots that produced it stay settled, so
     the same misread is not counted again; a real card of that code dealt later
     to the zone still can be. */
  Tracker.prototype.forget = function (zone, code) {
    if (this.counted[zone]) delete this.counted[zone][code];
  };

  /* The app added a card by hand (or corrected one to this code): the model
     reading the same card later must not count it a second time. */
  Tracker.prototype.claim = function (zone, code) {
    var z = this.counted[zone] || (this.counted[zone] = {});
    if (!z[code]) { z[code] = true; this.roundCards += 1; }
  };

  root.BJFTracker = Tracker;
})(typeof window !== 'undefined' ? window : globalThis);
