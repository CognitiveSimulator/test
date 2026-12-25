# H5 Demo v2 Architecture & Frozen Contracts

## 1. Original Visual Direction (Zero Reference to Dark Astral Docs or Old Prototypes)
- **Theme Name**: **Sunlit Risograph & Tactile Paper-Craft Diorama（日光孔版画 · 纸艺工坊）**
- **Aesthetic Pillar**: Warm ivory drafting mat (`#F5EFE2`) with fine archival blueprint rules (`#E4DAC5`), bold Sumi ink strokes (`#1E242B`), slight risograph print-offset shadows (`3px 3px 0`), stamped brass/enamel tabletop tokens, and layered paper-cut elevation.
- **High-Readability Color Separation**:
  - **L1 Interact & Hitbox**: Crisp Cobalt/White core dot (`#1D4ED8` / `#FFFFFF`), brass-and-emerald tactile keycap badges (`[F] 召唤首领` / `[F] 进入传送门`).
  - **L2 Enemy Telegraphs & Bullets**: Vermilion Risograph Red (`#E63946`) + Signal Persimmon (`#F46036`) diagonal cross-hatch fills & crisp ink borders — strictly drawn ABOVE all friendly FX.
  - **L3 Player & Orbit Shields**: Cobalt Print Blue (`#1D4ED8`) layered token + Cerulean Ribbon (`#0284C7`) curved shield arcs.
  - **L4 Enemies**: Deep Charcoal-Plum (`#2B2D42`) woodblock tokens; Elites wear stamped Amber-Gold (`#D97706`) jagged crowns; Bosses wear multi-ring Crimson Lacquer Seals with 60%/30% phase markers; Special Reward monsters gleam in Saffron Origami (`#F59E0B`) with overhead icon stamps.
  - **L5 Friendly Constructs**: Mint-Teal Botanical Ink (`#0D9488` / `#10B981`) tracing-paper rings & dashed compass tethers (impossible to confuse with enemy red).
  - **L6 Friendly Projectiles, Loot & Floating Numbers**: Translucent ink strokes, stamped brass coins, paper-wrapped chests, density-capped damage stamps.
- **Zero External Images**: 100% procedural Canvas 2D + inline SVG icon generator + Web Audio synthesizer.

## 2. Strict Directory Ownership (No Cross-Boundary Edits in Stage 2)
| Path | Owner | Responsibility |
| --- | --- | --- |
| `h5-demo-v2/ARCHITECTURE.md` | Coordinator (Frozen) | Architecture, module boundaries, style spec |
| `h5-demo-v2/src/core/contracts.js` | Coordinator (Frozen) | All enums, constants, stat dictionary, wave/difficulty tables, pure helpers, API shapes |
| `h5-demo-v2/src/theme/design_tokens.js` | Coordinator (Frozen) | JS palette, Canvas Z-order, tier/gem/school visual tokens |
| `h5-demo-v2/src/styles/tokens.css` | Coordinator (Frozen) | CSS custom properties matching `design_tokens.js` (UI must not rename/remove existing vars) |
| `h5-demo-v2/src/data/` | `@data` | All static definitions & `index.js` exporting `createDataRegistry()` / `DATA_REGISTRY` |
| `h5-demo-v2/src/engine/` | `@engine` | Pure headless simulation, PRNG, stats, inventory, queue, combat, interwave, meta, save, `createGameController` |
| `h5-demo-v2/src/render/`, `h5-demo-v2/src/audio/` | `@visuals` | Canvas 2D renderer, procedural SVG icon library, VFX/particles, Web Audio synthesizer |
| `h5-demo-v2/index.html`, `h5-demo-v2/src/styles/app.css`, `h5-demo-v2/src/ui/` | `@ui` | Full SPA navigation, lobby, read-only combat HUD, interwave workbench, modals, reports |
| `h5-demo-v2/tests/` | `@verifier` | Node automated rule regression tests + Playwright/browser E2E playtest verification |

## 3. Frozen Cross-Module Interfaces

### 3.1 `src/data/index.js` (`@data`)
Must export named `DATA_REGISTRY` (and `createDataRegistry()`) with shape:
- `heroes`: `HeroDef[]`, `heroMap`: `Record<string, HeroDef>` (3 playable starter heroes: `hero_astra`, `hero_vick`, `hero_baal` + unlockable roster stubs `hero_valen`, `hero_lyn`, `hero_cang`, `hero_mammon`, `hero_heka` so dual-track unlock & codex work end-to-end; starter 3 fully playable with exact Doc 09 stats/grids/items; unlockables also fully playable when unlocked!)
- `items`: `ItemDef[]`, `itemMap`: `Record<string, ItemDef>` (covers all 6 categories: `weapon` [all 5 Doc 08 weapons], `slotModule` [5 modules incl. 疾风导能槽/连锁蓄能槽/过载重炮槽/血契回响槽/静滞星匣槽], `accessory` [精密发条/穿刺符文棱/吸血秘仪杯/折光棱镜/留白护符/脉冲匣/磨晶片/校准尺/刻刀/幸运怀表 etc.], `gem` [all 9 gems], `relic` [at least 10 relics covering chest 3-pick-1, interest, book quota, triggerBudget, deletion growth, hero unlock relics], `consumable` [残缺遗忘卷轴 + 真名剥离秘典])
- `craftRecipes`: `CraftRecipeDef[]` (at least 3 recipes incl. 短弩+磨晶片→裂光弩 and catalyst recipe 短弩+校准尺→校准弩)
- `skills`: `SkillDef[]`, `skillMap`: `Record<string, SkillDef>` (ALL 57 skills from Doc 11 / `json/modules/review-11/`: C01-C02, A01-A27 incl. A09 derived, B01-B28, plus 2 orbit_shield & orbit_collision demo skills or mapped cleanly onto A/B cards as noted in Doc 15 §5.2; all IDs matching `review:skill.c01`, `review:skill.a01`..`a27`, `review:skill.b01`..`b28` with full Chinese names, descriptions, tiers 1..5, kinds, energyCost, rechargeSeconds, effects, and A15/A24 temporary-slot specs!)
- `skillBonds`: `{ aegis: SkillBondTierDef[4], summon: SkillBondTierDef[4] }` (exact Doc 11 §4-5)
- `gems`: `GemDef[9]`, `gemMap`: `Record<string, GemDef>` (exact Doc 12 §2)
- `gemSynergies`: `GemSynergyDef[23]`, `m2GemSynergyIds`: `['G01','G02','G03','G07','G08','G13']` (all 23 from Doc 12 §4)
- `monsterTemplates`: `MonsterTemplateDef[]` (melee/ranged normal, elite, boss_10 melee, boss_15 ranged, 4 special reward types: `stat`, `skillBook`, `itemChest`, `relicChest`)
- `monsterAffixes`: `MonsterAffixDef[]` (all 16 from Doc 05 §4.4 / Doc 10 §5.2)
- `shrineInscriptions`: `ShrineInscriptionDef[]` (5 Doc 04 §5.1 positive/negative slot inscriptions)
- `astrolabeNodes`: `AstrolabeNodeDef[20]` (exact Doc 16 §3.2, total 58 levels, 4,920 dust)
- `achievements`: `AchievementDef[]` (Doc 16 §5.1 entries)
- `cosmetics`: `CosmeticDef[]` (Doc 16 §5.3 pure-visual items across heroSkin/slotFrame/gridTheme/portalVfx)
- `idAliases`: `Record<string, string>` (Doc 17 §6.1)

### 3.2 `src/engine/index.js` (`@engine`)
Must run 100% headless in Node.js (zero `window`/`document` assumptions except inside optional browser StorageAdapter) and export:
- All submodule functions (`prng`, `stats`, `inventory`, `queue`, `combat`, `interwave`, `meta`, `save`)
- `createGameController({ data, storage, nowFn })` returning controller object:
  - `init()` (async: loads 4 save domains, runs migration/tombstone recovery, populates `state.startupAlerts`)
  - `getState()` → immutable-safe live reference to `{ screen, metaProfile, runHistory, settings, lobby, run, combat, interwave, settlement, startupAlerts, toastQueue, activeModal }`
  - `subscribe(fn)` → unsubscribe function
  - Navigation: `goToScreen(screen)`, `openModal(modal)`, `closeTopModal()`, `dismissToast(id)`, `dismissStartupAlert(id)`
  - Meta actions: `upgradeAstrolabe(nodeId)`, `downgradeAstrolabe(nodeId, cascadeConfirm)`, `resetAstrolabe()`, `toggleAstrolabeDisabled()`, `unlockHeroWithDust(heroId)`, `redeemCosmetic(cosmeticId)`, `equipCosmetic(slot, cosmeticId)`, `updateSettings(patch)`, `exportSaveJson()`, `importSaveJson(jsonText)`, `resetFullCareer()`, `setDebugUnlockAll(enabled)`
  - Lobby actions: `setLobbyHero(heroId)`, `setLobbySoulLink(slotIdx, heroIdOrNull)`, `setLobbyDifficulty(d)`, `setLobbyMode(modeId)`, `setLobbyCustomSeed(seedText)`, `getLobbyPreview()`, `startNewRun({ forceReplaceOld })`
  - Resume: `continueSavedRun()`
  - Combat actions: `stepFrame(dtSec, input)` (where `input = { moveX, moveY, interactPressed, pointerWorld }`), `togglePause(forceBool)`, `setSpeed(mult)`, `toggleAutoMove()`, `abandonRun()`, `leaveToMainMenu()`
  - Interwave actions: `unlockBackpackCell(x, y)`, `moveItem(instanceId, targetLoc, x, y, rot)`, `swapItems(moves)`, `quickStashItem(instanceId)`, `toggleCraftLock(instanceId)`, `undoLayout()`, `redoLayout()`, `socketGem(instanceId, socketIndex)`, `fuseGems(targetId, materialId)`, `buyShopOffer(offerId, targetLoc, x, y, rot)`, `quickBuyShopOfferToStash(offerId)`, `sellItem(instanceId)`, `toggleShopLock(offerId)`, `rerollShop()`, `buySkillBook(tier)`, `pickSkillBookSkill(skillId)`, `useRemovalConsumable(instanceId, chosenSkillUid)`, `previewRemovalConsumable(instanceId)`, `pickFreeDraftSkill(entryId, skillId)`, `skipFreeDraft(entryId)`, `rerollFreeDraft(entryId)`, `openLootChest(entryId)`, `pickChestThreeOption(entryId, itemDefId)`, `placeLootItem(entryId, targetLoc, x, y, rot)`, `resolveMysticEvent(choicePayload)`, `checkStartNextWave()`, `startNextWave({ ignoreUnclaimedLoot })`, `finishFinalWaveLoot()`
  - Settlement actions: `restartSameLineup()`, `returnToLobbyFromSettlement()`, `returnToMainMenuFromSettlement()`

### 3.3 `src/render/index.js` & `src/audio/index.js` (`@visuals`)
- `createArenaRenderer(canvas, { tokens, data })`:
  - `resize(cssWidth, cssHeight, dpr)`
  - `render(gameState, opts)` — draws strict 6-tier Z-order (`L6` floor/loot/friendly-proj/floating-text → `L5` constructs & impending-expiry flash → `L4` enemies/elites/bosses/specials → `L3` player & orbit_shield → `L2` enemy telegraphs & bullets → `L1` portal prompt & player core dot), reads `equippedCosmetics` purely visually!
  - `screenToWorld(clientX, clientY)` / `worldToScreen(wx, wy)` / `hitTestPortalButton(clientX, clientY)`
- `getSvgIcon(kind, id, opts)` — crisp Risograph SVG string for any hero/item/gem/skill/special-monster/relic/UI badge.
- `createAudioEngine()` — Web Audio API procedural sound effects with pitch-climbing skill cast cascade, high-frequency throttle, mute & volume controls.

### 3.4 `h5-demo-v2/index.html` & `src/ui/` (`@ui`)
- Loads `src/styles/tokens.css` and `src/styles/app.css`, boots `<script type="module" src="./src/ui/main.js"></script>`.
- Implements all screens & interactions per Doc 18: Main Menu, Astrolabe, Cosmetic Gallery, 5-book Codex + 50-run History, Settings (keybinds, audio/display, import/export, career reset), Lobby (dual soul-link conflict check + deck override preview), Read-only Combat HUD (bottom-first slot highlight, temporary slots, pause-on-inspect, auto-pause on blur), Interwave Workbench (same-cell-size Backpack/Stash/Merchant grids, drag & click-pick, R/E/Q/RightClick/Wheel rotate, Ctrl+Click quick-stash, Alt craft lines & Alt+RightClick craft lock, 3-slot gems, 5-tier book shelf, Tab hide/show Slay-the-Spire loot list, Mystic Events, 2-stage start-next-wave validation), and Settlement/Battle Report.
