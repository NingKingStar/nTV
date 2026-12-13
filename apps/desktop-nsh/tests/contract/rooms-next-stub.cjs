// Isolate server.js's actual Socket.IO handlers from Next and persistent stores.
// The HTTP page handler is incidental to this test and always responds 404.
const next = require.resolve('next');
require.cache[next] = {
  id: next, filename: next, loaded: true, exports: () => ({
    prepare: () => Promise.resolve(),
    getRequestHandler: () => (_req, res) => { res.writeHead(404); res.end(); },
  }),
};
