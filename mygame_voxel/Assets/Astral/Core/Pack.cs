using System;
using System.Collections.Generic;

namespace Astral
{
    [Serializable]
    public sealed class Item
    {
        public int kind = -1, x, y, paid, exp = 1;
        public bool rotated;
        public int Length => kind == 2 ? 3 :
            kind == 0 || kind == 1 || (kind >= 7 && kind <= 9) ? 2 : 1;
        public int W => rotated ? Length : 1;
        public int H => rotated ? 1 : Length;
        public int Level => kind < 0 ? 0 : exp >= 81 ? 5 : exp >= 27 ? 4 : exp >= 9 ? 3 : exp >= 3 ? 2 : 1;
        public bool Weapon => kind >= 0 && kind <= 3;
        public bool Module => kind >= 7 && kind <= 9;
        public bool Deployed => y >= 0 && y < Pack.Rows;
    }

    [Serializable]
    public sealed class Pack
    {
        public const int Columns = 8, Rows = 6, StorageRows = 2, RefreshCost = 5;
        public static readonly string[] Names =
        {
            "星辉穿云弓", "棱镜弹射杖", "裂空巨剑", "双星短刃",
            "精密发条", "穿刺符文棱", "吸血秘仪杯",
            "疾风导能槽", "连锁蓄能槽", "过载重炮槽",
            "现实晶石", "活力晶石", "无坚晶石", "时间晶石", "空间晶石",
            "能量晶石", "灵魂晶石", "贪婪晶石", "湮灭晶石",
            "摘星钳", "留白护符", "折光棱镜"
        };
        public static readonly string[] Desc =
        {
            "远程 · 穿透射击", "远程 · 弹射，技能伤害 +10%", "近战 · 范围斩击，移速 −6%", "近战 · 快速刺击，武器伤害 −8%",
            "★ 左侧武器攻速 +15%", "★ 左侧远程武器穿透 +1", "生命 +15，★ 左侧有武器时吸血 +4%",
            "技能槽 +1，冷却加速 +8%", "技能槽 +1，自动充能 +0.4/秒", "技能槽 +1，技能伤害 +15%",
            "镶嵌 · 每级穿透 +3%", "镶嵌 · 每级生命 +6%", "镶嵌 · 每级护甲 +6",
            "镶嵌 · 每级冷却加速 +4%", "镶嵌 · 每级闪避 +3%", "镶嵌 · 每级自动充能 +0.3/秒",
            "镶嵌 · 每级物理强度 +2", "镶嵌 · 每级掉金 +6%", "镶嵌 · 每级法伤 +5%",
            "消耗一把，无损摘除一颗宝石", "相邻每个空格 +2 护甲，至多 3 格",
            "★ 左侧远程穿透 +1，右侧有模块时技能伤害 +25%"
        };
        public static readonly int[] Prices =
        {
            28, 34, 36, 30, 14, 18, 24, 28, 30, 32,
            12, 12, 12, 12, 12, 12, 12, 12, 12, 8, 16, 25
        };

        public List<Item> items = new List<Item>();
        public Item[] gems = { new Item(), new Item(), new Item() };
        public int gold, pending, progress, earned;
        public bool[] open = new bool[Columns * Rows];
        public int[] offers = new int[4];
        public bool[] locked = new bool[4];
        // All mutable run state is serialized, including fractional gold and unclaimed charge.
        public int initialCells, goldRemainder, chargeKills, bonusCharge, soulKills, rollSeed;
        public bool fortuneClaimed;

        public static bool IsGem(int kind) => kind >= 10 && kind <= 18;
        public int Threshold => 10 + 2 * earned;
        public int FreeExpansions => open.Length - initialCells - earned;

        public void Init(int hero)
        {
            if (hero < 0 || hero > 2) hero = 0;
            items.Clear();
            Array.Clear(open, 0, open.Length);
            Array.Clear(locked, 0, locked.Length);
            for (int i = 0; i < gems.Length; i++) gems[i] = new Item();
            gold = 40;
            pending = progress = earned = initialCells = goldRemainder = 0;
            chargeKills = bonusCharge = soulKills = 0;
            fortuneClaimed = false;
            rollSeed = Environment.TickCount;
            for (int y = 1; y <= (hero == 1 ? 3 : 4); y++)
            {
                int width = hero == 0 ? 4 : hero == 1 || y == 2 || y == 3 ? 6 : 2;
                int left = (Columns - width) / 2;
                for (int x = left; x < left + width; x++) open[y * Columns + x] = true;
                initialCells += width;
            }
            // Place each accessory with its first star already pointing at the starter weapon.
            int wx = hero == 2 ? 3 : 2;
            Add(hero, wx, 1);
            Add(4 + hero, wx + 1, 2);
            Add(7 + hero, hero == 2 ? 2 : 4, 2);
            Add(hero == 0 ? 13 : hero == 1 ? 18 : 11, 5, 2);
            offers[0] = 3;
            offers[1] = hero == 2 ? 12 : hero == 1 ? 10 : 11;
            offers[2] = hero == 0 ? 21 : hero == 1 ? 4 : 20;
            offers[3] = hero == 0 ? 8 : 7;
        }

        void Add(int kind, int x, int y) => items.Add(new Item { kind = kind, x = x, y = y });

        public void Kill()
        {
            if (Bond(3) && ++chargeKills >= 50) { chargeKills -= 50; bonusCharge += 6; }
            if (Bond(4) && soulKills < 250) soulKills++;
            if (FreeExpansions <= 0) return;
            if (++progress < Threshold) return;
            progress -= Threshold;
            pending++;
            earned++;
        }

        public int ConsumeCharge()
        {
            int value = bonusCharge;
            bonusCharge = 0;
            return value;
        }

        bool Unlocked(int x, int y) => (uint)x < Columns && (uint)y < Rows && open[y * Columns + x];
        public bool CanExpand(int x, int y) =>
            pending > 0 && (uint)x < Columns && (uint)y < Rows && !Unlocked(x, y)
            && (Unlocked(x + 1, y) || Unlocked(x - 1, y) || Unlocked(x, y + 1) || Unlocked(x, y - 1));

        public bool Expand(int x, int y)
        {
            if (!CanExpand(x, y)) return false;
            open[y * Columns + x] = true;
            pending--;
            return true;
        }

        public Item At(int x, int y)
        {
            if ((uint)x >= Columns || (uint)y >= Rows + StorageRows) return null;
            foreach (var it in items)
                if (x >= it.x && x < it.x + it.W && y >= it.y && y < it.y + it.H) return it;
            return null;
        }

        // A candidate can overlap the item being moved. An optional second item is
        // ignored only while validating both destinations of an atomic exchange.
        bool Fits(Item it, int x, int y, bool rotated, Item ignore = null)
        {
            int w = rotated ? it.Length : 1, h = rotated ? 1 : it.Length;
            if (x < 0 || x > Columns - w || y < 0 || y > (y < Rows ? Rows : Rows + StorageRows) - h) return false;
            for (int row = y; row < y + h; row++)
                for (int col = x; col < x + w; col++)
                {
                    if (row < Rows && !Unlocked(col, row)) return false;
                    Item other = At(col, row);
                    if (other != null && other != it && other != ignore) return false;
                }
            return true;
        }

        static void Place(Item it, int x, int y, bool rotated)
        {
            it.x = x;
            it.y = y;
            it.rotated = rotated;
        }

        bool HasOtherWeapon(Item a, Item b = null)
        {
            foreach (var it in items)
                if (it != a && it != b && it.Deployed && it.Weapon) return true;
            return false;
        }

        public bool Move(Item it, int x, int y, bool rotated)
        {
            if (it == null || !items.Contains(it)) return false;
            if (Fits(it, x, y, rotated))
            {
                if (it.Weapon && it.Deployed && y >= Rows && !HasOtherWeapon(it)) return false;
                Place(it, x, y, rotated);
                return true;
            }
            Item swap = At(x, y);
            if (swap == null || swap == it || !Fits(it, x, y, rotated, swap)
                || !Fits(swap, it.x, it.y, swap.rotated, it)) return false;
            int w = rotated ? it.Length : 1, h = rotated ? 1 : it.Length;
            if (it.x < x + w && it.x + swap.W > x && it.y < y + h && it.y + swap.H > y) return false;
            if (!(it.Weapon && y < Rows) && !(swap.Weapon && it.Deployed) && !HasOtherWeapon(it, swap)) return false;
            Place(swap, it.x, it.y, swap.rotated);
            Place(it, x, y, rotated);
            return true;
        }

        bool FindSpace(Item it, Item ignore = null)
        {
            // Prioritize the active grid in either orientation before trying storage.
            for (int zone = 0; zone < 2; zone++)
                for (int turn = 0; turn < (it.Length == 1 ? 1 : 2); turn++)
                    for (int y = zone == 0 ? 0 : Rows; y < (zone == 0 ? Rows : Rows + StorageRows); y++)
                        for (int x = 0; x < Columns; x++)
                            if (Fits(it, x, y, turn != 0, ignore))
                            {
                                Place(it, x, y, turn != 0);
                                return true;
                            }
            return false;
        }

        public bool Grant(int kind, int paid = 0)
        {
            if ((uint)kind >= Names.Length || paid < 0) return false;
            var it = new Item { kind = kind, paid = paid };
            if (!FindSpace(it)) return false;
            items.Add(it);
            return true;
        }

        public bool Buy(int index)
        {
            if ((uint)index >= offers.Length) return false;
            int kind = offers[index];
            if ((uint)kind >= Prices.Length || gold < Prices[kind] || !Grant(kind, Prices[kind])) return false;
            gold -= Prices[kind];
            offers[index] = -1;
            locked[index] = false;
            return true;
        }

        public int SellPrice(Item it) => it == null ? 0 : it.paid * 3 / 5;
        public bool Sell(Item it)
        {
            if (it == null || !items.Contains(it) || (it.Weapon && it.Deployed && !HasOtherWeapon(it))) return false;
            gold += SellPrice(it);
            items.Remove(it);
            return true;
        }

        int Roll(int min, int count)
        {
            rollSeed = unchecked(rollSeed * 1664525 + 1013904223);
            return min + (int)(((uint)rollSeed >> 8) % (uint)count);
        }

        public bool Refresh(bool free)
        {
            if (!free && gold < RefreshCost) return false;
            bool changed = false;
            for (int i = 0; i < offers.Length; i++)
            {
                if (locked[i] && offers[i] >= 0) continue;
                int next;
                // Keep a weapon and a jewel in circulation, with two flexible slots.
                if (i == 0) next = Roll(0, 4);
                else if (i == 1) next = Roll(10, 9);
                else if (i == 2) next = Roll(0, 2) == 0 ? Roll(4, 6) : Roll(19, 3);
                else next = Roll(0, Names.Length);
                if (next == offers[i]) next = i == 0 ? (next + 1) % 4 :
                    i == 1 ? 10 + (next - 9) % 9 : (next + 1) % Names.Length;
                offers[i] = next;
                locked[i] = false;
                changed = true;
            }
            if (changed && !free) gold -= RefreshCost;
            return changed;
        }

        public bool Socket(Item it, int index)
        {
            if ((uint)index >= gems.Length || it == null || !IsGem(it.kind) || !items.Contains(it)) return false;
            if (gems[index].kind >= 0) return Fuse(gems[index], it);
            items.Remove(it);
            Place(it, -1, -1, false);
            gems[index] = it;
            if (!fortuneClaimed && Bond(1)) { fortuneClaimed = true; gold += 15; }
            return true;
        }

        public bool Fuse(Item target, Item material)
        {
            if (target == null || material == null || target == material || !IsGem(target.kind)
                || target.kind != material.kind || target.Level >= 5 || !items.Contains(material)
                || (!items.Contains(target) && Array.IndexOf(gems, target) < 0)) return false;
            target.exp += material.exp;
            target.paid += material.paid;
            items.Remove(material);
            return true;
        }

        public bool RemoveGem(int index)
        {
            if ((uint)index >= gems.Length || !IsGem(gems[index].kind)) return false;
            Item tool = null;
            foreach (var it in items) if (it.kind == 19) { tool = it; break; }
            // Check free space before consuming the extraction tool.
            if (tool == null || !FindSpace(gems[index])) return false;
            items.Remove(tool);
            items.Add(gems[index]);
            gems[index] = new Item();
            return true;
        }

        public int Count(int kind)
        {
            if ((uint)kind >= Names.Length) return 0;
            int n = 0;
            if (IsGem(kind))
            {
                foreach (var gem in gems) if (gem.kind == kind) n++;
            }
            else foreach (var it in items) if (it.Deployed && it.kind == kind) n++;
            return n;
        }

        public int GemLevels(int kind)
        {
            int total = 0;
            foreach (var gem in gems) if (gem.kind == kind) total += gem.Level;
            return total;
        }

        public bool Bond(int id)
        {
            switch (id)
            {
                case 1: return GemLevels(14) > 0 && GemLevels(17) > 0;
                case 2: return GemLevels(11) > 0 && GemLevels(12) > 0;
                case 3: return GemLevels(16) > 0 && GemLevels(15) > 0;
                case 4: return GemLevels(16) > 0 && GemLevels(10) > 0;
                case 5: return GemLevels(12) > 0 && GemLevels(18) > 0;
                case 6: return GemLevels(17) > 0 && GemLevels(15) > 0;
                case 7: return GemLevels(10) > 0 && GemLevels(15) > 0;
                case 8: return GemLevels(11) >= 3 && GemLevels(13) >= 2;
                case 9: return GemLevels(14) >= 3 && GemLevels(11) >= 2;
                case 13: return GemLevels(10) >= 3 && GemLevels(18) >= 2;
                default: return false;
            }
        }

        public string Bonds
        {
            get
            {
                string result = "";
                for (int i = 1; i < BondNames.Length; i++)
                    if (Bond(i)) result += (result == "" ? "" : " · ") + BondNames[i];
                return result;
            }
        }
        static readonly string[] BondNames = { "", "时间淘金者", "坚定步伐", "欲望渴求", "灵魂爬食者",
            "万象归甲", "贪心小鬼", "真实倾泻", "生生不息", "羊灵声息", "", "", "", "世界湮灭" };

        // Rotating a one-cell source turns its left-facing stars upward.
        Item Mark(Item source, int side, int offset = 0)
        {
            int x = source.x + (source.rotated ? -offset : side);
            int y = source.y + (source.rotated ? side : offset);
            return Unlocked(x, y) ? At(x, y) : null;
        }

        int Empty(int x, int y) => Unlocked(x, y) && At(x, y) == null ? 1 : 0;
        public int Stars(Item it)
        {
            if (it == null || !it.Deployed || !items.Contains(it)) return 0;
            if (it.kind == 20)
                return Math.Min(3, Empty(it.x + 1, it.y) + Empty(it.x - 1, it.y)
                    + Empty(it.x, it.y + 1) + Empty(it.x, it.y - 1));
            if (it.kind != 4 && it.kind != 5 && it.kind != 6 && it.kind != 21) return 0;
            Item first = Mark(it, -1);
            if (it.kind == 4 || it.kind == 6) return first != null && first.Weapon ? 1 : 0;
            int n = Ranged(first) ? 1 : 0;
            if (it.kind == 21)
            {
                Item second = Mark(it, -1, 1);
                if (second != first && Ranged(second)) n++;
                if (Mark(it, 1)?.Module == true) n++;
            }
            return n;
        }

        static bool Ranged(Item it) => it != null && (it.kind == 0 || it.kind == 1);
        public int Pierce(Item weapon)
        {
            if (!Ranged(weapon) || !weapon.Deployed) return 0;
            int count = 0;
            foreach (var it in items)
                if (it.Deployed && (it.kind == 5 || it.kind == 21)
                    && (Mark(it, -1) == weapon || (it.kind == 21 && Mark(it, -1, 1) == weapon))) count++;
            return count;
        }

        public float HasteFor(Item weapon)
        {
            if (weapon == null || !weapon.Weapon || !weapon.Deployed) return 0;
            float value = 0;
            foreach (var it in items)
                if (it.kind == 4 && it.Deployed && Mark(it, -1) == weapon) value += .15f;
            return value;
        }

        int StarCount(int kind)
        {
            int count = 0;
            foreach (var it in items) if (it.kind == kind && it.Deployed) count += Stars(it);
            return count;
        }

        public int Slots => Math.Min(5, 1 + Count(7) + Count(8) + Count(9));
        public int BonusHp => (int)Math.Round((120 + 15 * Count(6) + (Bond(2) ? 20 : 0))
            * (1 + .06 * GemLevels(11))) - 120;
        public int Armor => 6 * GemLevels(12) + (Bond(2) ? 6 : 0) + 2 * StarCount(20)
            + (Bond(5) ? 2 * (gems[0].Level + gems[1].Level + gems[2].Level) : 0);
        public float Dodge => .03f * GemLevels(14);
        public float Mitigation => Bond(9) ? .12f : 0f;
        public float AutoCharge => .3f * GemLevels(15) + .4f * Count(8);
        public float Haste => .04f * GemLevels(13) + .08f * Count(7);
        public float Penetration => .03f * GemLevels(10) + (Bond(7) ? .12f : 0f);
        public float Power => .10f * GemLevels(16) + .05f * (soulKills / 25) - .08f * Count(3) + Penetration;
        public float Speed => -.06f * Count(2);
        public float Leech => .04f * StarCount(6);
        public int Regen(int cards) => Bond(8) ? Math.Max(0, Math.Min(12, cards)) : 0;

        public float Magic
        {
            get
            {
                float value = .10f * Count(1) + .15f * Count(9) + .05f * GemLevels(18) + Penetration;
                if (Bond(13)) value += .06f * Math.Min(5, GemLevels(10));
                foreach (var it in items)
                    if (it.kind == 21 && it.Deployed && Mark(it, 1)?.Module == true) value += .25f;
                return value;
            }
        }

        public void GainGold(int amount)
        {
            if (amount <= 0) return;
            int percent = 100 + 6 * GemLevels(17) + (Bond(1) ? 12 : 0)
                + (Bond(6) ? Math.Min(4, gold / 50) * 5 : 0);
            int cents = amount * percent + goldRemainder;
            gold += cents / 100;
            goldRemainder = cents % 100;
        }

        public string Summary => $"槽位 {Slots}  生命 +{BonusHp}  加速 {Haste:P0}  法伤 {Magic:P0}";
    }
}
