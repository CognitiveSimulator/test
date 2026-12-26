using System;
using Astral;
using UnityEngine;

// Run with -batchmode -executeMethod VaultChecks.Verify -quit.
// No player save files, scene objects, or preferences are touched.
public static class VaultChecks
{
    const float Delta = 1f / 60f;

    static void Require(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException("STARVAULT_CHECK_FAILED " + message);
    }

    public static void Verify()
    {
        CheckBlenderAssets();
        CheckMapAndCamera();
        CheckSkillVfx();
        CheckInventory();
        CheckCharge();
        CheckMobCapOverride();
        CheckMobRatio();
        for (int hero = 0; hero < 3; hero++) FirstWave(hero);
        Campaign(2, 10);
        Campaign(0, 15);
        Debug.Log("STARVAULT_CHECKS_OK map=1600x960 camera=clamped vfx=14 heroes=3 campaigns=10,15 inventory=ok charge=ok mobcap=ok ratio=7:3 saves=ok draft=ok bosses=ok");
    }

    static void CheckBlenderAssets()
    {
        string[] required = {
            "Astra", "Vick", "Baal", "Grunt", "Archer", "Brute", "Boss", "Pet",
            "Arrow", "Orb", "Hazard", "Coin", "Gates", "LobbyHalo", "LobbyIsland", "LobbyDistance", "VfxProps"
        };
        foreach (var name in required)
        {
            var meshes = Resources.LoadAll<Mesh>("VoxelModels/" + name);
            Require(meshes != null && meshes.Length > 0, "missing Blender FBX mesh: " + name);
            int totalVerts = 0;
            foreach (var m in meshes)
            {
                if (m == null) continue;
                totalVerts += m.vertexCount;
                Require(m.colors32 != null && m.colors32.Length == m.vertexCount, "missing vertex colors in FBX: " + name);
                Require(m.uv != null && m.uv.Length == m.vertexCount, "missing UV0 AO/emission in FBX: " + name);
            }
            Require(totalVerts > 0, "empty Blender FBX mesh: " + name);
        }
        // Validate Astra bounds align cleanly with Unity Y-up coordinate space (~32 units tall)
        var astraMeshes = Resources.LoadAll<Mesh>("VoxelModels/Astra");
        var torso = Array.Find(astraMeshes, m => m != null && m.name.EndsWith("_0"));
        Require(torso != null && torso.bounds.max.y > 26f && torso.bounds.max.y < 38f,
            "Astra Blender FBX Y-up bounds mismatch: " + (torso != null ? torso.bounds.ToString() : "null"));
    }

    static void CheckMapAndCamera()
    {
        Require(WorldFrame.WorldWidth > WorldFrame.ViewWidth * 2f && WorldFrame.WorldHeight > WorldFrame.ViewHeight * 2f,
            "world map must be substantially larger than one screen");
        var run = new Expedition(0, 0, 0, 10, 712);
        var b = new Battle(run);
        var centerScreen = b.pos - b.CameraPos;
        Require(Vector2.Distance(centerScreen, new Vector2(320, 180)) < .01f,
            "player starts centered on screen");
        // Moving inside interior keeps player at exact screen center
        b.pos = new Vector2(540, 420);
        Require(Vector2.Distance(b.pos - b.CameraPos, new Vector2(320, 180)) < .01f,
            "interior movement keeps player centered on screen");
        // Moving to top-left edge clamps camera to (0, 0)
        b.pos = new Vector2(60, 70);
        Require(b.CameraPos == Vector2.zero && Vector2.Distance(b.pos - b.CameraPos, new Vector2(60, 70)) < .01f,
            "top-left edge clamps camera to (0,0)");
        // Moving to bottom-right edge clamps camera to (MapWidth - 640, MapHeight - 360)
        b.pos = new Vector2(Battle.MapWidth - 60, Battle.MapHeight - 70);
        var maxCam = new Vector2(Battle.MapWidth - 640, Battle.MapHeight - 360);
        Require(Vector2.Distance(b.CameraPos, maxCam) < .01f,
            "bottom-right edge clamps camera to map max");
        var frame = new WorldFrame();
        b.Render(frame);
        Require(Vector2.Distance(frame.camera, maxCam) < .01f, "WorldFrame exports clamped camera");
    }

    static void CheckSkillVfx()
    {
        var run = new Expedition(0, 0, 0, 10, 712);
        var b = new Battle(run);
        var seen = new System.Collections.Generic.HashSet<Shape>();
        for (int card = 0; card < Expedition.Cards.Length; card++)
        {
            b.fx.Clear();
            b.Cast(card, b.pos + new Vector2(48, 0));
            Require(b.fx.Count > 0, $"card {card} must emit visible VFX");
            foreach (var trail in b.fx)
            {
                Require(trail.total >= .30f, $"card {card} VFX lifetime too short: {trail.total}");
                seen.Add(trail.figure.kind);
            }
        }
        Require(seen.Contains(Shape.Shockwave) && seen.Contains(Shape.ShieldDome) && seen.Contains(Shape.HealPillar)
            && seen.Contains(Shape.ClawCross) && seen.Contains(Shape.SummonCircle) && seen.Contains(Shape.StarLance)
            && seen.Contains(Shape.FrostNova) && seen.Contains(Shape.GoldAura),
            "all 8 new signature skill VFX shapes must be emitted across cards");
    }

    static void CheckMobCapOverride()
    {
        try
        {
            Battle.MobCapOverride = 0;
            var lowRun = new Expedition(0, 0, 0, 10, 712);
            var defaultBattle = new Battle(lowRun);
            Require(defaultBattle.MobCap == 12 && defaultBattle.mobs.Count == 12, "default stage-1 mob cap");

            Battle.MobCapOverride = 5;
            var cappedRun = new Expedition(0, 0, 0, 10, 712);
            var cappedBattle = new Battle(cappedRun);
            Require(cappedBattle.MobCap == 5 && cappedBattle.mobs.Count == 5, "low custom mob cap on start");
            for (int i = 0; i < 120; i++) cappedBattle.Step(Delta, Vector2.zero, false);
            Require(cappedBattle.mobs.Count <= 5, "low custom mob cap during combat");

            Battle.MobCapOverride = 250;
            var highRun = new Expedition(2, 0, 2, 10, 712);
            var highBattle = new Battle(highRun);
            Require(highBattle.MobCap == 250, "uncapped high mob cap");
            for (int i = 0; i < 60 * 6; i++)
            {
                highBattle.Step(Delta, Vector2.zero, false);
                foreach (var m in highBattle.mobs) m.hp = m.max;
                highRun.health = highRun.MaxHp;
            }
            Require(highBattle.mobs.Count > 120 && highBattle.mobs.Count <= 250,
                "uncapped mob cap spawns past 120: " + highBattle.mobs.Count);
        }
        finally
        {
            Battle.MobCapOverride = 0;
        }
    }

    static void CheckMobRatio()
    {
        try
        {
            Battle.MobCapOverride = 600;
            var run = new Expedition(2, 0, 2, 10, 1337);
            var b = new Battle(run);
            for (int i = 0; i < 60 * 12 && b.mobs.Count < 600; i++)
            {
                foreach (var m in b.mobs) m.hp = 99999;
                b.Step(Delta, Vector2.zero, false);
                run.health = run.MaxHp;
            }
            int ranged = 0, melee = 0;
            foreach (var m in b.mobs) { if (m.Ranged) ranged++; else melee++; }
            float rangedRate = (float)ranged / Math.Max(1, ranged + melee);
            Require(ranged + melee >= 500 && rangedRate >= .25f && rangedRate <= .35f,
                $"expected ~30% ranged (7:3), got melee={melee} ranged={ranged} ({rangedRate:P1})");
            // Confirm normal ranged archers emit no red warning beam while winding up.
            var archer = b.mobs.Find(m => m.kind == Shape.Archer);
            Require(archer != null, "archer exists in sample");
            foreach (var m in b.mobs) m.warn = 0;
            archer.warn = .4f;
            archer.aim = Vector2.right;
            var frame = new WorldFrame();
            b.Render(frame);
            Require(!frame.actors.Exists(a => a.kind == Shape.Beam && a.id < 0),
                "normal ranged archer must not render red warning beam");
        }
        finally
        {
            Battle.MobCapOverride = 0;
        }
    }

    static void CheckInventory()
    {
        var p = new Pack();
        p.Init(0);
        Require(p.Stars(p.items[1]) == 1 && p.HasteFor(p.items[0]) > 0, "starter star");
        Require(!p.Sell(p.items[0]) && !p.Move(p.items[0], 0, 6, true), "last weapon");
        Require(!p.Move(p.items[2], 3, 5, false) && p.Move(p.items[2], 0, 6, true)
            && p.Slots == 1 && p.At(1, 6) == p.items[2], "two grids and rotation");
        for (int k = 0; k < 29; k++) p.Kill();
        Require(p.pending == 2 && p.earned == 2 && p.progress == 7, "10 + 12 + 7");
        Require(!p.Expand(0, 0) && p.Expand(1, 1) && !p.Expand(1, 1) && p.pending == 1, "edge expansion");
        for (int k = 0; k < 7; k++) p.Kill();
        Require(p.pending == 2 && p.earned == 3 && p.progress == 0, "third expansion");

        p.Init(2);
        int kind = p.offers[1], gold = p.gold;
        p.locked[1] = true;
        Require(p.Refresh(true) && p.offers[1] == kind && p.Buy(1) && !p.Buy(1)
            && p.gold == gold - Pack.Prices[kind], "locked stock and single payment");
        Require(p.Socket(p.items[3], 0) && p.Socket(p.items[3], 1)
            && p.Bond(2) && p.Armor == 12 && p.BonusHp > 35, "vitality and armor");
        Require(!p.RemoveGem(0), "extraction needs a tool");
        for (int i = 0; i < 2; i++)
            Require(p.Grant(11) && p.Socket(p.items[p.items.Count - 1], 0), "same-kind feeding");
        Require(p.gems[0].Level == 2 && p.Grant(19) && p.RemoveGem(0)
            && !p.Bond(2) && p.items[p.items.Count - 1].exp == 3, "XP survives extraction");
    }

    static void CheckCharge()
    {
        var run = new Expedition(0, 0, 0, 10, 712);
        var b = new Battle(run);
        Require(b.slots.Count == 2 && b.HitCharge == 3, "starter slots");
        // Keep real projectile collision and the real slot queue. Two targets are
        // placed on successive ticks, before the starter weapon is off cooldown.
        foreach (var mob in b.mobs) mob.p = new Vector2(60, 65);
        Slot first = b.slots[0], second = b.slots[1];
        SendBolt(b);
        b.Step(Delta, Vector2.zero, false);
        float oneHit = b.HitCharge + Delta * b.AutoCharge;
        Require(Mathf.Abs(first.energy - oneHit) < .001f && Mathf.Abs(second.energy - oneHit) < .001f,
            "one hit charges every slot");
        b.Step(Delta, Vector2.zero, false);
        Require(Mathf.Abs(first.energy - 2 * oneHit) < .001f && Mathf.Abs(second.energy - 2 * oneHit) < .001f,
            "piercing hit charges every slot again");
        first.energy = first.Cost - .5f;
        second.energy = second.Cost - .5f;
        SendBolt(b);
        b.Step(Delta, Vector2.zero, false);
        Require(run.casts == 1 && b.slots[0] == second && b.lastSlot == second.index && second.energy == 0,
            "lowest ready slot fires and rotates");
        b.Step(Delta, Vector2.zero, false);
        Require(run.casts == 1 && first.energy == first.Cost && second.energy >= b.HitCharge,
            "same attack recharges a replacement card without a second cast");
    }

    static void SendBolt(Battle b)
    {
        b.mobs[0].p = Battle.Center + Vector2.right * 8;
        b.mobs[1].p = Battle.Center + Vector2.right * 28;
        b.bolts.Add(new Bolt { p = Battle.Center, v = Vector2.right * 900, ttl = 1, damage = 1, pierce = 1 });
    }

    static Battle ClearWave(Expedition run)
    {
        var b = new Battle(run);
        bool summoned = false;
        b.Interact();
        Require(!b.exited && b.gate == 0, "premature gate");
        for (int i = 0; i < 240 * 60 && !b.dead && !b.exited; i++)
        {
            b.Step(Delta, Vector2.zero, true);
            if (!b.Near || b.dead) continue;
            if (b.gate == 2)
            {
                Require(!summoned && run.IsBoss && b.count >= run.Goal, "boss gate timing");
                b.Interact();
                Require(b.gate == 3 && b.boss != null && b.boss.kind == Shape.Boss
                    && b.boss.Ranged == (run.stage == 15), "boss archetype");
                Mob boss = b.boss;
                b.Interact();
                Require(!b.exited && b.boss == boss, "boss gate cannot be bypassed");
                summoned = true;
            }
            if (b.gate == 1) b.Interact();
        }
        Require(!b.dead && b.exited && b.count >= run.Goal && b.coins.Count == 0
            && b.boss == null && summoned == run.IsBoss,
            $"hero={run.hero} stage={run.stage} kills={b.count} hp={run.health} gate={b.gate} time={b.time}");
        int gold = run.pack.gold;
        b.Interact();
        Require(run.pack.gold == gold, "portal collected twice");
        return b;
    }

    static Expedition Reload(Expedition source)
    {
        string data = JsonUtility.ToJson(source);
        var restored = JsonUtility.FromJson<Expedition>(data);
        Require(restored != null && !ReferenceEquals(source.pack, restored.pack)
            && JsonUtility.ToJson(restored) == data, "save round-trip");
        return restored;
    }

    static void FirstWave(int hero)
    {
        var run = new Expedition(hero, 0, 0, 10, 712);
        var b = ClearWave(run);
        Require(run.casts > 0 && run.pack.pending >= 2 && !run.claimed, "first-wave progression");
        int cells = Array.FindAll(run.pack.open, value => value).Length;
        for (int i = 0; i < 48; i++) if (run.pack.Expand(i % 8, i / 8)) break;
        Require(Array.FindAll(run.pack.open, value => value).Length == cells + 1, "one cell unlocked");
        int[] draft = run.choice;
        Require(draft.Length == 3 && draft[0] != draft[1] && draft[0] != draft[2] && draft[1] != draft[2],
            "three distinct choices");
        Require(run.pack.Socket(run.pack.items[3], 0), "equip starter jewel");
        run.pack.locked[1] = true;
        run = Reload(run);
        int num = run.deck.Count, cash = run.pack.gold;
        var skipped = Reload(run);
        skipped.Reward(-1);
        skipped.Reward(0);
        Require(skipped.deck.Count == num && skipped.pack.gold > cash, "skip is final");
        run.Reward(hero);
        run.Reward(-1);
        Require(run.deck.Count == num + 1 && run.deck[num] == draft[hero] && run.pack.gold == cash,
            "selecting a card is final");
        run = Reload(run);
        Require(run.claimed && run.pack.locked[1] && Pack.IsGem(run.pack.gems[0].kind)
            && new Battle(run).run.stage == 2, "resume at next stage");
        Debug.Log($"STARVAULT_FIRST_OK hero={hero} kills={b.count} casts={run.casts} elapsed={b.time:F1}");
    }

    static void Campaign(int hero, int length)
    {
        var run = new Expedition(hero, 7, 0, length, 712);
        run.pack.rollSeed = 443;
        for (int stage = 1; stage <= length; stage++)
        {
            var b = ClearWave(run);
            Require(stage == run.stage, "stage advance");
            if (run.IsBoss) Debug.Log($"STARVAULT_BOSS_OK length={length} stage={stage} kills={b.count} time={b.time:F1}");
            if (stage == length)
            {
                Require(run.IsBoss && run.claimed && b.exited, "final boss should not create a new draft");
                break;
            }
            Require(!run.claimed, "missing wave reward");
            run.Reward(1);
            var pack = run.pack;
            for (int i = 0; i < 48; i++) pack.Expand(i % 8, i / 8);
            pack.Buy(0);
            if (pack.offers[3] >= 0 && pack.offers[3] < 4) pack.Buy(3);
            for (int i = 0; i < pack.offers.Length; i++)
                if (pack.offers[i] >= 7 && pack.offers[i] <= 9 && pack.Slots < 5) pack.Buy(i);
            // The event picker is a UI concern. Decline its bonus in this combat test.
            if (!run.eventDone) run.eventDone = true;
            if (stage == 5 || stage == 10) run = Reload(run);
        }
    }
}
