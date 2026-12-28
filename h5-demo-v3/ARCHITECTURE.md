# H5 Demo v3 Architecture & Frozen Contracts (Spire Deck × Risk-of-Rain Chests)

## 1. Visual Direction: Astral Brass & Velvet Grimoire（星界黄铜 · 绒墨秘典）
- **Palette Philosophy**: Deep velvet-obsidian arena (`#0C101D`) with crisp antique-brass drafting arcs (`#232C47`), warm parchment text (`#F5EFE4`), high-contrast functional silhouettes so players instantly read enemy danger, map chests, top RoR item bar, and bottom 4-pile card flights.
- **Strict 6-Layer Canvas Z-Order (L6 bottom → L1 top)**:
  - **L6**: Floor grid, ambient astral dust, gold coins, friendly projectiles & AoE rings, density-capped floating damage numbers.
  - **L5**: Map interactables (White Chest, Large Green Chest, 3-Choice Multishop Terminal, Chance Shrine, Card Shrine) with crisp floating gold price badges + Friendly Summons/Constructs in Mint-Teal (`#2DD4BF`).
  - **L4**: Enemies (Charcoal-Violet hulls, Gold-crowned Elites with affix pips, Crimson-ringed Bosses with 60%/30% phase arcs).
  - **L3**: Player hero token (Cobalt-Gold `#38BDF8` / `#F59E0B`) + orbit shields + shield aura ring.
  - **L2**: Enemy danger telegraphs & enemy bullets in Vermilion Red (`#FF3B30`) & Signal Orange (`#FF6B4A`) — **strictly above all friendly FX**.
  - **L1**: Central Teleporter `[F]` prompt / closest interactable `[F]` prompt, player core hitbox dot, off-screen directional indicator arrows (pointing to Central Teleporter & unopened Chests/Terminals), and `LV UP!` burst ring.
- **Zero External Images**: 100% procedural Canvas 2D + inline SVG icon library + Web Audio procedural synthesizer.

## 2. Strict Directory Ownership (No Cross-Boundary Edits)
| Path | Owner | Responsibility |
| --- | --- | --- |
| `h5-demo-v3/ARCHITECTURE.md` | Coordinator (Frozen) | Architecture & frozen contracts |
| `h5-demo-v3/src/core/contracts.js` | Coordinator (Frozen) | All enums, constants, stat keys, formulas, stage tables, pure helpers |
| `h5-demo-v3/src/theme/design_tokens.js` | Coordinator (Frozen) | Palette, Z-order, rarity & archetype visual tokens |
| `h5-demo-v3/src/styles/tokens.css` | Coordinator (Frozen) | CSS custom properties matching `design_tokens.js` |
| `h5-demo-v3/src/data/` | `data-builder` | Heroes, Weapons, 36+ Cards (base + `+`), 28+ RoR Stackable Items, Enemies/Affixes, Mystic Events, `index.js` |
| `h5-demo-v3/src/engine/` | `engine-dev` | Headless Node-runnable simulation: `prng.js`, `stats.js`, `deck.js`, `combat.js`, `interwave.js`, `save.js`, `index.js` (`createGameController`) |
| `h5-demo-v3/src/render/`, `h5-demo-v3/src/audio/` | `visuals-dev` | `arena.js`, `icons.js`, `index.js` + `audio.js` |
| `h5-demo-v3/index.html`, `h5-demo-v3/src/styles/app.css`, `h5-demo-v3/src/ui/` | `ui-dev` | Full SPA UI, Lobby, Fullscreen Combat HUD, Top RoR Item Bar, Animated Bottom 4-Pile Slay-the-Spire Card Bar, Multishop/Loot/Campfire/Event/Settlement Modals |
| `h5-demo-v3/tests/` | `verifier` | `rules.test.mjs` (Node headless suite) + `browser_e2e.mjs` (Playwright live E2E + screenshots) |

## 3. Frozen Cross-Module Interfaces

### 3.1 `src/data/index.js` (`data-builder`)
Must export `DATA_REGISTRY` and `createDataRegistry()`:
- `heroes`: `HeroDef[]`, `heroMap`: `Record<string, HeroDef>`
  - 3 playable starter heroes (`hero_astra`, `hero_vick`, `hero_baal`), each with:
    `{ id, name, title, archetype, color, weaponId, baseStats, starterDeck: string[7], talent: { name, summary, modifiers, rules, triggers } }`
- `weapons`: `WeaponDef[]`, `weaponMap`: `Record<string, WeaponDef>`
  - `{ id, name, kind: 'ranged'|'melee', intervalSec, rangePx, knockbackPx, damageTrack, statKey, coeff, procCoeff, projectileCount?, speedPxSec?, radiusPx?, spreadDeg?, pierce?, bounce?, bounceRangePx?, arcDeg? }`
- `cards`: `CardDef[]`, `cardMap`: `Record<string, CardDef>` (at least 52 playable+special cards)
  - `{ id, name, cardType: 'attack'|'skill'|'power'|'status', archetype: 'basic'|'aegis'|'shiv'|'summon'|'echo'|'status', rarity: 'starter'|'common'|'uncommon'|'rare'|'special', tags: string[], energyCost, exhaust?, innate?, manual?, derived?, recoverSec?: number|null, castAnchor: 'self'|'projectile'|'hitTarget', description, effects: CardEffect[], onExhausted?: CardEffect[], onDiscarded?: CardEffect[], skillKillGrowth?: { killsPerStack, stat, op?, value, healOnProc?, selfBonusPct? }, upgrade?: { ... } }`
- `items`: `ItemDef[]`, `itemMap`: `Record<string, ItemDef>` (28 stackable RoR items: 14 white, 9 green, 5 red, stacking strictly by item count `×N`, each with `tags: string[]`)
  - `{ id, name, rarity: 'white'|'green'|'red', maxStacks?: number, summary, stackDesc, stacking: 'linear'|'hyperbolic'|'diminishing', modifiers?: StatMod[], triggers?: TriggerDef[] }`
- `interactables`: `Record<InteractableKind, InteractableDef>` (from contracts + metadata)
- `enemies`: `EnemyTemplateDef[]`, `enemyMap`, `affixes`: `AffixDef[]`, `affixMap`
- `mysticEvents`: `MysticEventDef[]` (at least 4 events: duplicate card, transform card, blood-for-red-item, upgrade-random-2-for-status)

### 3.2 `src/engine/index.js` (`engine-dev`)
100% headless in Node.js (optional `storage` adapter). Must export `createGameController({ data, storage, nowFn })`:
- `init()` → loads save & meta profile
- `getState()` → live state snapshot:
  - `{ screen: 'menu'|'lobby'|'combat'|'loot'|'campfire'|'settlement', meta, settings, lobby, run, combat, interwave, settlement, toasts, activeModal }`
  - `run`: `{ seed, difficulty, maxStages, stage, elapsedCombatSec, gold, level, xp, xpToNext, hp, maxHp, shield, heroId, soulLinkIds, weaponId, deck: CardInstance[], items: Record<string, number>, cardKillGrowth: Record<string, { progress, procs, totalBonus, selfBonusPct, stat, op, killsPerStack, cardId }>, stats, statsBreakdown, report, recentCardEvents }`
  - `combat`: `{ active, paused, speed, autoMove, arenaW, arenaH, player, enemies, projectiles, constructs, coins, interactables, portal, telegraphs, vfxEvents, cardFlightEvents, synergyPulses, activeBuffs: [{ id, sourceId, name, remaining, duration, summary, modifiers }], pendingPauseChoice: null | { kind: 'multishop'|'card_shrine', interactableId, title, options }, killsThisStage, killGoal, bossSpawned, bossDead, bossId, deckState: { drawPile, handSlots, discardPile, exhaustPile, activePowers, shuffleCount, counters: { exhausts, attacksThisCycle, shuffles, activeSummons, stageStrengthBonus, stageDexterityBonus, recovers } } }`
  - `interwave`: `{ stageCleared, goldConverted, xpGained, levelsGained, lootList: LootEntry[], campfireUsed, campfireAction, mysticEvent: null | MysticEventState }`
- `subscribe(fn)` → unsubscribe
- Actions:
  - Navigation: `goToScreen(s)`, `openModal(m)`, `closeModal()`, `updateSettings(patch)`
  - Lobby: `setLobbyHero(heroId)`, `toggleLobbySoulLink(heroId)`, `setLobbyDifficulty(d)`, `setLobbyMode(stages10or15)`, `getLobbyPreview()`, `startNewRun()`, `continueSavedRun()`
  - Combat: `stepFrame(dtSec, input)` where `input = { moveX, moveY, interactPressed, manualCastPressed, pointerWorld }`, `triggerManualCard(slotIndex?)`, `toggleAutoCastManual(bool?)`, `togglePause(bool?)`, `setSpeed(mult)`, `toggleAutoMove()`, `resolvePauseChoice(optionIndexOrSkip)`, `abandonRun()`, `leaveToMainMenu()`
  - Loot & Campfire: `pickLootCard(entryId, cardId)`, `skipLootCard(entryId)`, `pickLootRedItem(entryId, itemId)`, `proceedToCampfire()`, `campfireUpgradeCard(cardUid)`, `campfireRemoveCard(cardUid)`, `campfireRest()`, `resolveMysticEvent(choiceId, payload?)`, `startNextStage()`
  - Settlement: `restartSameLineup()`, `returnToLobby()`, `returnToMainMenu()`

### 3.3 `src/render/index.js` & `src/audio/index.js` (`visuals-dev`)
- `createArenaRenderer(canvas, { tokens, data })` → `{ resize(w, h, dpr), render(state), hitTestPrompt(clientX, clientY), screenToWorld(cx, cy) }`
- `getSvgIcon(kind, id, opts)` → crisp inline SVG string
- `createAudioEngine()` → `{ play(eventName, opts), setMuted(bool), setVolume(v) }`

### 3.4 `src/ui/main.js` (`ui-dev`)
- Boots controller + renderer + audio, runs `requestAnimationFrame` loop (`dt` clamped to `0.05s`), consumes `cardFlightEvents` for smooth Slay-the-Spire bottom-bar card flight animations, renders all screens and modals cleanly.
