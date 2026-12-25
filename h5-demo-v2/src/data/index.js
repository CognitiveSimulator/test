/**
 * Data Registry Entrypoint
 * Authoritative alignment: h5-demo-v2/ARCHITECTURE.md §3.1
 */

import { HEROES, DEFAULT_STARTER_DECK } from './heroes.js';
import { ITEMS, CRAFT_RECIPES } from './items.js';
import { SKILLS, SKILL_BONDS } from './skills.js';
import { GEMS, GEM_SYNERGIES, M2_GEM_SYNERGY_IDS } from './gems.js';
import { MONSTER_TEMPLATES, MONSTER_AFFIXES, SHRINE_INSCRIPTIONS } from './monsters.js';
import { ASTROLABE_NODES, ACHIEVEMENTS, COSMETICS, ID_ALIASES } from './meta.js';

function indexBy(list, key) {
  const map = {};
  for (const entry of list) {
    map[entry[key]] = entry;
  }
  return map;
}

export function createDataRegistry() {
  return {
    heroes: HEROES,
    heroMap: indexBy(HEROES, 'id'),
    defaultStarterDeck: DEFAULT_STARTER_DECK,

    items: ITEMS,
    itemMap: indexBy(ITEMS, 'id'),
    craftRecipes: CRAFT_RECIPES,

    skills: SKILLS,
    skillMap: indexBy(SKILLS, 'id'),
    skillBonds: SKILL_BONDS,

    gems: GEMS,
    gemMap: indexBy(GEMS, 'id'),
    gemSynergies: GEM_SYNERGIES,
    gemSynergyMap: indexBy(GEM_SYNERGIES, 'id'),
    m2GemSynergyIds: M2_GEM_SYNERGY_IDS,

    monsterTemplates: MONSTER_TEMPLATES,
    monsterTemplateMap: indexBy(MONSTER_TEMPLATES, 'id'),
    monsterAffixes: MONSTER_AFFIXES,
    monsterAffixMap: indexBy(MONSTER_AFFIXES, 'id'),
    shrineInscriptions: SHRINE_INSCRIPTIONS,
    shrineInscriptionMap: indexBy(SHRINE_INSCRIPTIONS, 'id'),

    astrolabeNodes: ASTROLABE_NODES,
    astrolabeNodeMap: indexBy(ASTROLABE_NODES, 'nodeId'),
    achievements: ACHIEVEMENTS,
    achievementMap: indexBy(ACHIEVEMENTS, 'id'),
    cosmetics: COSMETICS,
    cosmeticMap: indexBy(COSMETICS, 'id'),
    idAliases: ID_ALIASES,
  };
}

export const DATA_REGISTRY = createDataRegistry();
