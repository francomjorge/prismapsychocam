import {createRegistry} from '../core/registry.mjs';
import original from './original/index.mjs';
import wakingDream from './waking-dream/index.mjs';
import pareidolia from './pareidolia/index.mjs';
export const registry = createRegistry();
registry.register(original);
registry.register(wakingDream);
registry.register(pareidolia);
// Add future engine imports and registrations here only.
