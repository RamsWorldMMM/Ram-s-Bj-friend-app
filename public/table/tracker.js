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
  };

  /* Every card of this round that the camera has seen is gone from its zone's
     last two reads, and some zone has read the same new code twice running.
     (A card entered by hand and never seen by the camera does not count.) */
  Tracker.prototype.redealt = function () {
    var self = this, old = 0;
    var zones = Object.keys(this.counted);
    for (var i = 0; i < zones.length; i++) {
      var zone = zones[i], h = this.history[zone] || [], codes = Object.keys(this.counted[zone]);
      for (var j = 0; j < codes.length; j++) {
        if (!(this.onCamera[zone] && this.onCamera[zone][codes[j]])) continue;
        old += 1;
        if (h.length < 2 || h[0][codes[j]] || h[1][codes[j]]) return false;
      }
    }
    if (!old) return false;
    return Object.keys(this.history).some(function (zone) {
      var h = self.history[zone];
      return h.length === 2 && Object.keys(h[1]).some(function (c) { return h[0][c]; });
    });
  };

  /* A new round over a re-dealt table: what is on view now is the new round's.
     Spots still holding an old card's code start again from their newer reads. */
  Tracker.prototype.newRoundInView = function () {
    var self = this, gone = {};
    Object.keys(this.counted).forEach(function (zone) {
      gone[zone] = self.counted[zone];
    });
    this.counted = {};
    this.roundCards = 0;
    this.emptySince = null;
    this.onCamera = {};
    Object.keys(this.history).forEach(function (zone) {
      var z = self.onCamera[zone] = {};
      self.history[zone].forEach(function (read) { Object.keys(read).forEach(function (c) { z[c] = true; }); });
    });
    this.tracks.forEach(function (t) {
      if (!t.card || !(gone[t.zone] && gone[t.zone][t.card])) return;
      var old = t.card;
      t.recent = (t.recent || []).filter(function (c) { return c !== old; });
      t.card = null; t.votes = {}; t.seen = t.recent.length;
      t.recent.forEach(function (c) { t.votes[c] = (t.votes[c] || 0) + 0.75; });
    });
  };

  /* zoneDets: {zone: [{code, conf, x, y, w, h}]} in frame pixels, for the zones
     READ this cycle; a zone left out was not looked at (its picture had not
     changed) and keeps what it had. now: ms.
     Returns events: {type:'card', zone, code, conf} and {type:'roundEnd'}. */
  Tracker.prototype.update = function (zoneDets, now) {
    var self = this, events = [];

    Object.keys(zoneDets).forEach(function (zone) {
      self.zoneHas[zone] = (zoneDets[zone] || []).length > 0;
      var read = {}, seen = self.onCamera[zone] || (self.onCamera[zone] = {});
      (zoneDets[zone] || []).forEach(function (d) { read[d.code] = true; seen[d.code] = true; });
      self.history[zone] = (self.history[zone] || []).concat([read]).slice(-2);
      (zoneDets[zone] || []).forEach(function (d) {
        var size = Math.max(d.w, d.h);
        var t = self.nearest(zone, d.x, d.y, size);
        if (!t) {
          t = { zone: zone, x: d.x, y: d.y, r: size, votes: {}, seen: 0, last: now, card: null };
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
        t.last = now;
      });
    });

    // The table re-dealt without ever looking empty: close the round first, so
    // the new cards are counted into a new one.
    if (this.roundCards > 0 && this.redealt()) {
      events.push({ type: 'roundEnd' });
      this.newRoundInView();
    }

    var count = function (t, code) {
      var z = self.counted[t.zone] || (self.counted[t.zone] = {});
      if (z[code]) return;              // the other corner of a card already counted
      z[code] = true;
      self.roundCards += 1;
      events.push({ type: 'card', zone: t.zone, code: code, conf: (t.votes[code] || 0) / t.seen });
    };

    this.tracks.forEach(function (t) {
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
      return !(t.zone in zoneDets) || now - t.last < self.expireMs;
    });

    // An empty table ends the round.
    var any = Object.keys(this.zoneHas).some(function (z) { return self.zoneHas[z]; });
    if (any) this.emptySince = null;
    else if (this.emptySince === null) this.emptySince = now;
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
