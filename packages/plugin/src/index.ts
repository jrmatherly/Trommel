// Core module
export { PluginModule } from './plugin.module';

// Decorator
export { SourcePlugin, SOURCE_PLUGIN_METADATA } from './decorators/source-plugin.decorator';

// Registry
export { PluginRegistry } from './registry/plugin-registry.service';

// Discovery
export { PluginDiscoveryService } from './discovery/plugin-discovery.service';

// Interfaces
export { IPluginMetadata, PluginCategory, PluginCredential, PluginRequiredInput } from './interfaces/plugin-metadata.interface';

// Spec 10040 — keyed sources without credentials
export { hasAnyCredential, MISSING_CREDENTIALS_DETAIL } from './config/credentials';

// Spec 10050 — sources that need a company input
export {
  CALLER_INPUT_DETAILS,
  hasRequiredInput,
  isCallerInputRow,
  missingInputDetail,
} from './config/required-input';

// Configuration
export {
  DISABLED_SOURCES_ENV_VAR,
  parseDisabledSources,
  readDisabledSources,
} from './config/disabled-sources';
export {
  RETIREMENTS,
  type Retirement,
  type Retirements,
  retirementOf,
  setRetirementsForTesting,
  RETIRED_SOURCES,
  retiredDetail,
  isNamedUnregisteredRow,
  isRetiredSource,
  notRegisteredDetail,
} from './config/retired-sources';
export {
  ADZUNA_SERVED_COUNTRIES,
  CAREERJET_SERVED_COUNTRIES,
  MARKETS_ENV_VAR,
  OUTSIDE_MARKETS_DETAIL,
  SOURCE_MARKETS,
  isOutsideMarkets,
  parseMarkets,
  readMarkets,
  searchesOutsideMarkets,
  sourceMarket,
} from './config/source-markets';
export type { SourceMarket } from './config/source-markets';

// Circuit breaker (Spec 005)
export { CircuitBreakerService } from './circuit-breaker/circuit-breaker.service';
export { CircuitBreakerInterceptor } from './circuit-breaker/circuit-breaker.interceptor';
export { CircuitBreakerModule } from './circuit-breaker/circuit-breaker.module';

// Persistence-store plugin (Spec 004)
export {
  StorePlugin,
  STORE_PLUGIN_METADATA_KEY,
} from './store/store-plugin.decorator';
export {
  StoreRegistry,
  StoreRegistryError,
  ERR_STORE_INVALID_ID,
  ERR_STORE_DUPLICATE_ID,
} from './store/store-registry.service';
export {
  StoreModule,
  StoreModuleConfigurationError,
  StoreModuleForActiveOptions,
  ERR_STORE_ACTIVE_ID_REQUIRED,
  ERR_STORE_BACKEND_NOT_DECORATED,
} from './store/store.module';
