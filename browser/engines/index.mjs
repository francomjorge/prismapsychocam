import {createRegistry} from '../core/registry.mjs';
import original from './original/index.mjs';
import wakingDream from './waking-dream/index.mjs';
export const registry = createRegistry();
registry.register(original);
registry.register(wakingDream);
// Add future engine imports and registrations here only.
