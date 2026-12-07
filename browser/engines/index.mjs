import {createRegistry} from '../core/registry.mjs';
import original from './original/index.mjs';
export const registry = createRegistry();
registry.register(original);
// Add future engine imports and registrations here only.
