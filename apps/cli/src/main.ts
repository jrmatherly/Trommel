import { CommandFactory } from 'nest-commander';
import { CliModule } from './cli.module';

async function bootstrap() {
  process.env.EVER_JOBS_CRAWL_CALLER_OVERRIDES ??= 'any';
  await CommandFactory.run(CliModule, {
    logger: ['error', 'warn'],
    errorHandler: (err) => {
      // commander reports --help and --version through this handler with exitCode 0
      if ((err as { exitCode?: number }).exitCode === 0) process.exit(0);
      console.error('Error:', err.message);
      process.exit(1);
    },
  });
}

bootstrap();
