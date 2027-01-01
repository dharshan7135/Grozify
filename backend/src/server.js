const env = require('./config/env');

function attachGracefulShutdown(server, cleanup) {
  // Prevent 502 Bad Gateway race behind reverse proxies (Render / Nginx / Cloudflare)
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  const shutdown = async (signal) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      if (cleanup) {
        try {
          await cleanup();
        } catch (err) {
          console.error('Cleanup error during shutdown:', err);
        }
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason);
});

async function start() {
  try {
    if (env.supabaseUrl && env.supabaseSecretKey) {
      const supabaseApp = require('./supabase/supabaseApi');
      const server = supabaseApp.listen(env.port, '0.0.0.0', () => {
        console.log(`SmartMart API server (Supabase-only) listening on http://0.0.0.0:${env.port}`);
      });
      attachGracefulShutdown(server);
      return;
    }

    const app = require('./app');
    const prisma = require('./config/db');
    await prisma.$connect();
    const server = app.listen(env.port, '0.0.0.0', () => {
      console.log(`SmartMart API server (Prisma) listening on http://0.0.0.0:${env.port}`);
    });
    attachGracefulShutdown(server, () => prisma.$disconnect());
  } catch (err) {
    console.error('Failed to connect to database:', err);
    process.exit(1);
  }
}

start();
