const env = require('./config/env');

async function start() {
  try {
    if (env.supabaseUrl && env.supabaseSecretKey) {
      const supabaseApp = require('./supabase/supabaseApi');
      supabaseApp.listen(env.port, () => {
        console.log(`SmartMart API server (Supabase-only) listening on http://localhost:${env.port}`);
      });
      return;
    }

    const app = require('./app');
    const prisma = require('./config/db');
    await prisma.$connect();
    app.listen(env.port, () => {
      console.log(`SmartMart API server (Prisma) listening on http://localhost:${env.port}`);
    });
  } catch (err) {
    console.error('Failed to connect to database:', err);
    process.exit(1);
  }
}

start();
