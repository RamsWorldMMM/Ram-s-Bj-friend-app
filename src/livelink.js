// Live table link: the phone that films the table and the screen that shows the
// advice, joined by a pairing code. One Durable Object per code; it only relays.
//
// The camera sends each card the moment it is counted; the screen sends back
// "forget/claim" when a card is fixed by hand and "reset" on Next round, so the
// camera's tracker stays in step. Nothing is stored: if the object is evicted the
// sockets stay open (hibernation), and the camera re-sends anything the screen
// has not acknowledged.
//
// Free-plan friendly: one request per connection, messages billed 20:1, and a
// "ping" keep-alive answered without waking the object.
import { DurableObject } from 'cloudflare:workers';

const MAX_MESSAGE = 8192;

export class LiveLink extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected a WebSocket', { status: 426 });
    }
    const role = new URL(request.url).searchParams.get('role') === 'camera' ? 'camera' : 'screen';
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [role]);
    this.peers();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE) return;
    for (const other of this.ctx.getWebSockets()) {
      if (other === ws) continue;
      try { other.send(message); } catch { /* it is going; peers() will say so */ }
    }
  }

  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* already closed */ }
    this.peers(ws);
  }

  async webSocketError(ws) { this.peers(ws); }

  /* Tells everyone who is connected, so each side can show "phone connected". */
  peers(leaving) {
    const all = this.ctx.getWebSockets().filter((w) => w !== leaving);
    const roles = all.map((w) => this.ctx.getTags(w)[0]);
    const msg = JSON.stringify({ type: 'peers',
      camera: roles.filter((r) => r === 'camera').length,
      screen: roles.filter((r) => r === 'screen').length });
    for (const w of all) { try { w.send(msg); } catch { /* going */ } }
  }
}
