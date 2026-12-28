// Unified Static Data Registry for H5 Demo v3

import { INTERACTABLE_KINDS, INTERACTABLE_BASE_COSTS } from '../core/contracts.js';
import { HEROES, WEAPONS } from './heroes.js';
import { CARDS } from './cards.js';
import { ITEMS } from './items.js';
import { ENEMIES, AFFIXES, MYSTIC_EVENTS } from './enemies.js';

export const INTERACTABLES = Object.freeze({
  [INTERACTABLE_KINDS.CHEST_WHITE]: {
    kind: INTERACTABLE_KINDS.CHEST_WHITE,
    name: '星辉小箱',
    baseCost: INTERACTABLE_BASE_COSTS[INTERACTABLE_KINDS.CHEST_WHITE],
    pausesCombat: false,
    summary: '开启即得 1 件白装（小概率爆出绿装或红装），自动叠层入包。',
    weights: { white: 0.78, green: 0.20, red: 0.02 },
  },
  [INTERACTABLE_KINDS.CHEST_GREEN]: {
    kind: INTERACTABLE_KINDS.CHEST_GREEN,
    name: '秘仪大箱',
    baseCost: INTERACTABLE_BASE_COSTS[INTERACTABLE_KINDS.CHEST_GREEN],
    pausesCombat: false,
    summary: '开启必得绿装（较高概率爆出传说红装）。',
    weights: { white: 0.0, green: 0.80, red: 0.20 },
  },
  [INTERACTABLE_KINDS.MULTISHOP]: {
    kind: INTERACTABLE_KINDS.MULTISHOP,
    name: '三选一终端',
    baseCost: INTERACTABLE_BASE_COSTS[INTERACTABLE_KINDS.MULTISHOP],
    pausesCombat: true,
    summary: '暂停战斗，从 3 件陈列道具中任选 1 件购入（含 1 件盲盒）。',
    optionCount: 3,
    weights: { white: 0.72, green: 0.25, red: 0.03 },
  },
  [INTERACTABLE_KINDS.SHRINE_CHANCE]: {
    kind: INTERACTABLE_KINDS.SHRINE_CHANCE,
    name: '命运祭坛',
    baseCost: INTERACTABLE_BASE_COSTS[INTERACTABLE_KINDS.SHRINE_CHANCE],
    pausesCombat: false,
    summary: '祈愿抽奖：每次价格递增，最多成功赐予 2 件随机装备。',
    maxWins: 2,
    winChance: 0.60,
    weights: { white: 0.56, green: 0.36, red: 0.08 },
  },
  [INTERACTABLE_KINDS.SHRINE_CARD]: {
    kind: INTERACTABLE_KINDS.SHRINE_CARD,
    name: '星典祭坛',
    baseCost: INTERACTABLE_BASE_COSTS[INTERACTABLE_KINDS.SHRINE_CARD],
    pausesCombat: true,
    summary: '暂停战斗，即时开启 1 次局内卡牌 3 选 1（可跳过）。',
    optionCount: 3,
  },
});

function toMap(list) {
  const map = {};
  for (const entry of list) {
    map[entry.id] = entry;
  }
  return Object.freeze(map);
}

export function createDataRegistry() {
  return Object.freeze({
    heroes: HEROES,
    heroMap: toMap(HEROES),
    weapons: WEAPONS,
    weaponMap: toMap(WEAPONS),
    cards: CARDS,
    cardMap: toMap(CARDS),
    items: ITEMS,
    itemMap: toMap(ITEMS),
    interactables: INTERACTABLES,
    enemies: ENEMIES,
    enemyMap: toMap(ENEMIES),
    affixes: AFFIXES,
    affixMap: toMap(AFFIXES),
    mysticEvents: MYSTIC_EVENTS,
    mysticEventMap: toMap(MYSTIC_EVENTS),
  });
}

export const DATA_REGISTRY = createDataRegistry();
