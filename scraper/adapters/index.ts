// Adapter registry: the name used in sources/employers.json → the code that reads that career system.

import type { Adapter } from '../types.ts';
import { adapter as adp } from './adp.ts';
import { adapter as breezy } from './breezy.ts';
import { adapter as erecruit } from './erecruit.ts';
import { adapter as feed } from './feed.ts';
import { adapter as html } from './html.ts';
import { adapter as icims } from './icims.ts';
import { adapter as neogov } from './neogov.ts';
import { adapter as oracle } from './oracle.ts';
import { adapter as silkroad } from './silkroad.ts';
import { adapter as successfactors } from './successfactors.ts';
import { adapter as talentpoolbuilder } from './talentpoolbuilder.ts';
import { adapter as workday } from './workday.ts';

export const adapters: Record<string, Adapter> = Object.fromEntries(
  [adp, breezy, erecruit, feed, html, icims, neogov, oracle, silkroad, successfactors, talentpoolbuilder, workday].map((adapter) => [adapter.name, adapter]),
);
