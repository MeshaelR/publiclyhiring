// Adapter registry: the name used in sources/employers.json → the code that reads that career system.

import type { Adapter } from '../types.ts';
import { adapter as adp } from './adp.ts';
import { adapter as applicantpro } from './applicantpro.ts';
import { adapter as appone } from './appone.ts';
import { adapter as bamboohr } from './bamboohr.ts';
import { adapter as breezy } from './breezy.ts';
import { adapter as erecruit } from './erecruit.ts';
import { adapter as feed } from './feed.ts';
import { adapter as greenhouse } from './greenhouse.ts';
import { adapter as hiringplatform } from './hiringplatform.ts';
import { adapter as html } from './html.ts';
import { adapter as icims } from './icims.ts';
import { adapter as jazzhr } from './jazzhr.ts';
import { adapter as neogov } from './neogov.ts';
import { adapter as njoyn } from './njoyn.ts';
import { adapter as oracle } from './oracle.ts';
import { adapter as phenom } from './phenom.ts';
import { adapter as silkroad } from './silkroad.ts';
import { adapter as smartrecruiters } from './smartrecruiters.ts';
import { adapter as successfactors } from './successfactors.ts';
import { adapter as talcura } from './talcura.ts';
import { adapter as talentnest } from './talentnest.ts';
import { adapter as talentpoolbuilder } from './talentpoolbuilder.ts';
import { adapter as taleo } from './taleo.ts';
import { adapter as taleoEnterprise } from './taleo-enterprise.ts';
import { adapter as uhn } from './uhn.ts';
import { adapter as workday } from './workday.ts';

export const adapters: Record<string, Adapter> = Object.fromEntries(
  [
    adp, applicantpro, appone, bamboohr, breezy, erecruit, feed, greenhouse, hiringplatform, html, icims, jazzhr, neogov,
    njoyn, oracle, phenom, silkroad, smartrecruiters, successfactors, talcura, talentnest, talentpoolbuilder, taleo, taleoEnterprise, uhn, workday,
  ].map((adapter) => [adapter.name, adapter]),
);
