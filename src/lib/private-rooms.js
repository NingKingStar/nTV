'use strict';
// Loaded directly by the CommonJS custom server.
/* eslint-disable @typescript-eslint/no-var-requires */
const {
  createHmac,
  randomBytes,
  timingSafeEqual,
  randomUUID,
} = require('node:crypto');

const id = () => randomBytes(12).toString('hex');
const validId = (v) => typeof v === 'string' && /^[\w-]{1,96}$/.test(v);
const validSource = (v) =>
  typeof v === 'string' && v.length <= 96 && /^[\w-]+(?:\.[\w-]+)*$/.test(v);

// Next bundles route handlers separately from the custom Socket.IO server.
// Keep source grants in this process, never in a client-supplied source list.
const grantKey = Symbol.for('ntv.private-room.grants');
const grants = (process[grantKey] ??= new Map());

function playback(v) {
  if (
    !v ||
    v.type !== 'play' ||
    !validSource(v.source) ||
    !validId(v.videoId) ||
    !Number.isSafeInteger(v.episode) ||
    v.episode < 1 ||
    v.episode > 100000 ||
    typeof v.isPlaying !== 'boolean' ||
    !Number.isFinite(v.currentTime) ||
    v.currentTime < 0 ||
    v.currentTime > 604800 ||
    !Number.isFinite(v.playbackRate) ||
    v.playbackRate < 0.25 ||
    v.playbackRate > 4
  )
    return;
  return {
    type: 'play',
    source: v.source,
    videoId: v.videoId,
    episode: v.episode,
    currentTime: v.currentTime,
    isPlaying: v.isPlaying,
    playbackRate: v.playbackRate,
  };
}

module.exports = function attach(io, secret) {
  const ns = io.of('/ntv');
  const rooms = new Map();
  ns.use((socket, next) => {
    try {
      const ticket = socket.handshake.auth.ticket;
      if (
        typeof ticket !== 'string' ||
        ticket.length > 2048 ||
        !/^[\w-]+\.[\w-]+$/.test(ticket)
      )
        throw Error();
      const [body, mac] = ticket.split('.');
      const expected = createHmac('sha256', secret).update(body).digest();
      if (!timingSafeEqual(expected, Buffer.from(mac, 'base64url')))
        throw Error();
      const { user, nonce, expires, until } = JSON.parse(
        Buffer.from(body, 'base64url')
      );
      if (
        !user ||
        !grants.has(nonce) ||
        expires <= Date.now() ||
        until <= Date.now()
      )
        throw Error();
      const { sources, timer } = grants.get(nonce);
      grants.delete(nonce);
      clearTimeout(timer);
      socket.data = { user, until, sources };
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });
  ns.on('connection', (socket) => {
    const { user, until } = socket.data;
    const expiry = setTimeout(
      () => socket.disconnect(true),
      until - Date.now()
    );
    let room;
    let budget = 40;
    const refill = setInterval(() => {
      budget = 40;
    }, 5000);
    const member = { id: socket.id, name: user };
    const deny = { success: false, error: '房号或口令无效，或房间暂不可用' };
    const owner = () => room && room.ownerId === socket.id;
    function broadcast(r, event) {
      for (const peerId of r.members.keys()) {
        if (peerId === socket.id) continue;
        const peer = ns.sockets.get(peerId);
        if (peer?.data.sources.has(r.state.source)) peer.emit(event, r.state);
      }
    }
    function leave(explicit) {
      if (!room) return;
      const r = room;
      room = undefined;
      socket.leave(r.id);
      r.members.delete(socket.id);
      ns.to(r.id).emit('room:member-left', socket.id);
      if (r.ownerId !== socket.id) return;
      r.ownerId = null;
      if (r.state && !explicit) {
        r.state.isPlaying = false;
        broadcast(r, 'play:update');
      }
      const close = () => {
        rooms.delete(r.id);
        ns.to(r.id).emit('room:deleted');
        for (const peer of r.members.keys()) ns.sockets.get(peer)?.data.leave();
      };
      if (explicit) close();
      else r.timeout = setTimeout(close, 120000);
    }
    function enter(data, ack, create) {
      if (typeof ack !== 'function') return;
      if (
        --budget < 0 ||
        room ||
        typeof data?.password !== 'string' ||
        data.password.length > 128 ||
        Array.from(data.password.trim()).length < 8
      )
        return ack(deny);
      if (
        create &&
        (rooms.size >= 128 ||
          typeof data.name !== 'string' ||
          !data.name.trim() ||
          data.name.length > 48 ||
          data.isPublic)
      )
        return ack(deny);
      const r = create
        ? {
            id: id(),
            name: data.name.trim(),
            owner: user,
            ownerToken: id(),
            password: data.password,
            members: new Map(),
            state: null,
          }
        : rooms.get(data.roomId);
      if (!r || r.password !== data.password || r.members.size >= 12)
        return ack(deny);
      if (user === r.owner) {
        if (!create && (r.ownerId || data.ownerToken !== r.ownerToken))
          return ack(deny);
        clearTimeout(r.timeout);
        r.ownerId = socket.id;
      }
      room = r;
      rooms.set(r.id, r);
      r.members.set(socket.id, member);
      socket.join(r.id);
      socket.to(r.id).emit('room:member-joined', member);
      ack({
        success: true,
        members: [...r.members.values()],
        room: {
          id: r.id,
          name: r.name,
          ownerId: r.ownerId,
          roomType: 'sync',
          currentState:
            r.state && socket.data.sources.has(r.state.source) ? r.state : null,
          ...(owner() ? { ownerToken: r.ownerToken } : {}),
        },
      });
    }
    socket.data.leave = () => leave(false);
    socket.on('room:create', (data, ack) => enter(data, ack, true));
    socket.on('room:join', (data, ack) => enter(data, ack, false));
    socket.on('room:leave', () => leave(true));
    socket.on('disconnect', () => {
      clearInterval(refill);
      clearTimeout(expiry);
      leave(false);
    });
    socket.on('chat:message', (data) => {
      const content = data?.content;
      if (
        --budget < 0 ||
        !room ||
        typeof content !== 'string' ||
        !content.trim() ||
        content.length > 1000 ||
        Array.from(content).length > 500 ||
        Array.from(content).some((c) => c.charCodeAt(0) < 32) ||
        /:\/\/|m3u8/i.test(content)
      )
        return;
      ns.to(room.id).emit('chat:message', {
        id: randomUUID(),
        userName: user,
        content,
      });
    });
    for (const event of ['play:update', 'play:change'])
      socket.on(event, (data) => {
        const state = playback(data);
        if (
          --budget < 0 ||
          !owner() ||
          !state ||
          !socket.data.sources.has(state.source)
        )
          return;
        room.state = state;
        broadcast(room, event);
      });
    socket.on('play:owner-leave', () => {
      if (!owner() || !room.state) return;
      room.state.isPlaying = false;
      broadcast(room, 'play:update');
    });
  });
};

module.exports.stageSources = function stageSources(nonce, keys) {
  if (grants.size >= 2048) return false;
  const timer = setTimeout(() => grants.delete(nonce), 31000);
  timer.unref();
  grants.set(nonce, { sources: new Set(keys.filter(validSource)), timer });
  return true;
};
