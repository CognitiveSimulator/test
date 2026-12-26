import { Surface, reset, rnd, rgba, out } from './ink.mjs';
import { writeFileSync } from 'node:fs';

// 32 columns x 20 rows of 64x64 cells = 2048x1280 (WebGL & mobile safe, <= 2048)
// 4 banks of 20 logical rows (0..79), 8 frames each:
//   Bank 0 (0..19):  Front actors, items, classic VFX, portal, shadows
//   Bank 1 (20..39): Glint, Front HitFlash (21..28), EnragedFront/SummonPortal/GoldPet (29..31), Skill VFX (32..39)
//   Bank 2 (40..59): Side actors (40..47), Back actors (48..55), EnragedSide/Back (56..57), GoldPetSide/Back (58..59)
//   Bank 3 (60..79): Side HitFlash (60..67), Back HitFlash (68..75)
const CELL = 64, COLS = 32, ROWS = 20;
const S = new Surface(CELL * COLS, CELL * ROWS);
const TAU = Math.PI * 2, P = Math.PI;

function cell(row, frame) {
    const bank = Math.floor(row / 20);
    const cx = (bank * 8 + frame) * CELL;
    const cy = (row % 20) * CELL;
    return [cx, cy];
}
function center(row, frame, ox = 0, oy = 0) {
    const [cx, cy] = cell(row, frame);
    S.at(cx + CELL / 2 + ox, cy + CELL / 2 + oy);
    return [cx, cy];
}

// =========================================================================
// HERO SPRITES (28-32px tall, refined RPG pixel craft, 4 idle + 4 walk)
// =========================================================================

// Hero 0: Astra (艾拉 · 星轨编织者)
const astraHead = [
    '.........kkkkkkk..........',
    '......kkkeEeeeEekkk.......',
    '....kkeEEwEeeeEedddkk.....',
    '...keEEeeeeeddddeeeddk....',
    '..keEeeeddkgyygkddedcck...',
    '..kEeeddkgyhwwhygkddcck...',
    '.kEeedckggykEEkyggkcbbk...',
    '.kedddckkdykggkydkkcbbk...',
    '.kddcckEEdffffffdEEkbbk...',
    '..kcckEedffkffkffdekkbk...',
    '..kcckEdfFwkffkwFfdEkbk...',
    '..kcbkedffckffkcffdekbk...',
    '...kckddfFtfFFtfFffdkk....',
    '...kkccktttfffftttckk.....',
    '....kbbkkggyyyyggkkb......',
    '.....kkkkccggyycckk.......'
];
const astraBody = [
    '....kkggyydEEdyyggkk......',
    '...kggyycddEEddcyyggk.....',
    '..kccddcccyggyycccddck....',
    '..kbbcccdcyhwhycdcccbbk...',
    '..kbbccddccyggycddccbbk...',
    '...kbbcckkuuvvuukkccbk....',
    '...kbbcckgyhwwhygkccbk....',
    '..kccddcckkyggykccddcck...',
    '..kbbccddccbbbbccddccbk...',
    '..kbbccyggycbbcyggycbbk...',
    '...kkkkyyyykbbkyyyykkk....'
];

// Hero 1: Vick (维克 · 蚀毒炼金师)
const vickHead = [
    '...........kkkkk..........',
    '.........kkXXXXkk.........',
    '.......kkXXVVVVXVk........',
    '......kXXVVVxxxVVxk.......',
    '.....kXVVxxxxzxxVVxk......',
    '....kXVVxxgyyyygxxVxk.....',
    '...kVVxxgyhgggghygxVxk....',
    '..kVxkggggyyPpyyggggkVk...',
    '.kVxxggxVVxkPPkxVVxggxVk..',
    'kxxVxxzxxxxkggkxxxxzxxVxk.',
    '.kzzxxxkkkyyyyyykkkxxxzk..',
    '..kzxxkgyykkggkkyygkxxk...',
    '..kzxkgyPmPkyykPmPygkzk...',
    '..kzxkgyPwPkyykPwPygkzk...',
    '..kzxkgyjmjkDDkjmjygkzk...',
    '...kzkkyyykDCCDkyyykzk....',
    '...kkzxxkkDCBBCDkkxxzk....',
    '....kkzzxxkCBBCDkxxzk.....',
    '......kkkkkkDDkkkkkk......'
];
const vickBody = [
    '....kkggVVxXPPXxVVggkk....',
    '...kVVXXVVxXwwXxVVXXVVk...',
    '..kxxVVxxVVkPPkVVxxVVxxk..',
    '..kzzxxxxVVkggkVVxxxxzzk..',
    '..kzzxVxxkuuvvuukxxVxzzk..',
    '..kzzxVkkjPkggkjPkkVxzzk..',
    '..kzzxVkmPmkyykmPmkVxzzk..',
    '...kzzxkkjjkVVkjjkkxzzk...',
    '..kxxVVxxVVzxxzVVxxVVxxk..',
    '..kzzxxxgyygzzgyygxxxzzk..',
    '...kkkkkgyykkkkgyykkkkk...'
];

// Hero 2: Baal (巴尔 · 构装战匠)
const baalHead = [
    '......kkkkk...............',
    '....kklllllk..............',
    '...klloooollkkkkkk........',
    '..kllaaaallkDDCDDDkk......',
    '..klaaarkkDDwDCgygCDk.....',
    '...krrrkDDCBBCgyhygBBk....',
    '....kkkDCBBBBBygwgBBBBk...',
    '...kDDDCBBBBBBygggyBBBAk..',
    '...kCBBBBByyyyyyyyyBBBAk..',
    '...kCBBByggggggggggyBBAk..',
    '...kBBAAkkkkkkkkkkkkAAk...',
    '...kBAknkkOggkkggOknkAk...',
    '...kBAknkkOhhkkhhOknkAk...',
    '...kBBAAkkkgyyggkkkAABk...',
    '...kCBBBAktyyyyttkABBBAk..',
    '....kCBBBktyvvytkBBBAAk...',
    '.....kkBBBkyvvyykBBkk.....',
    '.......kkkkkggkkkkk.......'
];
const baalBody = [
    '..kkkggyykDDDDDDkyyggkkk..',
    '.kgyyDDCCkCBBBBBkCCDDyygk.',
    '.kgyCCBBBkBOOOOBkBBBCCygk.',
    '.kCCBBBBBkOghhgOkBBBBBBCk.',
    '.kAABBBBBkOghhgOkBBBBBAAk.',
    '..kAABBBBkBOOOOBkBBBBAAk..',
    '..kAABBBkkuuvvuukkBBBAAk..',
    '..kCCBBBkgyhwwhygkBBBCCk..',
    '..kAABBBkklaaaalkkBBBAAk..',
    '..kAABBBBklallalkBBBBAAk..',
    '...kkkkkkkyyyyyykkkkkkk...'
];

function drawHero(i, f) {
    const walk = f >= 4;
    const step = walk ? [0, 2, 0, -2][f % 4] : 0;
    const bob = walk ? [0, -1, 0, -1][f % 4] : [0, 0, 1, 0][f % 4];
    const sway = [0, 1, 2, 1][f % 4];
    const [cx, cy] = center(i, f);

    // Flowing cape behind hero
    const capePal = [['B0','b','c','d','e'], ['z','x','V','X','p'], ['r','a','l','o','g']][i];
    S.poly('k', -4, -3 + bob, 4, -3 + bob, 7, 10 + bob, -11 - sway, 13 + bob, -14 - sway, 7 + bob, -11, -1 + bob);
    S.poly(capePal[1], -4, -2 + bob, 3, -2 + bob, 5, 9 + bob, -10 - sway, 11 + bob, -12 - sway, 6 + bob, -9, 0 + bob);
    S.poly(capePal[2], -5, -1 + bob, 1, -1 + bob, 0, 8 + bob, -9 - sway, 10 + bob, -10 - sway, 5 + bob);
    S.path(capePal[3], -7, 1 + bob, -10 - sway, 6 + bob, -9 - sway, 10 + bob);
    S.line(-10 - sway, 11 + bob, 4, 9 + bob, capePal[4]);

    // Articulated boots (left & right stride)
    const legL = walk && f % 4 === 1 ? -1 : 0;
    const legR = walk && f % 4 === 3 ? -1 : 0;
    const bootTrim = i === 0 ? 'g' : i === 1 ? 'X' : 'O';
    const bootMid = i === 0 ? 'c' : i === 1 ? 'x' : 'B';
    S.tile(-7 + step, 10 + legL, [
        '.kkkk..',
        'k' + bootMid + bootMid + 'Bk.',
        'k' + bootTrim + bootTrim + 'Bkk',
        'kAAAABk',
        'kkkkkkk'
    ]);
    S.tile(1 - step, 10 + legR, [
        '.kkkk..',
        'k' + bootMid + bootMid + 'Bk.',
        'k' + bootTrim + bootTrim + 'Bkk',
        'kAAAABk',
        'kkkkkkk'
    ]);

    // Torso & Head with subtle bob
    S.at(cx + CELL / 2, cy + CELL / 2 + bob);
    if (i === 0) {
        // Flowing twin-tail hair behind head
        S.tile(-16 - sway, -13, [
            '....kkkk..',
            '..kkEEek..',
            '.kEeeeddk.',
            'kEeeddcck.',
            'keddccbbk.',
            '.kddcckk..',
            '..kcck....',
            '...kk.....'
        ]);
        S.tile(-13, -1, astraBody);
        S.tile(-13, -17, astraHead);
        // Ornate Starlight Longbow + glowing nocked arrow
        const draw = f % 4 === 2 ? 1 : 0;
        S.tile(7, -11, [
            '..kkk....',
            '.kgygk...',
            '..kgyyk..',
            '..Ekgyyk.',
            '..Ekggyyk',
            '..Ekkgyyk',
            '..EkEkyyk',
            'kkkkEkygk',
            'kEwEEkgyk',
            'kkkkEkygk',
            '..EkEkyyk',
            '..Ekkgyyk',
            '..Ekggyyk',
            '..Ekgyyk.',
            '.kgyyk...',
            '.kgygk...',
            '..kkk....'
        ]);
        // Glowing astral arrow
        S.line(5 - draw, -2, 18 - draw, -2, 'E');
        S.line(8 - draw, -2, 17 - draw, -2, 'w');
        S.dot(16 - draw, -3, 'e'); S.dot(16 - draw, -1, 'e');
        if (f % 2 === 0) S.star(18 - draw, -2, 2, 'e', 'w');
    } else if (i === 1) {
        S.tile(-13, -1, vickBody);
        S.tile(-13, -19, vickHead);
        // Tall Prism-Crystal Staff
        const pulse = f % 2 === 0;
        S.tile(9, -15, [
            '...kkk...',
            '..kPPPk..',
            '.kPwwwPk.',
            'kPmPwwmPk',
            'kgyPmmPyg',
            'kgkjmjkgk',
            '.kkygykk.',
            '...kyk...',
            '...kvk...',
            '...kuk...',
            '...kyk...',
            '...kvk...',
            '...kuk...',
            '...kyk...',
            '...kvk...',
            '...kuk...',
            '...kyk...',
            '...kvk...',
            '...kuk...',
            '...kyk...',
            '...kkk...'
        ]);
        if (pulse) S.star(13, -12, 2, 'p', 'w');
        else S.star(13, -12, 1, 'X', 'w');
    } else {
        S.tile(-13, -1, baalBody);
        S.tile(-13, -18, baalHead);
        // Massive Rift Greatsword angled heroically
        S.tile(7, -15, [
            '..........kk.',
            '.........kDwk',
            '........kDwDk',
            '.......kDwDCk',
            '......kDwDOCk',
            '.....kDwDOCBk',
            '....kDwDOCBk.',
            '...kDwDOCBk..',
            '..kDwDOCBk...',
            '.kDwDOCBk....',
            'kkgyDCBk.....',
            'kghygCk......',
            '.kgyyyk......',
            '..kkygyk.....',
            '...kvyk......',
            '..kvyk.......',
            '..kyk........',
            '..kk.........'
        ]);
        if (f % 4 === 1 || f % 4 === 2) S.star(17, -13, 1, 'h', 'w');
    }
}

// =========================================================================
// MONSTER SPRITES (Unmistakable silhouettes, 4 idle + 4 active animation)
// =========================================================================

// Monster 0 (Row 3): Crimson Winged Imp (绯翼魔仆) ~26x22
const impBody = [
    '....kk......kk....',
    '...kghk....khgk...',
    '...kgykk..kkygk...',
    '..kgykllllkkygk...',
    '..kkloolloollkk...',
    '.kklllaaaaaallkk..',
    '.kllaaarrrraallk..',
    '.klaakgykkygkaalk.',
    '.klaakghkkhgkaalk.',
    '.krrakkkrrkkkaark.',
    '..krakwkwwkwkark..',
    '..krraarrrraarrk..',
    '...krrllllllrrk...',
    '...kraallllaark...',
    '....krrkkkkrkk....',
    '....kk......kk....'
];

// Monster 1 (Row 4): Void Cultist Archer (幽影星射) ~24x27
const archerBody = [
    '.......kkkk.......',
    '.....kkjjjjkk.....',
    '....kjjmppmjjk....',
    '...kjjmmppmmjjk...',
    '..kjjmiiiiiimjjk..',
    '..kjmiikkkkiimjk..',
    '.kjmikkkrrkkkimjk.',
    '.kjmikXokkoXkimjk.',
    '.kjmikwhkkhwkimjk.',
    '..kjiikkkkkkiijk..',
    '..kjjmggyyggmjjk..',
    '.kjjmmgyhhygmmjjk.',
    '.kjiimjjggjjmiijk.',
    '.kjiimjjyyjjmiijk.',
    '.kjjmmjiyyijmmjjk.',
    '.kjiijjmggmjjjiik.',
    '..kjiijjmmjjiijk..',
    '..kiikjjiijjkiik..',
    '..kk..kjiijk..kk..',
    '......kk..kk......'
];

// Monster 2 (Row 5): Obsidian Armored Juggernaut (黑曜重甲卫) ~34x32
const bruteBody = [
    '...kk................kk...',
    '..kghk....kkkkkk....khgk..',
    '..kgykk.kkDDCDDDkk.kkygk..',
    '...kgykkDCBBBBBBCDkkygk...',
    '...kkgyCBBByggyBBBCygkk...',
    '....kCCBBBygwwgyBBBCCk....',
    '....kCBBAAkkkkkkAABBCk....',
    '....kBAkllOkkkkOllkABk....',
    '....kBAklOhykkhyOlkABk....',
    '....kCBAAkkkggkkkAABCk....',
    '..kkkggyykCCCCCCkyyggkkk..',
    '.kgyyDDCCkCBBBBBkCCDDyygk.',
    'kgyCCBBBBkBBOOBBkBBBBCCygk',
    'kCCBBBBBBkBOhhOBkBBBBBBCCk',
    'kAABBBBBBkBOggOBkBBBBBBAAk',
    'kAABBBAAkkBBOOBBkkAABBBAAk',
    '.kAABBAkgyyyyyyyygkABBAAk.',
    '..kkkkkCBBBAABBBBCkkkkkk..',
    '.....kAABBBAAABBBAAk......',
    '.....kAABBk..kBBBAAk......',
    '.....kAAkk....kkAAk.......'
];

function drawMonster(i, f) {
    const a = f % 4;
    const walk = f >= 4;
    const hop = i === 1 ? [0, -1, -2, -1][a] : [0, -1, 0, 1][a];
    const [cx, cy] = center(i + 3, f);

    if (i === 0) {
        // Winged Imp: articulated flapping wings + whipping tail + clawed feet
        const wingY = [ -6, -1, 4, -2 ][a];
        const wingTip = [ -9, -2, 6, -3 ][a];
        for (const s of [-1, 1]) {
            S.poly('k', s*6, -1+hop, s*13, wingY-2+hop, s*19, wingTip+hop, s*17, wingTip+6+hop, s*13, wingY+6+hop, s*7, 4+hop);
            S.poly('r', s*7, 0+hop, s*13, wingY-1+hop, s*17, wingTip+1+hop, s*15, wingTip+5+hop, s*12, wingY+5+hop, s*7, 3+hop);
            S.poly('a', s*7, 0+hop, s*13, wingY+hop, s*16, wingTip+2+hop, s*12, wingY+3+hop);
            S.line(s*7, 0+hop, s*17, wingTip+1+hop, 'l');
        }
        // Spiked demon tail
        const tailSway = [ -2, 0, 2, 0 ][a];
        S.path('k', 0, 6+hop, 4+tailSway, 10+hop, 10+tailSway, 9+hop, 13+tailSway, 6+hop);
        S.path('l', 1, 6+hop, 4+tailSway, 9+hop, 10+tailSway, 8+hop);
        S.dot(13+tailSway, 6+hop, 'g');
        // Clawed feet
        const stride = walk ? [1, -1, 1, -1][a] : 0;
        S.tile(-6 + stride, 7, ['kkkk', 'krak', 'kkkk']);
        S.tile(2 - stride, 7, ['kkkk', 'krak', 'kkkk']);
        // Body
        S.at(cx + CELL / 2, cy + CELL / 2 + hop);
        S.tile(-9, -9, impBody);
    } else if (i === 1) {
        // Floating Void Cultist Archer with arcane crescent bow & magic orbs
        S.at(cx + CELL / 2, cy + CELL / 2 + hop);
        // Trailing shadow wisp below robe
        S.disc(0, 10, 5, 2, '143d3388');
        S.tile(-9, -11, archerBody);
        // Arcane Void Shortbow with glowing violet-crimson arrow
        S.tile(7, -8, [
            '..kk...',
            '.kXXk..',
            '..kVXk.',
            '..okVXk',
            '.kloVXk',
            'kwolVXk',
            '.kloVXk',
            '..okVXk',
            '..kVXk.',
            '.kXXk..',
            '..kk...'
        ]);
        if (a % 2 === 0) S.star(12, -3, 1, 'o', 'w');
    } else {
        // Obsidian Armored Juggernaut with stomping legs & heavy runed battle-axe
        const stompL = walk && a === 1 ? -2 : 0;
        const stompR = walk && a === 3 ? -2 : 0;
        const bob = walk ? [0, -1, 0, -1][a] : [0, 0, 1, 0][a];
        S.tile(-9, 10 + stompL, ['kkkkkk', 'kCBBBk', 'kgyygk', 'kAAAAk', 'kkkkkk']);
        S.tile(3, 10 + stompR, ['kkkkkk', 'kCBBBk', 'kgyygk', 'kAAAAk', 'kkkkkk']);
        S.at(cx + CELL / 2, cy + CELL / 2 + bob);
        S.tile(-13, -11, bruteBody);
        // Massive Runed War-Cleaver / Battle-Axe on left side
        const axeBob = [0, -1, 0, 1][a];
        S.tile(-21, -12 + axeBob, [
            '...kkkk...',
            '..kDwDCk..',
            '.kDwDCBBk.',
            'kDwDOCBBk.',
            'kDwDOhCBk.',
            'kDwDOCBBk.',
            '.kDwDCBBk.',
            '..kDDCBBk.',
            '...kkkgyk.',
            '.....kvyk.',
            '.....kuk..',
            '.....kvyk.',
            '.....kuk..',
            '.....kvyk.',
            '.....kuk..',
            '.....kgyk.',
            '.....kkk..'
        ]);
    }
}

// =========================================================================
// BOSS SPRITE (Row 6: Abyssal Star-Warden ~56x58 inside 64x64 cell!)
// =========================================================================
function drawBoss(f) {
    const a = f % 4;
    const hover = [0, -2, -1, 1][a];
    const [cx, cy] = center(6, f, 0, hover);

    // Floating Celestial Halo Ring behind crown
    S.arc(0, -15, 19, 7, '63318fcc');
    S.arc(0, -15, 17, 6, 'ffd966cc');
    for (let n = 0; n < 4; n++) {
        const ang = n * P / 2 + f * P / 4;
        S.star(Math.cos(ang) * 18, -15 + Math.sin(ang) * 6, 1, 'X', 'w');
    }

    // Sweeping Royal Tattered Void-Cloak & Wing-Blades
    for (const j of [-1, 1]) {
        const flutter = (a % 2) * j;
        S.poly('k', 0, -6, 15*j, -4, 24*j, 21, 17*j, 17, 13*j, 22, 8*j, 17, 4*j, 24, 0, 21);
        S.poly('z', 0, -5, 14*j, -3, 21*j, 19, 15*j, 15, 11*j, 19, 7*j, 14, 3*j, 21, 0, 18);
        S.poly('x', 3*j, 2, 13*j, 0, 16*j, 13, 8*j, 9, 5*j, 16);
        S.line(14*j, -2, 21*j, 18, 'V');
        // Sweeping Gold-Obsidian Wing Blades
        S.poly('k', 8*j, -8, 19*j, -16+flutter, 27*j, -24+flutter, 25*j, -13+flutter, 18*j, -5, 9*j, 1);
        S.poly('y', 9*j, -8, 19*j, -15+flutter, 25*j, -21+flutter, 23*j, -13+flutter, 17*j, -7, 9*j, -2);
        S.path('h', 10*j, -8, 19*j, -15+flutter, 24*j, -20+flutter);
    }

    // Sculpted Crowned Sovereign Head
    S.tile(-12, -28, [
        '...........kk...........',
        '..........kgwk..........',
        '....kk...kghhgk...kk....',
        '...kgyk.kgyggygk.kgyk...',
        '...kghgkgykXXkygkghgk...',
        '....kgghyxwwwwxyhggk....',
        '....kyyvvkXXXXkvvyyk....',
        '...kBCCCCBggggBCCCCBk...',
        '...kCBBBByyyyyyBBBBBk...',
        '...kBBAAkkkggkkkAABBk...',
        '...kBAkrrOkyykOrrkABk...',
        '...kBAkrXOkyykOXrkABk...',
        '...kBAkrrwkyykwrrkABk...',
        '....kBCrrkkyykkrrCBk....',
        '.....kBBBgXXXXgBBBk.....',
        '......kByyggggyyBk......',
        '.......kkgyyyygkk.......',
        '.........kkkkkk.........'
    ]);

    // Armored Torso with Pulsing Cosmic Core Reactor
    S.tile(-12, -10, [
        '.kkkk...kkkkkkkk...kkkk.',
        'kDDCCkkkyyyyyyyykkkCCDDk',
        'kCCCBBByggXXXXggyBBBCCCk',
        'kBAABkgyVXXwwXXVygkBAABk',
        '.kABAkgyXwwwwwwXygkABAk.',
        '..kkABkyVXwwwwXVykBAkk..',
        '....kBAkyVVXXVVykABk....',
        '.....kCBkyggggykBCk.....',
        '.....kABByyyyyyBBAk.....',
        '......kyyyggggyyyk......',
        '......kvvvggggvvvk......',
        '.....kBBBByyyyBBBBk.....',
        '.....kBAAgyyyygAABk.....',
        '....kBAAgyXXXXygAABk....',
        '....kAAgykXXXXkygAAk....',
        '....kAgykkXwwXkkgyAk....',
        '....kgykk.kXXk.kkygk....',
        '....kyk....kk....kyk....',
        '....kk............kk....'
    ]);

    // Twin Floating Gauntleted Claws crackling with Starfire
    for (const j of [-1, 1]) {
        const x = j < 0 ? -29 : 17;
        const gy = -8 + j * [0, 2, 0, -2][a];
        S.tile(x, gy, [
            '.....kk.....',
            '...kkgykk...',
            '..kDgBBgyk..',
            '.kDCBgyBBBk.',
            'kCCBgXwwygAk',
            'kBABygXXBAAk',
            '.kBAAAABBBk.',
            '..kgyyyyyk..',
            '.kCCBBCBBCk.',
            '.kBBAABAABk.',
            '.kBAk.k.kABk',
            '.kkk..k..kkk'
        ]);
        S.star(j * 23, gy + 5, a % 2 === 0 ? 2 : 1, 'X', 'w');
    }
    if (a % 2 === 0) S.star(0, -6, 3, 'X', 'w');
}

// =========================================================================
// PETS & PROJECTILES (Rows 7..11)
// =========================================================================
function drawItems(f) {
    const k = f % 4, t = [0, 1, 0, -1][k];

    // Row 7: Emerald Star-Owl / Spirit Familiar (~22x20)
    center(7, f);
    const flap = [-3, 0, 3, 0][k];
    for (const j of [-1, 1]) {
        S.poly('k', j*4, -1, j*11, -5+flap, j*13, -1+flap, j*10, 3+flap, j*4, 3);
        S.poly('j', j*4, 0, j*10, -4+flap, j*12, -1+flap, j*9, 2+flap, j*4, 2);
        S.line(j*5, -1, j*11, -3+flap, 'p');
        S.dot(j*11, -1+flap, 'P');
    }
    S.tile(-5, -7, [
        '....kkk....',
        '...kgygk...',
        '..kgpmpgk..',
        '.kgpmPmpgk.',
        'kgpmwkwmpgk',
        'kgyPmkmpYgk'.replace('Y','y'),
        '.kgpmpmpgk.',
        '..kgpmpgk..',
        '...kgygk...',
        '....kyk....',
        '.....k.....'
    ]);
    if (k % 2 === 0) S.star(0, -9, 1, 'P', 'w');

    // Row 8: Starlight Piercing Arrow (vivid glowing bolt)
    center(8, f);
    S.box(-18, -2, 26, 5, '4ca3e866');
    S.box(-14, -1, 22, 3, '8fe2ffbb');
    S.line(-11, 0, 10, 0, 'w');
    S.tile(4, -5, [
        '...e.....',
        '...ee....',
        '..eEee...',
        '.eEwEee..',
        'eeEwwwEee',
        'wwwwwwwww',
        'eeEwwwEee',
        '.eEwEee..',
        '..eEee...',
        '...ee....',
        '...e.....'
    ]);

    // Row 9: Arcane Prism Orb (bright glowing emerald-violet projectile)
    center(9, f);
    S.disc(0, 0, 9 + (k % 2), 9 + (k % 2), 'a05cd644');
    S.disc(0, 0, 7, 7, '63318faa');
    S.disc(0, 0, 5, 5, 'V');
    S.disc(0, 0, 3, 3, 'X');
    S.star(0, 0, 3, 'w', 'w');

    // Row 10: Enemy Hazard Orb (high-visibility crisp crimson danger bullet - L2!)
    center(10, f);
    S.disc(0, 0, 8 + (k % 2), 8 + (k % 2), 'e03c5255');
    S.disc(0, 0, 6, 6, 'k');
    S.disc(0, 0, 5, 5, 'l');
    S.disc(0, 0, 3, 3, 'o');
    S.disc(0, 0, 1, 1, 'h');

    // Row 11: Gleaming Gold Coin
    center(11, f);
    const cw = [5, 4, 2, 4][k];
    S.disc(0, 0, cw + 1, 7, 'k');
    S.disc(0, 0, cw, 6, 'v');
    S.disc(0, -1, Math.max(1, cw - 1), 5, 'y');
    if (cw >= 3) { S.line(0, -4, 0, 2, 'h'); S.box(-1, -2, 3, 2, 'g'); }
    else S.line(0, -4, 0, 3, 'h');
}

// =========================================================================
// HIGH-IMPACT PIXEL VFX (64x64 cells, 8 frames each!)
// Pure restricted-palette color-ramp pixel art (zero blurry alpha haze!):
//   F0..F2: incandescent white/gold/cyan core burst (fast attack)
//   F3..F4: saturated signature palette body + dark sel-out edge
//   F5..F7: deterministic pixel dither erosion into sharp sparks
// Rows 12..18 (classic upgraded) + Rows 32..39 (8 signature skill VFX)
// =========================================================================
function ditherSkip(x, y, f, startF = 5) {
    if (f < startF) return false;
    const m = f === startF ? 4 : f === startF + 1 ? 2 : 3;
    const h = (((x * 73856093) ^ (y * 19349663) ^ (f * 83492791)) >>> 0) % m;
    return f >= startF + 2 ? h !== 0 : h === 0;
}

function drawPixelRing(cx, cy, rOuter, rInner, f, ramp, opts = {}) {
    const { squashY = 1, spikeAmp = 0, spikeFreq = 8, startDither = 5, outlineCol = null } = opts;
    const minX = Math.max(-31, Math.floor(-rOuter - spikeAmp - 2));
    const maxX = Math.min(31, Math.ceil(rOuter + spikeAmp + 2));
    const minY = Math.max(-31, Math.floor((-rOuter - spikeAmp) * squashY - 2));
    const maxY = Math.min(31, Math.ceil((rOuter + spikeAmp) * squashY + 2));
    for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
            const dx = x - cx, dy = (y - cy) / squashY;
            const d = Math.hypot(dx, dy);
            const ang = Math.atan2(dy, dx);
            const spike = spikeAmp > 0 ? Math.sin(ang * spikeFreq + f * 0.55) * spikeAmp : 0;
            const dd = d - spike;
            if (dd < rInner || dd > rOuter) continue;
            if (ditherSkip(x, y, f, startDither)) continue;
            const ratio = (dd - rInner) / Math.max(0.5, rOuter - rInner);
            let col;
            if (f <= 1) col = ratio > 0.45 ? ramp[0] : ramp[1];
            else if (f === 2) col = ratio > 0.62 ? ramp[0] : ratio > 0.28 ? ramp[1] : ramp[2];
            else if (f === 3) col = ratio > 0.58 ? ramp[1] : ratio > 0.24 ? ramp[2] : ramp[3];
            else if (f === 4) col = ratio > 0.52 ? ramp[2] : ramp[3];
            else col = ratio > 0.48 ? ramp[3] : ramp[4];
            if (outlineCol && f <= 4 && (rOuter - dd < 1.05)) col = outlineCol;
            S.dot(x, y, col);
        }
    }
}

function drawEffects(f) {
    const t = f / 7;
    const easeOut = 1 - (1 - t) * (1 - t);
    reset(816 + f * 31);

    // Row 12: Crisp Solar-Ember Star Burst (palette ramp: w -> h -> g -> O -> l -> r)
    center(12, f);
    if (f === 0) {
        S.disc(0, 0, 8, 8, 'O');
        S.disc(0, 0, 6, 6, 'g');
        S.disc(0, 0, 4, 4, 'h');
        S.disc(0, 0, 2, 2, 'w');
    } else {
        const rOut = 9 + Math.round(19 * easeOut);
        const thick = f <= 2 ? 6 : Math.max(2, 7 - f);
        drawPixelRing(0, 0, rOut, Math.max(1, rOut - thick), f, ['w', 'h', 'g', 'O', 'l'], {
            spikeAmp: f <= 3 ? 2.4 : 1.1, spikeFreq: 8, startDither: 5, outlineCol: 'r'
        });
        if (f <= 2) {
            S.star(0, 0, 7 - f * 2, 'h', 'w');
        }
        for (let i = 0; i < 8; i++) {
            const ang = i * TAU / 8 + (i % 2) * 0.18;
            const d = Math.min(29, rOut + 2);
            const px = Math.round(Math.cos(ang) * d), py = Math.round(Math.sin(ang) * d);
            if (f <= 5) S.star(px, py, f <= 3 ? 2 : 1, f <= 2 ? 'g' : 'O', f <= 3 ? 'w' : 'h');
        }
    }

    // Row 13: Tapered Razor Star-Slash (direct pixel_vfx_lab craft: w -> h -> g -> e -> d -> b)
    center(13, f);
    if (f === 0) {
        S.star(0, -14, 4, 'g', 'w');
        S.star(0, -14, 2, 'h', 'w');
    } else {
        const startAng = -1.55 + (f - 1) * 0.30;
        const endAng = Math.min(1.55, -0.05 + f * 0.42);
        const outerR = 27 + (f === 2 ? 2 : 0);
        const thick = f === 1 ? 10 : f === 2 ? 9 : Math.max(2, 9 - f);
        for (let y = -31; y <= 31; y++) {
            for (let x = -31; x <= 31; x++) {
                const dx = x * 0.92, dy = y * 1.08;
                const d = Math.hypot(dx, dy);
                const ang = Math.atan2(dy, dx);
                if (ang < startAng || ang > endAng) continue;
                const u = (ang - startAng) / Math.max(0.01, endAng - startAng);
                const localW = thick * (0.22 + 0.78 * Math.pow(u, 0.65));
                const innerR = outerR - localW;
                if (d < innerR || d > outerR) continue;
                if (ditherSkip(x, y, f, 5)) continue;
                const edgeRatio = (d - innerR) / Math.max(0.5, localW);
                let col;
                if (f === 1) col = edgeRatio > 0.52 ? 'w' : edgeRatio > 0.25 ? 'h' : 'g';
                else if (f === 2) col = edgeRatio > 0.64 ? 'w' : edgeRatio > 0.38 ? 'h' : edgeRatio > 0.16 ? 'g' : 'e';
                else if (f === 3) col = edgeRatio > 0.60 ? 'h' : edgeRatio > 0.30 ? 'e' : 'd';
                else if (f === 4) col = edgeRatio > 0.50 ? 'e' : edgeRatio > 0.22 ? 'd' : 'c';
                else col = edgeRatio > 0.45 ? 'd' : 'b';
                if (f <= 3 && outerR - d < 1.0 && u > 0.35) col = 'w';
                S.dot(x, y, col);
            }
        }
        if (f <= 4) {
            const tx = Math.round(Math.cos(endAng) * outerR / 0.92);
            const ty = Math.round(Math.sin(endAng) * outerR / 1.08);
            S.star(tx, ty, f <= 2 ? 4 : 2, f <= 2 ? 'h' : 'e', 'w');
        }
    }

    // Row 14: Danger Warning Circle (L4 crisp hard-edge crimson telegraph with dark outline)
    center(14, f);
    S.disc(0, 0, 29, 29, '4a142644');
    S.arc(0, 0, 30, 30, 'k');
    S.arc(0, 0, 29, 29, 'l');
    S.arc(0, 0, 28, 28, 'l');
    S.arc(0, 0, 27, 27, 'o');
    S.arc(0, 0, 26, 26, 'k');
    for (let j = 0; j < 12; j++) {
        const a0 = j * P / 6 + f * 0.14;
        S.arc(0, 0, 22, 22, j % 2 === 0 ? 'g' : 'o', a0, a0 + 0.26);
    }
    S.box(-3, -11, 6, 15, 'k');
    S.box(-2, -10, 4, 13, 'h');
    S.box(-1, -9, 2, 11, 'w');
    S.box(-3, 5, 6, 6, 'k');
    S.box(-2, 6, 4, 4, 'g');
    S.box(-1, 7, 2, 2, 'w');

    // Row 16: Bright Hard-Edge Pixel Star-Sparks (white core -> gold/cyan flare)
    center(16, f);
    if (f <= 2) S.star(0, 0, 6 - f * 2, 'h', 'w');
    for (let j = 0; j < 8; j++) {
        const b = (j + 0.17) * TAU / 8;
        const d = (6 + 20 * easeOut) * (j % 2 === 1 ? 0.66 : 0.94);
        const sx = Math.round(Math.cos(b) * d), sy = Math.round(Math.sin(b) * d);
        if (f <= 6) {
            const cOut = f <= 2 ? 'h' : f <= 4 ? (j % 2 === 0 ? 'g' : 'e') : (j % 2 === 0 ? 'O' : 'd');
            S.star(sx, sy, f <= 3 ? 2 : 1, cOut, f <= 4 ? 'w' : 'h');
        }
    }

    // Row 17 (Emerald Portal) & Row 30 (Crimson-Gold Boss Summon Portal)
    for (const [pRow, warm] of [[17, false], [30, true]]) {
        center(pRow, f);
        S.disc(0, 0, 28, 28, warm ? 'f7a6412a' : '38b87c28');
        S.disc(0, 0, 22, 26, warm ? 'e03c5255' : '38b87c55');
        for (let j = 0; j < 3; j++) {
            const b = TAU * j / 3 + f * P / 4;
            S.arc(0, -2, 20, 24, warm ? 'l' : 'm', b, b + 1.8);
            S.arc(0, -2, 18, 22, warm ? 'g' : 'p', b, b + 1.4);
            S.arc(0, -2, 14, 17, warm ? 'h' : 'e', b - .2, b + 1.3);
        }
        const pbob = [0, 0, -1, -2, -2, -1, 0, 0][f];
        const c1 = warm ? 'g' : 'p', c2 = warm ? 'l' : 'm', c3 = warm ? 'O' : 'e';
        S.tile(-5, -10 + pbob, [
            '.....h.....',
            `....${c1}h${c1}....`,
            `....${c1}w${c1}....`,
            `...${c1}${c2}w${c2}${c1}...`,
            `..${c1}${c2}${c2}w${c2}${c2}${c1}..`,
            `.${c1}${c2}${c1}${c3}w${c3}${c1}${c2}${c1}.`,
            `${c1}${c2}${c1}wwwww${c1}${c2}${c1}`,
            `.${c1}${c2}${c1}${c3}w${c3}${c1}${c2}${c1}.`,
            `..${c1}${c2}${c2}w${c2}${c2}${c1}..`,
            `...${c1}${c2}w${c2}${c1}...`,
            `....${c1}w${c1}....`,
            `....${c1}h${c1}....`,
            '.....h.....'
        ]);
        for (let j = 0; j < 4; j++) S.box(j * 9 - 14, 14 - ((f * 4 + j * 7) % 28), 2, 3, 'h');
    }

    // Row 18: Pedestal (ornate star-gate base)
    center(18, f);
    const pc = ['B', 'p', 'g', 'l'][f % 4];
    S.disc(0, 6, 28, 17, 'q');
    S.disc(0, 2, 28, 17, 'A');
    S.arc(0, 2, 28, 17, 'B');
    S.arc(0, 2, 24, 14, pc);
    S.disc(0, 2, 19, 11, 'b');
    S.arc(0, 2, 18, 10, 'A');
    for (let j = 0; j < 8; j++) {
        const x = Math.cos(j * P / 4), y = Math.sin(j * P / 4);
        S.line(21 * x, 2 + 12 * y, 27 * x, 2 + 16 * y, pc);
    }
    S.path('B', -15, 2, -4, 0, 0, -7, 4, 0, 15, 2, 4, 5, 0, 11, -4, 5, -15, 2);

    // Row 19: Shadows (0: standard, 1: boss, 2: brute/hero)
    center(19, f);
    if (f === 1) S.disc(0, 0, 24, 8, '100c1aa6');
    else if (f === 2) S.disc(0, 0, 14, 5, '100c1a9c');
    else S.disc(0, 0, 11, 4, '100c1a96');

    // Row 20: Ambient Glints
    center(20, f);
    S.star(0, 0, Math.min(3, (f % 3) + 1), 'g', 'h');

    // =========================================================================
    // 8 SIGNATURE SKILL VFX ROWS (32..39) — PURE HARD-EDGE PALETTE COLOR-RAMP PIXEL ART
    // =========================================================================

    // Row 32: Shockwave — Corona Nova (w -> h -> g -> O -> l -> r, spiky double ring!)
    center(32, f);
    if (f === 0) {
        S.disc(0, 0, 9, 9, 'k');
        S.disc(0, 0, 8, 8, 'O');
        S.disc(0, 0, 6, 6, 'g');
        S.disc(0, 0, 4, 4, 'h');
        S.disc(0, 0, 2, 2, 'w');
    } else {
        const rOuter = 9 + Math.round(20 * easeOut);
        const wOuter = f <= 2 ? 7 : Math.max(2, 8 - f);
        drawPixelRing(0, 0, rOuter, Math.max(2, rOuter - wOuter), f, ['w', 'h', 'g', 'O', 'l'], {
            spikeAmp: f <= 3 ? 2.6 : 1.3, spikeFreq: 8, startDither: 5, outlineCol: 'r'
        });
        if (f >= 2 && f <= 5) {
            const rInner = Math.round(rOuter * 0.56);
            drawPixelRing(0, 0, rInner, Math.max(1, rInner - 2), f, ['h', 'g', 'O', 'l', 'r'], {
                spikeAmp: 0, startDither: 4
            });
        }
        for (let i = 0; i < 8; i++) {
            const ang = i * TAU / 8 + f * 0.08;
            const d = Math.min(30, rOuter + 2);
            if (f <= 5) S.star(Math.cos(ang) * d, Math.sin(ang) * d, f <= 2 ? 2 : 1, f <= 3 ? 'g' : 'O', 'w');
        }
    }

    // Row 33: ShieldDome — Crisp Hollow Star-Aegis Hex Barrier (w -> E -> e -> d -> c -> B0)
    center(33, f);
    const sdR = Math.round(14 + 15 * Math.min(1, t * 1.45));
    drawPixelRing(0, 0, sdR, Math.max(2, sdR - (f <= 2 ? 4 : 3)), f, ['w', 'E', 'e', 'd', 'c'], {
        startDither: 5, outlineCol: 'B0'
    });
    const hexRot = f * 0.16;
    const hexPts = [];
    for (let i = 0; i < 6; i++) {
        const a = hexRot + i * TAU / 6;
        hexPts.push(Math.round(Math.cos(a) * (sdR - 3)), Math.round(Math.sin(a) * (sdR - 3)));
    }
    if (f <= 6) {
        const hexCol = f <= 1 ? 'w' : f <= 3 ? 'e' : f <= 5 ? 'd' : 'c';
        S.path(hexCol, ...hexPts, hexPts[0], hexPts[1]);
    }
    for (let i = 0; i < 6; i++) {
        const a = hexRot + i * TAU / 6;
        const vx = Math.round(Math.cos(a) * sdR), vy = Math.round(Math.sin(a) * sdR);
        if (f <= 5) S.star(vx, vy, f <= 2 ? 3 : 2, f <= 2 ? 'g' : 'e', 'w');
        else if (i % 2 === (f % 2)) S.star(vx, vy, 1, 'd', 'E');
    }

    // Row 34: HealPillar — Emerald Sanctuary Ring + Hard-Edge Dithered Light Ribbons + Rising '+'
    center(34, f);
    const hr = Math.round(12 + 16 * easeOut);
    drawPixelRing(0, 15, hr, Math.max(2, hr - (f <= 3 ? 4 : 3)), f, ['w', 'P', 'p', 'm', 'j'], {
        squashY: 0.44, startDither: 5, outlineCol: 'i'
    });
    const colW = [3, 9, 11, 9, 7, 5, 3, 0][f];
    if (colW > 0) {
        const half = Math.floor(colW / 2);
        for (let y = -28; y <= 15; y++) {
            for (let dx = -half; dx <= half; dx++) {
                const edge = Math.abs(dx) / Math.max(1, half);
                // Keep vertical beam airy with crisp pixel striping so hero remains readable
                if ((y + Math.abs(dx) + f) % 2 === 0 && edge > 0.35) continue;
                if (y < -14 && ((y * 3 + dx * 5 + f) % 2 === 0)) continue;
                if (ditherSkip(dx, y, f, 5)) continue;
                const col = edge < 0.28 ? 'w' : edge < 0.62 ? 'P' : edge < 0.85 ? 'p' : 'm';
                S.dot(dx, y, col);
            }
        }
    }
    for (let i = 0; i < 6; i++) {
        const px = Math.round(Math.sin(i * 2.1 + f * 0.35) * (halfOr(colW) + 9));
        const py = 14 - ((f * 7 + i * 9) % 40);
        const cCross = f <= 3 ? 'w' : 'P';
        S.box(px - 2, py, 5, 1, 'j'); S.box(px, py - 2, 1, 5, 'j');
        S.box(px - 1, py, 3, 1, cCross); S.box(px, py - 1, 1, 3, cCross);
        S.dot(px, py, 'w');
    }

    // Row 35: ClawCross — Vicious Triple Crimson Rend + White-Hot X-Impact (w -> o -> l -> a -> r)
    center(35, f);
    const span = Math.round(12 + 16 * Math.min(1, t * 1.7));
    const clawThick = f <= 1 ? 5 : f === 2 ? 4 : f <= 4 ? 3 : 2;
    const drawClaw = (x1, y1, x2, y2) => {
        const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) * 2;
        for (let s = 0; s <= steps; s++) {
            const u = s / Math.max(1, steps);
            const cx = x1 + (x2 - x1) * u;
            const cy = y1 + (y2 - y1) * u + Math.sin(u * P) * -4;
            const taper = Math.sin(u * P);
            const rad = Math.max(0.6, clawThick * 0.55 * taper);
            const ir = Math.ceil(rad);
            for (let oy = -ir; oy <= ir; oy++) {
                for (let ox = -ir; ox <= ir; ox++) {
                    const dd = Math.hypot(ox, oy);
                    if (dd > rad + 0.35) continue;
                    const px = Math.round(cx + ox), py = Math.round(cy + oy);
                    if (ditherSkip(px, py, f, 5)) continue;
                    const core = dd / Math.max(0.5, rad);
                    let col;
                    if (f <= 1) col = core < 0.5 ? 'w' : core < 0.85 ? 'h' : 'o';
                    else if (f === 2) col = core < 0.42 ? 'w' : core < 0.78 ? 'o' : 'l';
                    else if (f === 3) col = core < 0.35 ? 'h' : core < 0.72 ? 'l' : 'a';
                    else if (f === 4) col = core < 0.55 ? 'l' : 'a';
                    else col = core < 0.5 ? 'a' : 'r';
                    S.dot(px, py, col);
                }
            }
        }
    };
    drawClaw(-span, -span + 5, span, span - 5);
    drawClaw(-span, span - 5, span, -span + 5);
    if (f >= 1 && f <= 4) drawClaw(-span - 2, 0, span + 2, 0);
    if (f <= 3) S.star(0, 0, 7 - f * 2, f <= 1 ? 'h' : 'o', 'w');
    for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6 + 0.35;
        const d = 10 + 18 * t;
        if (f <= 5) S.star(Math.cos(a) * d, Math.sin(a) * d, f <= 2 ? 2 : 1, 'l', 'h');
    }

    // Row 36: SummonCircle — Direct pixel_vfx_lab Spirit-Rune Ellipse + Rising Pillar (w -> P -> p -> m -> j)
    center(36, f);
    const sr = Math.round(14 + 14 * easeOut);
    drawPixelRing(0, 10, sr, Math.max(2, sr - (f <= 3 ? 4 : 3)), f, ['w', 'P', 'p', 'm', 'j'], {
        squashY: 0.52, startDither: 5, outlineCol: 'i'
    });
    drawPixelRing(0, 10, Math.round(sr * 0.62), Math.max(1, Math.round(sr * 0.62) - 2), f, ['P', 'p', 'm', 'j', 'i'], {
        squashY: 0.52, startDither: 4
    });
    const rot = f * 0.24;
    for (let k = 0; k < 4; k++) {
        const a = k * P / 2 + rot;
        const nx = Math.round(Math.cos(a) * sr * 0.88);
        const ny = 10 + Math.round(Math.sin(a) * sr * 0.52 * 0.88);
        if (f <= 5) S.star(nx, ny, f <= 2 ? 2 : 1, 'p', 'w');
    }
    const scW = [2, 10, 12, 10, 6, 4, 2, 0][f];
    if (scW > 0) {
        const half = Math.floor(scW / 2);
        for (let y = -28; y <= 11; y++) {
            for (let dx = -half; dx <= half; dx++) {
                if (y < -18 && ((y + dx + f) % 2 === 0)) continue;
                const edge = Math.abs(dx) / Math.max(1, half);
                if (edge > 0.55 && (y + dx + f) % 2 === 0) continue;
                S.dot(dx, y, edge < 0.35 ? 'w' : edge < 0.72 ? 'P' : 'm');
            }
        }
    }

    // Row 37: StarLance — Celestial Sky-Lance Strike + Hard-Edge Cross Flare + Impact Ring (w -> h -> e -> d -> c)
    center(37, f);
    const lw = [3, 9, 7, 5, 3, 2, 1, 0][f];
    if (lw > 0) {
        const half = Math.floor(lw / 2);
        for (let y = -31; y <= 12; y++) {
            for (let dx = -half; dx <= half; dx++) {
                if (ditherSkip(dx, y, f, 4)) continue;
                const edge = Math.abs(dx) / Math.max(1, half);
                const col = f <= 1 ? (edge < 0.55 ? 'w' : 'h')
                    : f <= 3 ? (edge < 0.38 ? 'w' : edge < 0.72 ? 'E' : 'd')
                    : (edge < 0.5 ? 'e' : 'c');
                S.dot(dx, y, col);
            }
        }
    }
    const flare = Math.round(10 + 18 * easeOut);
    drawPixelRing(0, 12, flare, Math.max(2, flare - (f <= 2 ? 5 : 3)), f, ['w', 'h', 'E', 'd', 'c'], {
        squashY: 0.46, spikeAmp: f <= 3 ? 2.0 : 0.8, spikeFreq: 6, startDither: 5, outlineCol: 'B0'
    });
    if (f <= 5) {
        const fl = Math.min(28, flare + 3);
        const coreCol = f <= 2 ? 'w' : f <= 4 ? 'h' : 'e';
        const rimCol = f <= 2 ? 'h' : f <= 4 ? 'd' : 'c';
        S.thickLine(-fl, 10, fl, 10, f <= 2 ? 3 : 1, rimCol);
        S.line(-fl, 10, fl, 10, coreCol);
        S.thickLine(0, 10 - fl, 0, Math.min(28, 10 + Math.round(fl * 0.6)), f <= 2 ? 3 : 1, rimCol);
        S.line(0, 10 - fl, 0, Math.min(28, 10 + Math.round(fl * 0.6)), coreCol);
        if (f <= 3) S.star(0, 10, 5 - f, 'h', 'w');
    }

    // Row 38: FrostNova — Hard-Edge Glacial Star-Spikes + Crystalline Rim (w -> E -> e -> d -> c -> B0)
    center(38, f);
    const fr = Math.round(10 + 19 * easeOut);
    drawPixelRing(0, 0, fr, Math.max(2, fr - (f <= 2 ? 5 : 3)), f, ['w', 'E', 'e', 'd', 'c'], {
        spikeAmp: f <= 4 ? 2.4 : 1.0, spikeFreq: 6, startDither: 5, outlineCol: 'B0'
    });
    const fRot = f * 0.05;
    for (let i = 0; i < 6; i++) {
        const a = fRot + i * TAU / 6;
        const c = Math.cos(a), s = Math.sin(a);
        const px = -s, py = c;
        const inner = Math.round(fr * 0.28);
        const outer = Math.min(30, fr + 2);
        // Sculpted crystal spoke with dark sel-out + white spine
        if (f <= 5) {
            S.thickLine(inner * c, inner * s, outer * c, outer * s, f <= 2 ? 3 : 2, 'B0');
            S.line(inner * c, inner * s, outer * c, outer * s, f <= 2 ? 'w' : f <= 4 ? 'E' : 'd');
            const b1 = fr * 0.54, b2 = Math.min(29, fr * 0.82);
            S.line(b1 * c, b1 * s, b2 * c + px * 5, b2 * s + py * 5, f <= 3 ? 'e' : 'c');
            S.line(b1 * c, b1 * s, b2 * c - px * 5, b2 * s - py * 5, f <= 3 ? 'e' : 'c');
            S.star(outer * c, outer * s, f <= 3 ? 2 : 1, 'e', 'w');
        }
    }
    if (f <= 2) S.star(0, 0, 5 - f, 'E', 'w');

    // Row 39: GoldAura — Regal Hard-Edge Astral Gold Ring + Orbiting Diamonds (w -> h -> g -> y -> v -> u)
    center(39, f);
    const gr2 = Math.round(13 + 16 * easeOut);
    drawPixelRing(0, 0, gr2, Math.max(2, gr2 - (f <= 2 ? 5 : 3)), f, ['w', 'h', 'g', 'y', 'v'], {
        startDither: 5, outlineCol: 'u'
    });
    for (let i = 0; i < 4; i++) {
        const a = i * P / 2 + f * 0.35;
        if (f <= 5) S.arc(0, 0, Math.round(gr2 * 0.72), Math.round(gr2 * 0.72), f <= 2 ? 'h' : 'g', a, a + 0.92);
        const dx = Math.round(Math.cos(a + 0.92) * gr2 * 0.84);
        const dy = Math.round(Math.sin(a + 0.92) * gr2 * 0.84);
        if (f <= 6) S.star(dx, dy, f <= 3 ? 3 : 2, 'g', 'w');
    }
    for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6 - f * 0.25;
        if (f <= 5) S.star(Math.cos(a) * gr2, Math.sin(a) * gr2, 1, 'y', 'h');
    }
}

function halfOr(w) { return Math.floor(w / 2); }

// =========================================================================
// 4-DIRECTION SPRITES: SIDE (Facing Right, Rows 40..47) & BACK (Facing Up, Rows 48..55)
// Mirrors cleanly to Left in StageView for true 4-way RPG character & monster turning!
// =========================================================================

// ---- HERO SIDE (3/4 Profile Facing Right) ----
const astraHeadSide = [
    '......kkkkkkk.........',
    '...kkkeEeeeEekkk......',
    '..keEEwEeeeEedddk.....',
    '.keEEeeeeedddggyyk....',
    '.kEeeeddddkgyhwwhyk...',
    '.kEeedddcckgykEEkyk...',
    '..kdddccbbkkdfffffk...',
    '..kddccbbkEedffkffk...',
    '..kccbbkkEedffwkffk...',
    '...kbbk..kedffckffk...',
    '...kkk....kdfFtfFfk...',
    '..........kttfffftk...',
    '..........kggyyyygk...',
    '...........kkkggkk....'
];
const astraBodySide = [
    '...kkggyyddEEdyygk....',
    '..kggyyccddEEddcygk...',
    '..kbbccddccyggyycdk...',
    '..kbbccddccyhwwycdk...',
    '..kbbcckkuuvvuukcbk...',
    '...kbbckkgyhwwygcbk...',
    '...kccddcckkyggkcck...',
    '...kbbccddccbbccbbk...',
    '....kkkyyyykbbkyykk...'
];

const vickHeadSide = [
    '....kkkkk.............',
    '..kkXXXXkk............',
    '.kXXVVVVXVk...........',
    '..kXVVxxxVVk..........',
    '...kVVxxxxVVkk........',
    '...kVVxxgyyyygk.......',
    '..kVVxgyhgggghyk......',
    '.kVxxggggyyPpyggk.....',
    'kxxVxxzxxxxkkggyk.....',
    '.kzzxxxkkkyyyyyyk.....',
    '..kzzxkgyykkPmPygk....',
    '...kzxkgyykkPwPygkk...',
    '...kzxkgyykkjmjyDCCk..',
    '....kzkkyyykDDCCBBDCk.',
    '.....kkzxxkkCBBCDCCk..',
    '.......kkkkkkDDkkkk...'
];
const vickBodySide = [
    '...kkggVVxXPPXxVgk....',
    '..kVVXXVVxXwwXxVVk....',
    '..kzzxxxxVVkPPkVVk....',
    '..kzzxVxxkuuvvukVk....',
    '..kzzxVkkjPkggkPVk....',
    '..kzzxVkmPmkyykPVk....',
    '...kxxVVxxVVzzVVk.....',
    '...kzzxxxgyygxxxk.....',
    '....kkkkkgyykkkkk.....'
];

const baalHeadSide = [
    '..kkkkk...............',
    '.kllllllkk............',
    '.klloooollkkkkkk......',
    '..kllaaallkDDCDDDk....',
    '...krrrkDDCBBCgygDk...',
    '....kkkDCBBBBByghyk...',
    '...kDDDCBBBBBygggyk...',
    '...kCBBBBByyyyyyyyk...',
    '...kCBBByggggggggyk...',
    '...kBBAAkkkkkkkkkAk...',
    '...kBAknkkkOggkkOAk...',
    '...kBAknkkkOhhkkOAk...',
    '...kBBAAkkkgyyggkBk...',
    '....kCBBBAktyyyyttk...',
    '.....kCBBBktyvvyyk....',
    '.......kkkkkggkkk.....'
];
const baalBodySide = [
    '..kkggyykDDDDDDkygk...',
    '.kgyyDDCCkCBBBBkCDyk..',
    '.kCCBBBBBkBOOOOBkBCk..',
    '.kAABBBBBkOghhgOkBAk..',
    '..kAABBBkkuuvvukBAk...',
    '..kCCBBBkgyhwwygBCk...',
    '..kAABBBkklaaaakBAk...',
    '...kkkkkkkyyyyykkkk...'
];

// ---- HERO BACK (Facing Away / Up) ----
const astraHeadBack = [
    '........kkkkkkk...........',
    '.....kkkeEeeeEekkk........',
    '...kkeEEwEeeeEEeddkk......',
    '..keEEeeeeeddddeeeddk.....',
    '.keEeeeddddeeeedddedck....',
    '.kEeedddccdddeedddccbk....',
    '.kEeedccbbccdddccbbcbk....',
    '.keddccbbbbccdccbbbbck....',
    '.kddccbbbbbbcccbbbbcck....',
    '..kccbbbbbccggccbbbck.....',
    '..kccbbbbccgyygccbbck.....',
    '...kbbbbbccggggccbbk......',
    '...kbbccbbccccccbbk.......',
    '....kkccbbbbbbbbkk........',
    '.....kkkkccggcckk.........'
];

const vickHeadBack = [
    '..........kkkkk...........',
    '........kkXXXXkk..........',
    '......kkXXVVVVXVk.........',
    '.....kXXVVVxxxVVxk........',
    '....kXVVxxxxzxxVVxk.......',
    '...kXVVxxzzzzxxxVVk.......',
    '..kVVxxxzzzzzzxxxVxk......',
    '.kVxxggzzzzzzzzggxVxk.....',
    'kxxVxxgyyyyyyyyggxxVxk....',
    '.kzzxxxkggggggkxxxzzk.....',
    '..kzzxxxzzzzzzxxxzzk......',
    '...kzzzxxzzzzxxzzzk.......',
    '....kkzzzzzzzzzzkk........',
    '......kkkkkkkkkk..........'
];

const baalHeadBack = [
    '.........kkkkkk...........',
    '.......kkllllllkk.........',
    '.....kklloooollllkk.......',
    '....kllaaallllaaaalk......',
    '...kDDkklaallllkkDDk......',
    '..kDDCCkklalllkkCCDDk.....',
    '..kCBBBBkkllakkBBBBCk.....',
    '..kCBBBBBylllyyBBBBCk.....',
    '..kBBBBBygylygygBBBBk.....',
    '..kBBBBByyylyyyBBBBBk.....',
    '..kAABBBByylyyBBBBAAk.....',
    '...kAABBBByyyBBBBAAk......',
    '....kAABBBBBBBBBAAk.......',
    '.....kkkBBBBBBBkkk........',
    '.......kkkkkkkkk..........'
];

function drawHeroSide(i, f) {
    const walk = f >= 4;
    const stride = walk ? [-4, 0, 4, 0][f % 4] : 0;
    const bob = walk ? [0, -1, 0, -1][f % 4] : [0, 0, 1, 0][f % 4];
    const sway = [0, 1, 2, 1][f % 4];
    const [cx, cy] = center(40 + i, f);

    const capePal = [['B0','b','c','d','e'], ['z','x','V','X','p'], ['r','a','l','o','g']][i];
    S.poly('k', -6, -3 + bob, 1, -3 + bob, -1, 10 + bob, -15 - sway, 13 + bob, -18 - sway, 6 + bob, -12, -1 + bob);
    S.poly(capePal[1], -5, -2 + bob, 0, -2 + bob, -2, 9 + bob, -14 - sway, 11 + bob, -16 - sway, 6 + bob, -11, 0 + bob);
    S.poly(capePal[2], -6, -1 + bob, -2, -1 + bob, -4, 8 + bob, -13 - sway, 10 + bob, -14 - sway, 5 + bob);
    S.line(-14 - sway, 11 + bob, -2, 9 + bob, capePal[4]);

    const bootTrim = i === 0 ? 'g' : i === 1 ? 'X' : 'O';
    const bootMid = i === 0 ? 'c' : i === 1 ? 'x' : 'B';
    const liftBack = walk && f % 4 === 0 ? -1 : 0;
    const liftFront = walk && f % 4 === 2 ? -1 : 0;
    S.tile(-4 - stride, 10 + liftBack, ['.kkkk..', 'k' + bootMid + bootMid + 'Bk.', 'k' + bootTrim + bootTrim + 'Bkk', 'kAAAABk', 'kkkkkkk']);
    S.tile(-1 + stride, 10 + liftFront, ['.kkkk..', 'k' + bootMid + bootMid + 'Bk.', 'k' + bootTrim + bootTrim + 'Bkk', 'kAAAABk', 'kkkkkkk']);

    S.at(cx + CELL / 2, cy + CELL / 2 + bob);
    if (i === 0) {
        S.tile(-18 - sway, -12, ['....kkkk..', '..kkEEek..', '.kEeeeddk.', 'kEeeddcck.', 'keddccbbk.', '.kddcckk..', '..kcck....', '...kk.....']);
        S.tile(-11, -6, ['..kk.', '.kvyk', 'kvyk.', 'kvk..', '.kk..']);
        S.tile(-10, -1, astraBodySide);
        S.tile(-10, -15, astraHeadSide);
        const draw = f % 4 === 2 ? 1 : 0;
        S.tile(8, -11, ['..kkk....', '.kgygk...', '..kgyyk..', '..Ekgyyk.', '..Ekggyyk', '..Ekkgyyk', '..EkEkyyk', 'kkkkEkygk', 'kEwEEkgyk', 'kkkkEkygk', '..EkEkyyk', '..Ekkgyyk', '..Ekggyyk', '..Ekgyyk.', '.kgyyk...', '.kgygk...', '..kkk....']);
        S.line(6 - draw, -2, 20 - draw, -2, 'E');
        S.line(9 - draw, -2, 19 - draw, -2, 'w');
        if (f % 2 === 0) S.star(20 - draw, -2, 2, 'e', 'w');
    } else if (i === 1) {
        S.tile(-12, -3, ['kkkkk', 'kvyvk', 'kjPjk', 'kmPmk', 'kkkkk']);
        S.tile(-10, -1, vickBodySide);
        S.tile(-10, -17, vickHeadSide);
        const pulse = f % 2 === 0;
        S.tile(10, -14, ['...kkk...', '..kPPPk..', '.kPwwwPk.', 'kPmPwwmPk', 'kgyPmmPyg', 'kgkjmjkgk', '.kkygykk.', '...kyk...', '...kvk...', '...kuk...', '...kyk...', '...kvk...', '...kuk...', '...kyk...', '...kvk...', '...kkk...']);
        if (pulse) S.star(14, -11, 2, 'p', 'w');
        else S.star(14, -11, 1, 'X', 'w');
    } else {
        S.tile(-10, -1, baalBodySide);
        S.tile(-10, -16, baalHeadSide);
        S.tile(8, -14, ['..........kk.', '.........kDwk', '........kDwDk', '.......kDwDCk', '......kDwDOCk', '.....kDwDOCBk', '....kDwDOCBk.', '...kDwDOCBk..', '..kDwDOCBk...', '.kDwDOCBk....', 'kkgyDCBk.....', 'kghygCk......', '.kgyyyk......', '..kkygyk.....', '...kvyk......', '..kyk........', '..kk.........']);
        if (f % 4 === 1 || f % 4 === 2) S.star(18, -12, 1, 'h', 'w');
    }
}

function drawHeroBack(i, f) {
    const walk = f >= 4;
    const bob = walk ? [0, -1, 0, -1][f % 4] : [0, 0, 1, 0][f % 4];
    const sway = walk ? [-2, 0, 2, 0][f % 4] : [0, 1, 0, -1][f % 4];
    const legL = walk && f % 4 === 1 ? -2 : 0;
    const legR = walk && f % 4 === 3 ? -2 : 0;
    const [cx, cy] = center(48 + i, f);

    const bootTrim = i === 0 ? 'g' : i === 1 ? 'X' : 'O';
    const bootMid = i === 0 ? 'c' : i === 1 ? 'x' : 'B';
    S.tile(-7, 10 + legL, ['.kkkk..', 'k' + bootMid + bootMid + 'Bk.', 'k' + bootTrim + bootTrim + 'Bkk', 'kAAAABk', 'kkkkkkk']);
    S.tile(1, 10 + legR, ['.kkkk..', 'k' + bootMid + bootMid + 'Bk.', 'k' + bootTrim + bootTrim + 'Bkk', 'kAAAABk', 'kkkkkkk']);

    S.at(cx + CELL / 2, cy + CELL / 2 + bob);
    if (i === 0) S.tile(9, -10, ['.kk.', 'kgyk', '.kyk', '.kyk', '.kyk', '.kyk', 'kgyk', '.kk.']);
    else if (i === 1) S.tile(10, -15, ['..kkk..', '.kPPPk.', 'kPwwwPk', '.kgygk.', '..kyk..', '..kvk..', '..kyk..', '..kvk..', '..kyk..', '..kkk..']);
    else S.tile(8, -14, ['....kk.', '...kDwk', '..kDwDk', '.kDwDCk', 'kDwDOCk', 'kDwDCk.', 'kgyyk..', '.kyk...']);

    const capePal = [['B0','b','c','d','e'], ['z','x','V','X','p'], ['r','a','l','o','g']][i];
    S.poly('k', -11, -3, 11, -3, 13 + sway, 12, 0 + sway, 14, -13 + sway, 12);
    S.poly(capePal[1], -10, -2, 10, -2, 11 + sway, 11, 0 + sway, 12, -11 + sway, 11);
    S.poly(capePal[2], -7, -1, 7, -1, 8 + sway, 9, 0 + sway, 10, -8 + sway, 9);
    S.line(-11 + sway, 10, 11 + sway, 10, capePal[4]);
    S.line(-9 + sway, 9, 9 + sway, 9, capePal[3]);

    if (i === 0) {
        S.thickLine(-6, -3, 5, 6, 3, 'k');
        S.thickLine(-5, -2, 4, 5, 2, 'v');
        S.line(-5, -2, 4, 5, 'y');
        S.star(-7, -5, 1, 'e', 'w');
        S.star(-4, -6, 1, 'E', 'w');
        S.tile(-13, -16, astraHeadBack);
        S.tile(-15 + sway, -4, ['kk', 'kE', 'ke', 'kd', 'kk']);
        S.tile(12 + sway, -4, ['kk', 'Ek', 'ek', 'dk', 'kk']);
    } else if (i === 1) {
        S.tile(-6, -2, ['kkkkkkkkkkkk', 'kvvvvvvvvvvk', 'kvkPPkvkXXkk', 'kvkPpkvkXVkk', 'kvkmjkvkVxkk', 'kvvvvvvvvvvk', 'kkkkkkkkkkkk']);
        S.tile(-13, -18, vickHeadBack);
    } else {
        S.tile(-11, -3, ['kkkkkkkkkkkkkkkkkkkkkk', 'kDDCCkgyyyyyyyygkCCDDk', 'kCBBBkgyyghhhgyykBBBCk', 'kAABBkggyygggyygkBBAAk', '.kkkk.kkkkkkkkkk.kkkk.']);
        S.tile(-13, -17, baalHeadBack);
    }
}

function drawMonsterSide(i, f) {
    const a = f % 4;
    const walk = f >= 4;
    const hop = i === 1 ? [0, -1, -2, -1][a] : [0, -1, 0, 1][a];
    const [cx, cy] = center(43 + i, f);

    if (i === 0) {
        const wingY = [-7, -2, 3, -3][a];
        const wingTip = [-11, -3, 5, -4][a];
        S.poly('k', -2, -2+hop, -11, wingY-2+hop, -18, wingTip+hop, -15, wingTip+6+hop, -9, wingY+6+hop, -3, 4+hop);
        S.poly('r', -2, -1+hop, -10, wingY-1+hop, -16, wingTip+1+hop, -13, wingTip+5+hop, -9, wingY+5+hop, -3, 3+hop);
        S.line(-2, -1+hop, -16, wingTip+1+hop, 'l');
        const tailY = [4, 7, 5, 2][a];
        S.path('k', -4, 5+hop, -11, tailY+hop, -16, tailY-2+hop);
        S.path('l', -4, 4+hop, -11, tailY-1+hop, -15, tailY-2+hop);
        S.dot(-16, tailY-2+hop, 'g');
        const stride = walk ? [-3, 0, 3, 0][a] : 0;
        S.tile(-3 - stride, 7, ['kkkk', 'krak', 'kkkk']);
        S.tile(1 + stride, 7, ['kkkk', 'krak', 'kkkk']);
        S.at(cx + CELL / 2, cy + CELL / 2 + hop);
        S.tile(-8, -9, ['....kk..kk......', '...kghkkghk.....', '...kgykkgyk.....', '..kkloolllkk....', '.kkllaaaaallk...', '.kllaaarrraalk..', '.kllaaakgykghk..', '.krrraakkkkghk..', '..krraaarwwkwk..', '..krraarrrrrk...', '...krrllllllk...', '....krrkkkkrk...', '.....kk....kk...']);
        S.poly('k', -1, 0, -8, wingY+1, -13, wingTip+2, -10, wingTip+7, -5, wingY+6, -1, 4);
        S.poly('a', -1, 1, -7, wingY+2, -11, wingTip+3, -9, wingTip+6, -5, wingY+5, -1, 3);
    } else if (i === 1) {
        S.at(cx + CELL / 2, cy + CELL / 2 + hop);
        S.disc(0, 10, 5, 2, '143d3388');
        S.tile(-8, -11, ['....kkkk......', '..kkjjjjkk....', '.kjjmppmjjk...', 'kjjmmppmmjjk..', 'kjmiiiiimjjk..', '.kjmiikkkmjk..', '.kjmikkrXoXk..', '.kjmikkwhkXk..', '..kjiikkkijk..', '..kjjmggyygk..', '.kjjmmgyhhyk..', '.kjiimjjggjk..', '.kjiimjjyyjk..', '.kjjmmjiyyjk..', '..kjiijjmmjk..', '...kkjjiijk...', '.....kk..kk...']);
        S.tile(7, -8, ['..kk...', '.kXXk..', '..kVXk.', '..okVXk', '.kloVXk', 'kwolVXk', '.kloVXk', '..okVXk', '..kVXk.', '.kXXk..', '..kk...']);
        if (a % 2 === 0) S.star(13, -3, 1, 'o', 'w');
    } else {
        const stride = walk ? [-4, 0, 4, 0][a] : 0;
        const bob = walk ? [0, -1, 0, -1][a] : [0, 0, 1, 0][a];
        S.tile(-6 - stride, 10, ['kkkkkk', 'kCBBBk', 'kgyygk', 'kAAAAk', 'kkkkkk']);
        S.tile(0 + stride, 10, ['kkkkkk', 'kCBBBk', 'kgyygk', 'kAAAAk', 'kkkkkk']);
        S.at(cx + CELL / 2, cy + CELL / 2 + bob);
        S.tile(-11, -11, ['....kk.....kk......', '...kghk.kkDDCDDk...', '...kgykDCBBBBBCDk..', '....kgyCBBByggBCk..', '....kCCBBBygwwyCk..', '....kCBBAAkkkkkBk..', '....kBAkllOkkOlBk..', '....kBAklOhykOhBk..', '....kCBAAkkkggkCk..', '..kkggyykCCCCCyyk..', '.kgyyDDCCkCBBBBBk..', 'kgyCCBBBBkBBOOBBk..', 'kCCBBBBBBkBOhhOBk..', 'kAABBBBBBkBOggOBk..', '.kAABBAkgyyyyyyyk..', '..kkkkkCBBBAABBBk..', '.....kAABBBAAABBk..']);
        const axeBob = [0, -1, 0, 1][a];
        S.tile(9, -12 + axeBob, ['..kkkk....', '.kCDwDk...', 'kBBCDwDk..', 'kBBCODwDk.', 'kBChODwDk.', 'kBBCODwDk.', 'kBBCDwDk..', 'kBBCDDk...', '.kygkkk...', '.kyvk.....', '..kuk.....', '.kyvk.....', '..kuk.....', '.kyvk.....', '.kgyk.....', '..kkk.....']);
    }
}

function drawMonsterBack(i, f) {
    const a = f % 4;
    const walk = f >= 4;
    const hop = i === 1 ? [0, -1, -2, -1][a] : [0, -1, 0, 1][a];
    const [cx, cy] = center(51 + i, f);

    if (i === 0) {
        const wingY = [-6, -1, 4, -2][a];
        const wingTip = [-9, -2, 6, -3][a];
        for (const s of [-1, 1]) {
            S.poly('k', s*5, -1+hop, s*13, wingY-2+hop, s*19, wingTip+hop, s*17, wingTip+6+hop, s*13, wingY+6+hop, s*6, 4+hop);
            S.poly('r', s*6, 0+hop, s*13, wingY-1+hop, s*17, wingTip+1+hop, s*15, wingTip+5+hop, s*12, wingY+5+hop, s*6, 3+hop);
            S.line(s*6, 0+hop, s*17, wingTip+1+hop, 'a');
        }
        const stride = walk ? [1, -1, 1, -1][a] : 0;
        S.tile(-6 + stride, 7, ['kkkk', 'krak', 'kkkk']);
        S.tile(2 - stride, 7, ['kkkk', 'krak', 'kkkk']);
        S.at(cx + CELL / 2, cy + CELL / 2 + hop);
        S.tile(-9, -9, ['....kk......kk....', '...kghk....khgk...', '...kgykk..kkygk...', '..kgykllllkkygk...', '..kklaaaaaallkk...', '.kklaaarrrraalkk..', '.klaarrrrrrrraalk.', '.kraarrraaarraark.', '.kraarrrrrrrraark.', '..krrraaaaaarrrk..', '..krraaaaaaaaark..', '...krrllllllrrk...', '...kraaaaaaaaark..', '....krrkkkkrkk....', '....kk......kk....']);
        const tailSway = [-3, 0, 3, 0][a];
        S.path('k', 0, 3, tailSway, 7, tailSway*2, 5);
        S.path('l', 0, 2, tailSway, 6, tailSway*2, 4);
        S.dot(tailSway*2, 4, 'g');
    } else if (i === 1) {
        S.at(cx + CELL / 2, cy + CELL / 2 + hop);
        S.disc(0, 10, 5, 2, '143d3388');
        S.tile(-9, -11, ['.......kkkk.......', '.....kkjjjjkk.....', '....kjjmppmjjk....', '...kjjmmppmmjjk...', '..kjjmjjmmjjmjjk..', '..kjmijjjjjjimjk..', '.kjmijjmmmmjjimjk.', '.kjmiijjjjjjiimjk.', '.kjmiijjmmjjiimjk.', '..kjiijjjjjjiijk..', '..kjjmggyyggmjjk..', '.kjjmmjjggjjmmjjk.', '.kjiimjjjjjjmiijk.', '.kjiimjjyyjjmiijk.', '.kjjmmjiyyijmmjjk.', '.kjiijjmggmjjjiik.', '..kjiijjmmjjiijk..', '..kiikjjiijjkiik..', '..kk..kjiijk..kk..', '......kk..kk......']);
    } else {
        const stompL = walk && a === 1 ? -2 : 0;
        const stompR = walk && a === 3 ? -2 : 0;
        const bob = walk ? [0, -1, 0, -1][a] : [0, 0, 1, 0][a];
        S.tile(-9, 10 + stompL, ['kkkkkk', 'kCBBBk', 'kgyygk', 'kAAAAk', 'kkkkkk']);
        S.tile(3, 10 + stompR, ['kkkkkk', 'kCBBBk', 'kgyygk', 'kAAAAk', 'kkkkkk']);
        S.at(cx + CELL / 2, cy + CELL / 2 + bob);
        S.tile(-13, -11, ['...kk................kk...', '..kghk....kkkkkk....khgk..', '..kgykk.kkDDCDDDkk.kkygk..', '...kgykkDCBBBBBBCDkkygk...', '...kkgyCBBBBBBBBBBCygkk...', '....kCCBBByyyyyyBBBCCk....', '....kCBBBBBBBBBBBBBBCk....', '....kBBBBBBBBBBBBBBBBk....', '....kABBBBBBBBBBBBBBAk....', '....kCABBBBBBBBBBBBACk....', '..kkkggyykCCCCCCkyyggkkk..', '.kgyyDDCCkCBBBBBkCCDDyygk.', 'kgyCCBBBBkBBBBBBkBBBBCCygk', 'kCCBBBBBBkBgyygBkBBBBBBCCk', 'kAABBBBBBkBgyygBkBBBBBBAAk', 'kAABBBAAkkBBBBBBkkAABBBAAk', '.kAABBAkgyyyyyyyygkABBAAk.', '..kkkkkCBBBAABBBBCkkkkkk..', '.....kAABBBAAABBBAAk......', '.....kAABBk..kBBBAAk......', '.....kAAkk....kkAAk.......']);
    }
}

function drawBossSide(f) {
    const a = f % 4;
    const hover = [0, -2, -1, 1][a];
    const [cx, cy] = center(46, f, 0, hover);
    S.arc(-8, -15, 11, 14, '63318fcc');
    S.arc(-8, -15, 9, 12, 'ffd966cc');
    const fl = (a % 2);
    S.poly('k', -2, -6, -18, -4, -26, 21, -18, 17, -11, 22, -4, 17, 4, 21, 6, -4);
    S.poly('z', -2, -5, -16, -3, -23, 19, -16, 15, -10, 19, -4, 15, 3, 18, 5, -3);
    S.line(-16, -2, -23, 18, 'V');
    S.poly('k', -4, -8, -18, -17+fl, -28, -24+fl, -25, -13+fl, -15, -5, -5, 1);
    S.poly('y', -4, -8, -17, -16+fl, -25, -21+fl, -22, -13+fl, -14, -6, -5, -1);
    S.path('h', -5, -8, -17, -16+fl, -24, -20+fl);
    S.tile(-9, -28, ['........kk..........', '.......kgwk.........', '..kk..kghhgk..kk....', '.kgykkgyggygkkgyk...', '.kghkgykXXkygkghk...', '..kggyxwwwwxyhggk...', '..kyvvkXXXXkvvyyk...', '.kBCCCCBggggBCCCk...', '.kCBBBByyyyyyBBBk...', '.kBBAAkkkggkkAABk...', '.kBAkrrOkyykOrrk....', '.kBAkrXOkyykOXrk....', '.kBAkrrwkyykwrrk....', '..kBCrrkkyykkrrk....', '...kBBBgXXXXgBBk....', '....kByyggggyyk.....', '.....kkgyyyygk......', '.......kkkkkk.......']);
    S.tile(-9, -10, ['.kkk..kkkkkkkk..kkk.', 'kDCCkkyyyyyyyykCCDk.', 'kCBBByggXXXXggBBCCk.', 'kBABkgyVXXwwXVyBABk.', '.kABkgyXwwwwwwXABk..', '..kABkyVXwwwwXVyk...', '...kBAkyVVXXVVyk....', '....kCBkyggggyk.....', '....kABByyyyyyk.....', '.....kyyyggggyk.....', '....kBBBByyyyBk.....', '....kBAAgyyyygk.....', '....kAAgyXXXXyk.....', '.....kAgykXwwXk.....', '......kgyk.kXXk.....', '.......kk...kk......']);
    const gy = -8 + [0, 2, 0, -2][a];
    S.tile(13, gy, ['....kk....', '..kkgykk..', '.kDgBBgyk.', 'kDCBgyBBBk', 'kCBgXwwygk', 'kABygXXBAk', '.kBAAAABk.', '..kgyyyyk.', '.kCCBBCBk.', '.kBBAABAk.', '.kBAk.kAk.', '.kkk...kk.']);
    S.star(21, gy + 5, a % 2 === 0 ? 2 : 1, 'X', 'w');
}

function drawBossBack(f) {
    const a = f % 4;
    const hover = [0, -2, -1, 1][a];
    const [cx, cy] = center(54, f, 0, hover);
    for (const j of [-1, 1]) {
        const flutter = (a % 2) * j;
        S.poly('k', 8*j, -8, 19*j, -16+flutter, 27*j, -24+flutter, 25*j, -13+flutter, 18*j, -5, 9*j, 1);
        S.poly('y', 9*j, -8, 19*j, -15+flutter, 25*j, -21+flutter, 23*j, -13+flutter, 17*j, -7, 9*j, -2);
        S.path('h', 10*j, -8, 19*j, -15+flutter, 24*j, -20+flutter);
    }
    S.tile(-12, -28, ['...........kk...........', '..........kgwk..........', '....kk...kghhgk...kk....', '...kgyk.kgyggygk.kgyk...', '...kghgkgykXXkygkghgk...', '....kgghyxwwwwxyhggk....', '....kyyvvkXXXXkvvyyk....', '...kBCCCCBggggBCCCCBk...', '...kCBBBByyyyyyBBBBBk...', '...kBBBBBBBBBBBBBBBBk...', '...kBAAAAAAAAAAAAAABk...', '...kBAAAAAAAAAAAAAABk...', '....kBBBBBBBBBBBBBBk....', '.....kBBBBBBBBBBBBk.....', '......kByyggggyyBk......', '.......kkgyyyygkk.......', '.........kkkkkk.........']);
    for (const j of [-1, 1]) {
        S.poly('k', 0, -10, 16*j, -8, 24*j, 21, 17*j, 17, 12*j, 23, 6*j, 18, 0, 22);
        S.poly('z', 0, -9, 15*j, -7, 21*j, 19, 15*j, 15, 11*j, 20, 6*j, 15, 0, 19);
        S.poly('x', 2*j, -3, 13*j, -3, 16*j, 14, 8*j, 10, 3*j, 16);
        S.line(14*j, -6, 21*j, 18, 'V');
        S.line(4*j, 14, 15*j, 14, 'g');
    }
    S.arc(0, -15, 19, 7, '63318fcc');
    S.arc(0, -15, 17, 6, 'ffd966cc');
    for (let n = 0; n < 4; n++) {
        const ang = n * P / 2 + f * P / 4;
        S.star(Math.cos(ang) * 18, -15 + Math.sin(ang) * 6, 1, 'X', 'w');
    }
}

function drawPetSideBack(f) {
    const k = f % 4;
    const flap = [-3, 0, 3, 0][k];
    center(47, f);
    S.poly('k', -2, -1, -11, -5+flap, -14, -1+flap, -10, 3+flap, -2, 3);
    S.poly('j', -2, 0, -10, -4+flap, -12, -1+flap, -9, 2+flap, -2, 2);
    S.line(-3, -1, -11, -3+flap, 'p');
    S.tile(-4, -7, ['...kkk....', '..kgygk...', '.kgpmpgk..', 'kgpmPmpgk.', 'kgpmpmwkg.', 'kgyPmkmgk.', '.kgpmpmgk.', '..kgpmpk..', '...kgyk...', '....kk....']);
    if (k % 2 === 0) S.star(2, -9, 1, 'P', 'w');

    center(55, f);
    for (const j of [-1, 1]) {
        S.poly('k', j*4, -1, j*11, -5+flap, j*13, -1+flap, j*10, 3+flap, j*4, 3);
        S.poly('j', j*4, 0, j*10, -4+flap, j*12, -1+flap, j*9, 2+flap, j*4, 2);
        S.line(j*5, -1, j*11, -3+flap, 'p');
    }
    S.tile(-5, -7, ['....kkk....', '...kgygk...', '..kgpmpgk..', '.kgpmPmpgk.', 'kgpmmPmmmpk', 'kgyjmmjmygk', '.kgjmmmjgk.', '..kgpmpgk..', '...kgygk...', '....kyk....', '.....k.....']);
}

// Render all 8 frames for Front, Side, Back actors, items, and VFX
for (let f = 0; f < 8; f++) {
    for (let i = 0; i < 3; i++) {
        drawHero(i, f); drawHeroSide(i, f); drawHeroBack(i, f);
        drawMonster(i, f); drawMonsterSide(i, f); drawMonsterBack(i, f);
    }
    drawBoss(f); drawBossSide(f); drawBossBack(f);
    drawItems(f);
    drawPetSideBack(f);
    drawEffects(f);
}

// Generate crisp white hit-flash silhouettes for Front(21..28), Side(60..67), Back(68..75)
function genHitFlash(srcStart, dstStart, count) {
    for (let r = 0; r < count; r++) {
        for (let f = 0; f < 8; f++) {
            const [sx, sy] = cell(srcStart + r, f);
            const [dx, dy] = cell(dstStart + r, f);
            for (let y = 0; y < CELL; y++) {
                for (let x = 0; x < CELL; x++) {
                    const p = S.pixels[(sx + x) + (sy + y) * S.w];
                    if ((p & 255) > 128) S.pixels[(dx + x) + (dy + y) * S.w] = 0xffffffff;
                }
            }
        }
    }
}
genHitFlash(0, 21, 8);
genHitFlash(40, 60, 8);
genHitFlash(48, 68, 8);

// Palette swap variants: EnragedBoss Front(29), Side(56), Back(57)
function variant(srcRow, dstRow, palette) {
    const table = new Map(Object.entries(palette).map(([k, v]) => [rgba(k), rgba(v)]));
    for (let f = 0; f < 8; f++) {
        const [sx, sy] = cell(srcRow, f);
        const [dx, dy] = cell(dstRow, f);
        for (let y = 0; y < CELL; y++) {
            for (let x = 0; x < CELL; x++) {
                const c = S.pixels[(sx + x) + (sy + y) * S.w];
                S.pixels[(dx + x) + (dy + y) * S.w] = table.get(c) ?? c;
            }
        }
    }
}
const enragedMap = { z:'r', x:'a', V:'l', X:'O', B:'s', C:'t', w:'h' };
variant(6, 29, enragedMap);
variant(46, 56, enragedMap);
variant(54, 57, enragedMap);

// Enraged Boss blazing solar flames across all 3 views
for (const eRow of [29, 56, 57]) {
    for (let f = 0; f < 8; f++) {
        center(eRow, f);
        for (const d of [-1, 1]) {
            S.thickLine(18 * d, -14, 22 * d, -20 - (f % 3) * 2, 2, 'l');
            S.line(18 * d, -14, 21 * d, -18 - (f % 3) * 2, 'g');
            S.star(24 * d, -21 - (f % 4), 2, 'O', 'h');
        }
        S.star(0, -30 - (f % 2), 2, 'O', 'h');
    }
}

// Row 31 (Front), 58 (Side), 59 (Back): Bespoke Ornate Ember Lantern
for (const [lRow, shift] of [[31, 0], [58, 2], [59, -1]]) {
    for (let f = 0; f < 8; f++) {
        const k = f % 4;
        const bob = [0, -1, -2, -1][k];
        center(lRow, f, shift, bob);
        S.disc(0, 1, 11 + (k % 2), 11 + (k % 2), 'ff8c7a38');
        S.disc(0, 1, 8, 8, 'ffd96655');
        S.tile(-6, -11, [
            '.....kk.....',
            '....kggk....',
            '...kgyygk...',
            '..kkyggyk...',
            '.kgyyyyyygk.',
            'kgykOghOkgyk',
            'kgykOhwhkgyk',
            'kgykOhwhkgyk',
            'kgykOgghkgyk',
            'kgykllOOkgk.',
            '.kgyyyyyygk.',
            '..kvyggvyk..',
            '...kvyvyk...',
            '....kggk....',
            '.....kk.....'
        ]);
        S.dot(-6 + (f % 3) * 2, -9 - (f % 4), 'g');
        S.dot(6 - (f % 2) * 2, -10 - ((f + 2) % 4), 'O');
        if (k % 2 === 0) S.star(0, -1, 2, 'g', 'w');
    }
}

S.png(out('Atlas.png'));
const names = [
    'Astra','Vick','Baal','Grunt','Archer','Brute','Boss','Pet',
    'Arrow','Orb','Hazard','Coin','Burst','Slash','Warning','Beam (line)','Spark',
    'Portal','Pedestal','Shadow','Glint'
];
const actorNames = names.slice(0, 8);
const allRows = names
    .concat(actorNames.map(n => n + 'Hit'))
    .concat(['EnragedBoss','SummonPortal','GoldPet'])
    .concat(['Shockwave','ShieldDome','HealPillar','ClawCross','SummonCircle','StarLance','FrostNova','GoldAura'])
    .concat(actorNames.map(n => n + 'Side'))
    .concat(actorNames.map(n => n + 'Back'))
    .concat(['EnragedBossSide','EnragedBossBack','GoldPetSide','GoldPetBack'])
    .concat(actorNames.map(n => n + 'SideHit'))
    .concat(actorNames.map(n => n + 'BackHit'));
writeFileSync(
    new URL('Atlas.json', import.meta.url),
    JSON.stringify({ columns: COLS, rowsCount: ROWS, layout: 'four-banks-of-20', origin: 'top-left', cell: CELL, rows: allRows }, null, 2) + '\n'
);
