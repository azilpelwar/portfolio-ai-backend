// Usage: node --experimental-strip-types --import ./scripts/register-ts.mjs <script.mts>
import { register } from 'node:module';

register('./ts-resolve.mjs', import.meta.url);
