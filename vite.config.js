import { defineConfig } from 'vite';

// Mount the /api/*.js handlers (the same files Vercel deploys as functions)
// on the Vite dev server, so `npm run dev` works without the Vercel CLI.
function localApi() {
  return {
    name: 'local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/')) return next();
        const name = req.url.slice(5).split('?')[0];
        if (!/^[a-z][a-z-]*$/.test(name)) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${name}.js`);
          await mod.default(req, res);
        } catch (err) {
          server.config.logger.error(String(err && err.stack ? err.stack : err));
          if (!res.headersSent) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: 'Local API error' }));
          }
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [localApi()],
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // three.js changes rarely: its own long-cacheable chunk
        manualChunks: (id) => (id.includes('node_modules/three/') ? 'three' : undefined),
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.js', 'tests/**/*.test.js'] },
});
