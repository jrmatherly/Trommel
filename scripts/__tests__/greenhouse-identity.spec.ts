import 'reflect-metadata';
import * as fs from 'fs';

import { Logger } from '@nestjs/common';

import { IdentitySnapshot, SNAPSHOT_PATH, identityOf } from '../greenhouse-identity-snapshot';

/**
 * Spec 10067 §2.2 — every Greenhouse company plugin keeps each fixture job's
 * `id`, `site` and `jobUrl`, and requests the same board URL, through the
 * rewrite to a delegating plugin.
 */
const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8')) as IdentitySnapshot;

describe('Greenhouse company plugin identities (Spec 10067)', () => {
  beforeAll(() => Logger.overrideLogger(false));
  afterAll(() => Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose']));

  it('covers the 806 plugins', () => {
    expect(Object.keys(snapshot)).toHaveLength(806);
  });

  it.each(Object.keys(snapshot))('%s keeps its board and job identities', async (key) => {
    expect(await identityOf(key)).toEqual(snapshot[key]);
  });
});
