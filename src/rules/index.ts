import type { Rule } from '../engine/rule.js';
import { LL101 } from './LL101-missing-cache-control.js';
import { LL401 } from './LL401-mixed-language-system-prompt.js';

export const allRules: Rule[] = [LL101, LL401];

export { LL101, LL401 };
