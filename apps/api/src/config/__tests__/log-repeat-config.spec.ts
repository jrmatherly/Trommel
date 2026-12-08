import { assertEnv } from '../env-check';
import configuration from '../configuration';

/** Spec 10044 §3.3 — `EVER_JOBS_LOG_REPEAT_MINUTES` at boot and in the config. */
describe('EVER_JOBS_LOG_REPEAT_MINUTES (Spec 10044)', () => {
  const saved = process.env.EVER_JOBS_LOG_REPEAT_MINUTES;
  afterEach(() => {
    if (saved === undefined) delete process.env.EVER_JOBS_LOG_REPEAT_MINUTES;
    else process.env.EVER_JOBS_LOG_REPEAT_MINUTES = saved;
  });

  it.each(['0', '60', '10080', ''])('boots with %j', (value) => {
    expect(() => assertEnv({ EVER_JOBS_LOG_REPEAT_MINUTES: value })).not.toThrow();
  });

  it.each(['-1', '1.5', 'abc', '10081'])('stops the boot on %j', (value) => {
    expect(() => assertEnv({ EVER_JOBS_LOG_REPEAT_MINUTES: value })).toThrow('EVER_JOBS_LOG_REPEAT_MINUTES');
  });

  it('reads logRepeatMinutes, 60 when unset', () => {
    delete process.env.EVER_JOBS_LOG_REPEAT_MINUTES;
    expect(configuration().logRepeatMinutes).toBe(60);
    process.env.EVER_JOBS_LOG_REPEAT_MINUTES = '0';
    expect(configuration().logRepeatMinutes).toBe(0);
  });
});
