import {createRegistry} from '../core/registry.mjs';
import original from './original/index.mjs';
import wakingDream from './waking-dream/index.mjs';
import temporalDream from './temporal-dream/index.mjs';
export const registry = createRegistry();
registry.register(original);
registry.register(wakingDream);
registry.register(temporalDream);
// Add future engine imports and registrations here only.
