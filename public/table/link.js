/* Ram's BJ Friend — LIVE TABLE LINK (browser side)
 *
 * Joins the phone filming the table ("camera") to the device showing the advice
 * ("screen") through the Worker's relay (/api/link/CODE, src/livelink.js).
 *
 * A card must never be lost or counted twice, so the camera's cards are sent
 * RELIABLY: each carries (src, id) — src is new on every page load, id counts up —
 * and stays in the outbox until the screen acknowledges it. They are re-sent on
 * reconnect and every couple of seconds until then. The screen applies each id
 * once and acknowledges the highest it has applied.
 */
(function (root) {
  'use strict';
  var ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I: read aloud safely

  function newCode() {
    var a = new Uint32Array(6);
    root.crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return ALPHABET[x % ALPHABET.length]; }).join('');
  }
  function validCode(c) { return /^[A-Z2-9]{6}$/.test(c || ''); }

  /* role: 'camera' | 'screen'. on: {message(m), status({open, peer})} */
  function Link(code, role, on) {
    this.code = code; this.role = role; this.on = on || {};
    this.src = newCode() + Date.now().toString(36);
    this.seq = 0; this.outbox = [];
    this.open = false; this.peer = false; this.stopped = false; this.retry = 0;
    var self = this;
    this.resendTimer = setInterval(function () { self.flush(); }, 2000);
    this.connect();
  }

  Link.prototype.url = function () {
    return (root.location.protocol === 'https:' ? 'wss://' : 'ws://') + root.location.host
      + '/api/link/' + this.code + '?role=' + this.role;
  };

  Link.prototype.connect = function () {
    var self = this, ws;
    try { ws = new WebSocket(this.url()); } catch (e) { this.later(); return; }
    this.ws = ws;
    ws.onopen = function () {
      self.open = true; self.retry = 0; self.report();
      self.ping = setInterval(function () { try { ws.send('ping'); } catch (e) { /* closing */ } }, 20000);
      self.flush();
    };
    ws.onmessage = function (ev) {
      if (ev.data === 'pong') return;
      var m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'peers') {
        self.peer = self.role === 'camera' ? m.screen > 0 : m.camera > 0;
        self.report();
        if (self.peer) self.flush();
        return;
      }
      if (m.type === 'ack' && m.src === self.src) {
        self.outbox = self.outbox.filter(function (x) { return x.id > m.id; });
        return;
      }
      if (self.on.message) self.on.message(m);
    };
    ws.onclose = function () {
      clearInterval(self.ping);
      self.open = false; self.peer = false; self.report();
      self.later();
    };
    ws.onerror = function () { /* onclose follows */ };
  };

  Link.prototype.later = function () {
    if (this.stopped) return;
    var self = this, wait = Math.min(8000, 400 * Math.pow(2, this.retry++));
    setTimeout(function () { if (!self.stopped) self.connect(); }, wait);
  };

  Link.prototype.report = function () {
    if (this.on.status) this.on.status({ open: this.open, peer: this.peer, pending: this.outbox.length });
  };

  Link.prototype.send = function (m) {           // best effort
    if (!this.open) return false;
    try { this.ws.send(JSON.stringify(m)); return true; } catch (e) { return false; }
  };

  Link.prototype.sendReliable = function (m) {   // until acknowledged
    m.src = this.src; m.id = ++this.seq;
    this.outbox.push(m);
    this.flush();
    this.report();
  };

  Link.prototype.flush = function () {
    if (!this.open || !this.peer) return;
    for (var i = 0; i < this.outbox.length; i++) if (!this.send(this.outbox[i])) break;
  };

  Link.prototype.stop = function () {
    this.stopped = true;
    clearInterval(this.resendTimer); clearInterval(this.ping);
    try { this.ws.close(); } catch (e) { /* gone */ }
  };

  root.BJFLink = { Link: Link, newCode: newCode, validCode: validCode };
})(window);
