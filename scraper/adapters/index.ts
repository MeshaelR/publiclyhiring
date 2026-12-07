// Adapter registry: the name used in sources/employers.json → the code that reads that career system.

import type { Adapter } from '../types.ts';
import { adapter as successfactors } from './successfactors.ts';
import { adapter as workday } from './workday.ts';

export const adapters: Record<string, Adapter> = Object.fromEntries(
  [successfactors, workday].map((adapter) => [adapter.name, adapter]),
);
