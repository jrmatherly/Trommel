import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ScraperInputDto } from '../src';
import { SearchJobsInput } from '../../../apps/api/src/jobs/gql-types';
import { createGlobalValidationPipe } from '../../../apps/api/src/pipes/global-validation.pipe';

/** SEC-6: a negative or fractional `offset` and a negative `resultsWanted` never reach a plugin. */
async function errorsFor(body: Record<string, unknown>): Promise<string[]> {
  const errors = await validate(plainToInstance(ScraperInputDto, body), { whitelist: true });
  return errors.map((e) => e.property);
}

/** The production pipe, as `POST /api/jobs/search` runs it on a parsed body. */
async function throughPipe(body: unknown): Promise<ScraperInputDto> {
  return createGlobalValidationPipe().transform(body, { type: 'body', metatype: ScraperInputDto });
}

describe('ScraperInputDto offset and resultsWanted bounds', () => {
  it.each([
    ['offset', -100],
    ['offset', 1.5],
    ['resultsWanted', -5],
    ['resultsWanted', 2.5],
  ])('%s %p is invalid', async (field, value) => {
    expect(await errorsFor({ [field]: value })).toEqual([field]);
  });

  it.each([
    ['offset', 0],
    ['offset', 200],
    ['resultsWanted', 0],
    ['resultsWanted', 15],
    ['resultsWanted', 1000],
  ])('%s %p is valid', async (field, value) => {
    expect(await errorsFor({ [field]: value })).toEqual([]);
  });

  it('a body with neither field is valid', async () => {
    expect(await errorsFor({ siteType: ['linkedin'] })).toEqual([]);
  });

  it('retries 1000000, a 5000-entry siteType and retryBackoff "banana" are still valid', async () => {
    const body = {
      retries: 1_000_000,
      siteType: Array.from({ length: 5000 }, () => 'linkedin'),
      retryBackoff: 'banana',
    };
    expect(await errorsFor(body)).toEqual([]);
  });

  it('the GraphQL input class refuses resultsWanted -5 and accepts 0', async () => {
    const gqlErrors = async (resultsWanted: number) =>
      (await validate(plainToInstance(SearchJobsInput, { resultsWanted }), { whitelist: true })).map((e) => e.property);
    expect(await gqlErrors(-5)).toEqual(['resultsWanted']);
    expect(await gqlErrors(0)).toEqual([]);
  });
});

describe('the global ValidationPipe (transform on, implicit conversion off)', () => {
  // Every body the ever-hust sync builds (packages/triggers/src/ingest/config.ts): no offset (the DTO
  // constructor defaults it to 0), and an integer resultsWanted from 1 to 1000.
  it.each([1, 15, 80, 100, 1000])('passes the ever-hust sync body with resultsWanted %p', async (resultsWanted) => {
    const body = {
      descriptionFormat: 'markdown', distance: 50, country: 'USA',
      searchTerm: 'engineer', siteCategories: ['job-board'], resultsWanted,
    };
    const out = await throughPipe(JSON.parse(JSON.stringify(body)));
    expect(out.resultsWanted).toBe(resultsWanted);
    expect(out.offset).toBe(0);
  });

  it('passes the MCP and CLI shapes: resultsWanted 20 and offset 0', async () => {
    const out = await throughPipe({ searchTerm: 'x', location: '', resultsWanted: 20, offset: 0 });
    expect([out.resultsWanted, out.offset]).toEqual([20, 0]);
  });

  it.each([
    ['10.0', 10],
    ['1e2', 100],
    ['-0', -0],
    ['9007199254740991', 9007199254740991],
  ])('accepts the JSON number %s', async (raw, expected) => {
    const out = await throughPipe(JSON.parse(`{"offset":${raw},"resultsWanted":${raw}}`));
    expect(out.offset).toBe(expected);
    expect(out.resultsWanted).toBe(expected);
  });

  it.each([
    ['the string "10"', '"10"'],
    ['1e400 (Infinity)', '1e400'],
    ['-1', '-1'],
    ['0.5', '0.5'],
  ])('rejects %s with a 400', async (_label, raw) => {
    await expect(throughPipe(JSON.parse(`{"offset":${raw}}`))).rejects.toBeInstanceOf(BadRequestException);
    await expect(throughPipe(JSON.parse(`{"resultsWanted":${raw}}`))).rejects.toBeInstanceOf(BadRequestException);
  });

  // `@IsOptional()` treats null as absent, as it did before SEC-6.
  it('passes null for either field unchanged', async () => {
    const out = await throughPipe({ offset: null, resultsWanted: null });
    expect([out.offset, out.resultsWanted]).toEqual([null, null]);
  });
});
