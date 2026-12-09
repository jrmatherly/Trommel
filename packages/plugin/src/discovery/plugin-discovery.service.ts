import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DiscoveryService, Reflector } from '@nestjs/core';
import { IScraper, Site } from '@ever-jobs/models';
import { SOURCE_PLUGIN_METADATA } from '../decorators/source-plugin.decorator';
import { IPluginMetadata } from '../interfaces/plugin-metadata.interface';
import { PluginRegistry } from '../registry/plugin-registry.service';
import { readDisabledSources } from '../config/disabled-sources';
import { isRetiredSource, retiredDetail, retirementOf } from '../config/retired-sources';
import { hasAnyCredential } from '../config/credentials';
import { isOutsideMarkets, MARKETS_ENV_VAR, readMarkets, sourceMarket } from '../config/source-markets';

/**
 * Automatically discovers all NestJS providers decorated with @SourcePlugin()
 * and registers them into the PluginRegistry.
 *
 * Sites listed in EVER_JOBS_DISABLED_SOURCES are skipped at registration time
 * (see Spec 001 §FR-6), and so is every retired source, whatever the
 * environment says (Spec 10022, `RETIRED_SOURCES`).
 *
 * Runs at bootstrap (OnModuleInit) after all modules are loaded, ensuring every
 * source plugin is available before the first request.
 */
@Injectable()
export class PluginDiscoveryService implements OnModuleInit {
  private readonly logger = new Logger(PluginDiscoveryService.name);

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly reflector: Reflector,
    private readonly registry: PluginRegistry,
  ) {}

  onModuleInit() {
    this.discoverPlugins();
  }

  private discoverPlugins(): void {
    const providers = this.discovery.getProviders();
    const disabled = readDisabledSources();
    const markets = readMarkets();
    let outsideMarkets = 0;
    let perRequest = 0;
    const withoutCredentials: string[] = [];
    const seenDisabledHits = new Set<Site>();

    let discovered = 0;
    let skipped = 0;
    let retired = 0;

    for (const wrapper of providers) {
      const { instance } = wrapper;
      if (!instance || !wrapper.metatype) continue;

      const metadata = this.reflector.get<IPluginMetadata>(
        SOURCE_PLUGIN_METADATA,
        wrapper.metatype,
      );

      if (!metadata) continue;

      // Validate that the instance implements IScraper
      const scraper = instance as IScraper;
      if (typeof scraper.scrape !== 'function') {
        this.logger.warn(
          `Plugin ${metadata.name} (${metadata.site}) is decorated with @SourcePlugin() but does not implement IScraper.scrape()`,
        );
        continue;
      }

      if (isRetiredSource(metadata.site)) {
        retired++;
        this.logger.log(
          `Skipping retired plugin: ${metadata.name} (${metadata.site}) — ${retiredDetail(metadata.site)}, removal target ${retirementOf(metadata.site)?.removeIn}`,
        );
        continue;
      }

      if (disabled.has(metadata.site)) {
        seenDisabledHits.add(metadata.site);
        skipped++;
        this.logger.log(
          `Skipping disabled plugin: ${metadata.name} (${metadata.site}) — listed in EVER_JOBS_DISABLED_SOURCES`,
        );
        continue;
      }

      // Spec 10032 — a board whose countries are all outside the deployment's markets.
      if (isOutsideMarkets(metadata.site, markets)) {
        outsideMarkets++;
        this.logger.log(
          `Skipping out-of-market plugin: ${metadata.name} (${metadata.site}) — outside ${MARKETS_ENV_VAR}`,
        );
        continue;
      }

      this.registry.register(metadata, scraper);
      discovered++;
      if (markets && sourceMarket(metadata.site).kind === 'request-country') perRequest++;
      if (!hasAnyCredential(metadata, undefined)) withoutCredentials.push(metadata.site);
    }

    // Warn about typo'd ids — entries in the env var that didn't match any plugin.
    // A retired id is no typo: it is skipped before the env var is read.
    for (const id of disabled) {
      if (!seenDisabledHits.has(id) && !isRetiredSource(id)) {
        this.logger.warn(
          `EVER_JOBS_DISABLED_SOURCES references unknown site '${id}' — typo? (no plugin matched)`,
        );
      }
    }

    // Spec 10040 — searches skip these unless a request brings its own credentials.
    if (withoutCredentials.length > 0) {
      this.logger.log(`Sources without credentials: ${withoutCredentials.sort().join(', ')}`);
    }

    if (markets) {
      this.logger.log(`Markets: ${[...markets].join(', ')} (${outsideMarkets} boards not registered, ${perRequest} checked per request)`);
    }

    if (skipped > 0 || retired > 0) {
      this.logger.log(
        `Discovered and registered ${discovered} source plugins (${skipped} disabled via env, ${retired} retired)`,
      );
    } else {
      this.logger.log(`Discovered and registered ${discovered} source plugins`);
    }
  }
}
