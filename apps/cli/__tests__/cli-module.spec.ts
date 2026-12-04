import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { CliModule } from '../src/cli.module';

/**
 * `npm run cli` exited at boot with `UnknownDependenciesException` because
 * `CliModule` provided `JobsService` without importing the modules that export
 * its dependencies. Compiling the module resolves every provider without
 * running a command, so no request leaves the process.
 */
describe('CliModule', () => {
  it('resolves every provider it declares', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [CliModule] }).compile();
    await moduleRef.close();
  }, 60_000);
});
