/* eslint-disable @typescript-eslint/no-var-requires, no-console */
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');

module.exports = async function checkRooms(
  base,
  req,
  owner,
  viewer,
  dotted,
  restricted = false
) {
  const clients = [];
  const connect = async (ticket, accepted = true) => {
    const s = io(base + '/ntv', {
      auth: { ticket },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      autoConnect: false,
      timeout: 4000,
    });
    clients.push(s);
    const result = Promise.race(
      ['connect', 'connect_error'].map((e) => once(s, e).then(() => e))
    );
    s.connect();
    assert.equal(await result, accepted ? 'connect' : 'connect_error');
    return s;
  };
  const issue = async (headers) => {
    const response = await req('/api/private-room', { headers });
    assert.match(response.headers.get('cache-control'), /no-store/);
    const { ticket, protocol } = await response.json();
    assert.equal(protocol, 1);
    return ticket;
  };
  const ask = (s, name, data) => s.timeout(3000).emitWithAck(name, data);
  const password = randomBytes(12).toString('hex');
  const state = {
    type: 'play',
    source: dotted[0],
    videoId: '1',
    episode: 1,
    currentTime: 12,
    isPlaying: true,
    playbackRate: 1,
  };
  const checkRestricted = async (hostAuth, peerAuth) => {
    const host = await connect(await issue(hostAuth));
    const peer = await connect(await issue(peerAuth));
    const { room } = await ask(host, 'room:create', {
      name: 'restricted',
      password,
    });
    host.emit('play:change', state);
    // Ack on the same socket is an ordering barrier for the initial state.
    await ask(host, 'room:create', { name: 'duplicate', password });
    const reply = await ask(peer, 'room:join', { roomId: room.id, password });
    assert.ok(reply.success);
    assert.equal(reply.room.currentState, null);
    const received = [];
    peer.onAny((event, data) => {
      if (event.startsWith('play:')) received.push(data.source);
    });
    const done = once(peer, 'play:update', {
      signal: AbortSignal.timeout(4000),
    });
    host.emit('play:change', state);
    host.emit('play:update', { ...state, source: 'wrong' });
    await done;
    assert.deepEqual(received, ['wrong']);
  };
  try {
    if (restricted) {
      await checkRestricted(owner, viewer);
      await checkRestricted(viewer, owner);
      console.log(
        'Reduced grants prevented initial replay, receipt and host broadcasts of revoked sources. Allowed controls still passed.'
      );
      return;
    }
    await connect('invalid', false);
    const ticket = await issue(owner);
    const host = await connect(ticket);
    await connect(ticket, false);
    const peer = await connect(await issue(viewer));
    const outsider = await connect(await issue(viewer));
    const create = { name: '电影夜', password };
    assert.equal(
      (await ask(host, 'room:create', { ...create, isPublic: true })).success,
      false
    );
    const { room } = await ask(host, 'room:create', create);
    const second = await ask(outsider, 'room:create', create);
    assert.notEqual(second.room.id, room.id);
    const join = {
      roomId: room.id,
      password,
      userName: 'fixture_owner',
      ownerToken: 'spoof',
    };
    assert.equal(
      (await ask(peer, 'room:join', { ...join, password: 'not-correct' }))
        .success,
      false
    );
    const reply = await ask(peer, 'room:join', join);
    assert.equal(reply.room.ownerId, host.id);
    assert.equal(reply.members[1].name, 'fixture_viewer');
    assert.ok(!reply.room.ownerToken && !reply.room.password);
    const leaked = [];
    outsider.onAny((event) => leaked.push(event));
    host.onAny((event) => leaked.push(event));
    const received = [];
    peer.onAny((name, value) => {
      if (name.startsWith('play:')) received.push(value.source);
    });
    peer.emit('play:update', state);
    for (const source of [
      '.leading',
      'trailing.',
      'bad..id',
      'bad/id',
      'https://x.invalid',
      'x'.repeat(97),
      'unlisted.vod',
    ])
      host.emit('play:change', { ...state, source });
    host.emit('play:change', { ...state, videoId: '1.2' });
    host.emit('play:change', {
      ...state,
      videoId: 'https://invalid.invalid/private',
    });
    const changed = once(peer, 'play:change', {
      signal: AbortSignal.timeout(4000),
    });
    host.emit('play:change', {
      ...state,
      url: 'https://invalid.invalid/private',
      token: 'sensitive',
      roomId: second.room.id,
    });
    assert.deepEqual((await changed)[0], state);
    for (const source of dotted) {
      const next = once(peer, 'play:update', {
        signal: AbortSignal.timeout(4000),
      });
      host.emit('play:update', { ...state, source });
      assert.deepEqual((await next)[0], { ...state, source });
    }
    assert.deepEqual(received, [state.source, ...dotted]);
    console.log(
      '25 authorized dotted source IDs passed. Malformed or unlisted IDs, URLs and dotted video IDs denied.'
    );
    const got = once(peer, 'chat:message', {
      signal: AbortSignal.timeout(4000),
    });
    peer.emit('chat:message', {
      content: '晚安',
      userName: 'spoof',
      roomId: second.room.id,
    });
    const [chat] = await got;
    assert.equal(chat.userName, 'fixture_viewer');
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.deepEqual(
      leaked.filter((e) => e !== 'room:member-joined'),
      ['chat:message']
    );
    console.log(
      'Socket.IO passed authentication, replay denial, room isolation, host authority and media filtering.'
    );
  } finally {
    for (const socket of clients) socket.close();
  }
};
