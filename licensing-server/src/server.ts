import { app } from './app';
import { env } from './config/environment';
import { connectDatabase, disconnectDatabase } from './config/database';
import { seedDefaultPlans } from './services/plan.service';
import { logger } from './utils/logger';

async function bootstrap() {
  try {
    await connectDatabase();
    const seeded = await seedDefaultPlans();
    if (seeded > 0) {
      logger.info({ seeded }, 'Seeded default licensing plans');
    }

    const server = app.listen(env.PORT, () => {
      logger.info(
        { port: env.PORT, env: env.NODE_ENV },
        'BizInvoice Licensing Server is listening'
      );
    });

    const shutdown = (signal: string) => {
      logger.info({ signal }, 'Shutdown signal received');
      server.close(async () => {
        await disconnectDatabase();
        logger.info('Licensing server stopped cleanly');
        process.exit(0);
      });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    logger.error({ err }, 'Failed to start licensing server');
    process.exit(1);
  }
}

bootstrap();

