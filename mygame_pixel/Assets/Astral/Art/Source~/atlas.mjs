import { Surface, reset, rnd, rgba, out } from './ink.mjs';
import { writeFileSync } from 'node:fs';

// 16 columns x 20 rows of 64x64 cells = 1024x1280 (WebGL & mobile safe, < 2048)
// Logical row r (0..39), frame f (0..7) -> cellX = (r >= 20 ? 8 : 0) + f, cellY = r % 20
const CELL = 64, COLS = 16, ROWS = 20;
const S = new Surface(CELL * COLS, CELL * ROWS);
const TAU = Math.PI * 2, P = Math.PI;

function cell(row, frame) {
    const cx = ((row >= 20 ? 8 : 0) + frame) * CELL;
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
// Rows 12..18 (classic upgraded) + Rows 32..39 (8 new signature skill VFX!)
// =========================================================================
function drawEffects(f) {
    const t = f / 7;
    const easeOut = 1 - (1 - t) * (1 - t);
    const R = Math.round(10 + 20 * easeOut); // up to 30px inside 64x64 cell
    reset(816 + f * 31);

    // Row 12: Supercharged Burst (vivid multi-ring star explosion)
    center(12, f);
    if (f < 3) {
        S.disc(0, 0, 16 - f * 3, 16 - f * 3, 'ffffff88');
        S.disc(0, 0, 11 - f * 2, 11 - f * 2, 'w');
    }
    if (f < 6) {
        S.arc(0, 0, R, R, f < 3 ? 'w' : 'ffffffdd');
        S.arc(0, 0, Math.max(2, R - 2), Math.max(2, R - 2), 'ffffffaa');
        S.arc(0, 0, Math.max(2, R - 4), Math.max(2, R - 4), 'ffffff66');
    }
    for (let i = 0; i < 16; i++) {
        const b = i * TAU / 16 + (i % 2) * 0.12;
        const u = Math.cos(b), v = Math.sin(b);
        const outer = Math.min(30, R + (i % 2 ? 3 : -2));
        const inner = outer * (.20 + .68 * t);
        if (f < 6) S.thickLine(outer * u, outer * v, inner * u, inner * v, f < 3 ? 2 : 1, i % 2 === 0 ? 'w' : 'ffffffcc');
        if (f >= 3) S.star(outer * u, outer * v, f < 6 ? 2 : 1, 'ffffffcc', 'w');
    }

    // Row 13: Blazing Crescent Slash (thick, razor-sharp wave + sparks)
    center(13, f);
    const swStart = -1.45 + t * 0.72;
    const swEnd = 0.55 + t * 0.92;
    for (let i = 0; i < 9; i++) {
        const rad = 29 - i;
        const col = i < 3 ? 'w' : i < 6 ? 'ffffffdd' : 'ffffff88';
        S.arc(0, 0, rad, rad, col, swStart + i * 0.08, swEnd - i * 0.04);
    }
    if (f < 6) {
        const tipX = Math.cos(swEnd) * 28, tipY = Math.sin(swEnd) * 28;
        S.star(tipX, tipY, f < 3 ? 4 : 2, 'w', 'w');
        const midA = (swStart + swEnd) * 0.5;
        S.star(Math.cos(midA) * 26, Math.sin(midA) * 26, 2, 'ffffffcc', 'w');
    }

    // Row 14: Danger Warning Circle (L2 crisp red telegraph)
    center(14, f);
    S.disc(0, 0, 29, 29, 'ffffff33');
    S.arc(0, 0, 29, 29, 'w');
    S.arc(0, 0, 28, 28, 'w');
    S.arc(0, 0, 27, 27, 'ffffffaa');
    for (let j = 0; j < 12; j++) S.arc(0, 0, 23, 23, 'ffffffdd', j * P / 6 + f * .14, j * P / 6 + .28 + f * .14);
    S.box(-2, -10, 4, 13, 'w');
    S.box(-2, 6, 4, 4, 'w');

    // Row 16: Bright Star-Sparks
    center(16, f);
    for (let j = 0; j < 8; j++) {
        const b = (j + 0.17) * TAU / 8;
        const d = (8 + 18 * easeOut) * (j % 2 === 1 ? 0.68 : 0.92);
        S.star(Math.cos(b) * d, Math.sin(b) * d, f < 4 ? 3 : 2, 'ffffffdd', 'w');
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
            S.arc(0, -2, 14, 17, warm ? 'ffd966cc' : '8fe2ffbb', b - .2, b + 1.3);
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
    // 8 NEW SIGNATURE SKILL VFX ROWS (32..39) — BOLD, HIGH-CONTRAST, UNMISTAKABLE
    // =========================================================================

    // Row 32: Shockwave — Heavy double concentric nova + radial rune spikes + bright blast core
    center(32, f);
    const rOuter = Math.round(8 + 22 * easeOut);
    const rInner = Math.round(4 + 17 * easeOut);
    if (f < 3) S.disc(0, 0, rOuter, rOuter, f < 2 ? 'ffffff36' : 'ffffff1e');
    if (f < 2) S.disc(0, 0, Math.max(3, 10 - f * 4), Math.max(3, 10 - f * 4), 'w');
    // Thick outer shockwave ring
    for (let d = 0; d < (f < 4 ? 3 : 2); d++) {
        const rr = Math.max(2, rOuter - d);
        S.arc(0, 0, rr, rr, d === 0 ? 'w' : 'ffffffcc');
    }
    // Inner secondary ring
    if (f >= 1 && f < 7) {
        S.arc(0, 0, rInner, rInner, 'ffffffdd');
        S.arc(0, 0, Math.max(2, rInner - 1), Math.max(2, rInner - 1), 'ffffff88');
    }
    // 8 radial energy spikes bursting outward
    for (let i = 0; i < 8; i++) {
        const ang = i * TAU / 8 + f * 0.08;
        const c = Math.cos(ang), s = Math.sin(ang);
        const len = Math.min(31, rOuter + 3);
        const st = Math.max(2, rInner - 2);
        S.thickLine(st * c, st * s, len * c, len * s, f < 4 ? 2 : 1, 'w');
        if (f >= 2) S.star(len * c, len * s, f < 5 ? 2 : 1, 'ffffffdd', 'w');
    }

    // Row 33: ShieldDome — Crisp hollow hexagonal protective barrier dome with rune facets
    center(33, f);
    const sdR = Math.round(14 + 15 * Math.min(1, t * 1.6));
    S.disc(0, 0, sdR, sdR, f < 5 ? 'ffffff1a' : 'ffffff0e');
    // Outer double ring
    S.arc(0, 0, sdR, sdR, 'w');
    S.arc(0, 0, sdR - 1, sdR - 1, 'ffffffdd');
    S.arc(0, 0, sdR - 3, sdR - 3, 'ffffff88');
    // Rotating Hexagon Barrier Frame
    const hexRot = f * 0.14;
    const pts = [];
    for (let i = 0; i < 6; i++) {
        const a = hexRot + i * TAU / 6;
        pts.push(Math.cos(a) * (sdR - 2), Math.sin(a) * (sdR - 2));
    }
    S.path('w', ...pts, pts[0], pts[1]);
    // Inner hexagon spokes & vertex star shards
    for (let i = 0; i < 6; i++) {
        const a = hexRot + i * TAU / 6;
        S.line(Math.cos(a) * (sdR * 0.55), Math.sin(a) * (sdR * 0.55), Math.cos(a) * (sdR - 2), Math.sin(a) * (sdR - 2), 'ffffffaa');
        S.star(Math.cos(a) * sdR, Math.sin(a) * sdR, f < 5 ? 2 : 1, 'ffffffdd', 'w');
    }
    // Specular curved highlight on top-left of dome
    S.arc(0, 0, sdR - 4, sdR - 4, 'w', P * 1.05, P * 1.48);

    // Row 34: HealPillar — Rising sanctuary light beam + elliptical ground rune + ascending '+' crosses
    center(34, f);
    const colW = Math.round((f < 2 ? 10 + f * 4 : Math.max(4, 18 - (f - 2) * 2.5)));
    // Vertical translucent light column
    S.box(-colW, -30, colW * 2, 54, 'ffffff3c');
    S.box(-Math.max(2, Math.floor(colW * 0.55)), -30, Math.max(4, Math.floor(colW * 1.1)), 54, 'ffffff77');
    S.box(-2, -30, 4, 54, f < 5 ? 'w' : 'ffffffbb');
    // Elliptical glowing ground sanctuary circle
    const gr = Math.round(14 + 14 * easeOut);
    S.disc(0, 18, gr, Math.round(gr * 0.38), 'ffffff44');
    S.arc(0, 18, gr, Math.round(gr * 0.38), 'w');
    S.arc(0, 18, Math.max(3, gr - 3), Math.max(2, Math.round((gr - 3) * 0.38)), 'ffffffcc');
    // Ascending healing '+' crosses
    for (let i = 0; i < 6; i++) {
        const px = Math.sin(i * 2.1 + f * 0.4) * (colW + 6);
        const py = 18 - ((f * 7 + i * 9) % 44);
        S.box(px - 2, py, 5, 1, 'w');
        S.box(px, py - 2, 1, 5, 'w');
    }

    // Row 35: ClawCross — Ferocious X-slash / triple claw rending marks + burst sparks
    center(35, f);
    const span = Math.round(12 + 18 * Math.min(1, t * 1.8));
    const thick = f < 3 ? 4 : f < 5 ? 3 : 2;
    // Slash 1 (top-left to bottom-right) + parallel claw lines
    S.thickLine(-span, -span + 3, span, span - 3, thick, 'ffffffcc');
    S.thickLine(-span + 2, -span + 1, span - 2, span - 1, Math.max(1, thick - 1), 'w');
    // Slash 2 (bottom-left to top-right)
    S.thickLine(-span, span - 3, span, -span + 3, thick, 'ffffffcc');
    S.thickLine(-span + 2, span - 1, span - 2, -span + 1, Math.max(1, thick - 1), 'w');
    // Middle rip slash
    if (f >= 1 && f < 6) {
        S.thickLine(-span - 2, 0, span + 2, 0, Math.max(1, thick - 1), 'w');
    }
    // Hot impact star at intersection
    if (f < 5) S.star(0, 0, 7 - f, 'ffffffdd', 'w');
    for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6 + 0.4;
        const d = 8 + 18 * t;
        S.star(Math.cos(a) * d, Math.sin(a) * d, 2, 'ffffffcc', 'w');
    }

    // Row 36: SummonCircle — Rotating octagram summoning sigil + surging vertical beam
    center(36, f);
    const sr = Math.round(12 + 17 * easeOut);
    // Vertical summoning pillar
    if (f < 6) {
        const bw = Math.max(2, 10 - f);
        S.box(-bw, -31, bw * 2, 46, 'ffffff44');
        S.box(-2, -31, 4, 46, 'ffffffcc');
    }
    // Ground perspective magic circle
    const ry = Math.round(sr * 0.56);
    S.disc(0, 8, sr, ry, 'ffffff36');
    S.arc(0, 8, sr, ry, 'w');
    S.arc(0, 8, Math.max(3, sr - 3), Math.max(2, ry - 2), 'ffffffcc');
    // Inscribed rotating star polygon (2 squares -> octagram)
    const rot = f * 0.22;
    for (let sq = 0; sq < 2; sq++) {
        const p = [];
        for (let i = 0; i < 4; i++) {
            const a = rot + sq * P / 4 + i * P / 2;
            p.push(Math.cos(a) * (sr - 2), 8 + Math.sin(a) * (ry - 1));
        }
        S.path('w', ...p, p[0], p[1]);
    }
    // Spiraling spirit motes rising
    for (let i = 0; i < 5; i++) {
        const a = i * TAU / 5 + f * 0.55;
        S.star(Math.cos(a) * (sr * 0.72), 8 - f * 4 - (i % 3) * 5, 2, 'ffffffdd', 'w');
    }

    // Row 37: StarLance — Blinding celestial beam slamming down + giant 8-point star flare
    center(37, f);
    const lw = f < 2 ? 7 : Math.max(2, 9 - f);
    // Vertical sky-to-ground beam
    if (f < 6) {
        S.box(-lw, -32, lw * 2, 42, 'ffffff55');
        S.box(-Math.max(1, Math.floor(lw * 0.5)), -32, Math.max(2, lw), 42, 'w');
    }
    // Giant 8-point celestial star flare at impact (0, 8)
    const flare = Math.round(10 + 19 * easeOut);
    if (f < 4) S.disc(0, 8, 12 - f * 2, 12 - f * 2, 'w');
    S.thickLine(-flare, 8, flare, 8, f < 4 ? 3 : 1, 'w');
    S.thickLine(0, 8 - flare, 0, Math.min(30, 8 + flare * 0.7), f < 4 ? 3 : 1, 'w');
    const diag = Math.round(flare * 0.68);
    S.thickLine(-diag, 8 - diag, diag, Math.min(30, 8 + diag), f < 3 ? 2 : 1, 'ffffffdd');
    S.thickLine(-diag, Math.min(30, 8 + diag), diag, 8 - diag, f < 3 ? 2 : 1, 'ffffffdd');
    // Ground impact ring
    S.arc(0, 10, flare, Math.round(flare * 0.44), 'w');
    S.arc(0, 10, Math.max(3, flare - 3), Math.max(2, Math.round((flare - 3) * 0.44)), 'ffffffaa');

    // Row 38: FrostNova — Crisp 6-pointed ice snowflake mandala + 12 radial frost needles
    center(38, f);
    const fr = Math.round(9 + 21 * easeOut);
    S.disc(0, 0, fr, fr, f < 4 ? 'ffffff16' : 'ffffff0c');
    S.arc(0, 0, fr, fr, 'w');
    S.arc(0, 0, Math.max(3, fr - 2), Math.max(3, fr - 2), 'ffffffaa');
    // 6-pointed crystalline snowflake arms with chevron branches
    const fRot = f * 0.06;
    for (let i = 0; i < 6; i++) {
        const a = fRot + i * TAU / 6;
        const c = Math.cos(a), s = Math.sin(a);
        const px = -s, py = c;
        S.thickLine(0, 0, fr * c, fr * s, f < 4 ? 2 : 1, 'w');
        // Chevron ice barbs
        const b1 = fr * 0.52, b2 = fr * 0.78;
        S.line(b1 * c, b1 * s, b2 * c + px * 6, b2 * s + py * 6, 'w');
        S.line(b1 * c, b1 * s, b2 * c - px * 6, b2 * s - py * 6, 'w');
        S.star(fr * c, fr * s, f < 5 ? 3 : 2, 'ffffffdd', 'w');
    }
    // Secondary frost needles between arms
    for (let i = 0; i < 6; i++) {
        const a = fRot + (i + 0.5) * TAU / 6;
        const c = Math.cos(a), s = Math.sin(a);
        const r1 = fr * 0.45, r2 = Math.min(31, fr * 0.96);
        S.line(r1 * c, r1 * s, r2 * c, r2 * s, 'ffffffdd');
    }

    // Row 39: GoldAura — Radiant golden treasure vortex + spinning star-halo + rising glints
    center(39, f);
    const gr2 = Math.round(12 + 17 * easeOut);
    S.disc(0, 0, gr2, gr2, f < 5 ? 'ffffff18' : 'ffffff0c');
    S.arc(0, 0, gr2, gr2, 'w');
    S.arc(0, 0, Math.max(3, gr2 - 3), Math.max(3, gr2 - 3), 'ffffffcc');
    // Sweeping vortex arcs
    for (let i = 0; i < 4; i++) {
        const a = i * P / 2 + f * 0.35;
        S.arc(0, 0, Math.round(gr2 * 0.72), Math.round(gr2 * 0.72), 'w', a, a + 0.95);
        S.star(Math.cos(a + 0.95) * gr2 * 0.85, Math.sin(a + 0.95) * gr2 * 0.85, 3, 'ffffffdd', 'w');
    }
    for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6 - f * 0.25;
        S.star(Math.cos(a) * gr2, Math.sin(a) * gr2, 2, 'ffffffcc', 'w');
    }
}

// Render all 8 frames for characters, monsters, boss, items, and VFX
for (let f = 0; f < 8; f++) {
    for (let i = 0; i < 3; i++) { drawHero(i, f); drawMonster(i, f); }
    drawBoss(f);
    drawItems(f);
    drawEffects(f);
}

// Generate crisp white hit-flash silhouettes for rows 0..7 -> rows 21..28
for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
        const [sx, sy] = cell(r, f);
        const [dx, dy] = cell(21 + r, f);
        for (let y = 0; y < CELL; y++) {
            for (let x = 0; x < CELL; x++) {
                const p = S.pixels[(sx + x) + (sy + y) * S.w];
                if ((p & 255) > 128) S.pixels[(dx + x) + (dy + y) * S.w] = 0xffffffff;
            }
        }
    }
}

// Palette swap variants: Row 29 EnragedBoss, Row 30 SummonPortal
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
variant(6, 29, { z:'r', x:'a', V:'l', X:'O', B:'s', C:'t', w:'h' });

// Enraged Boss blazing solar flames
for (let f = 0; f < 8; f++) {
    center(29, f);
    for (const d of [-1, 1]) {
        S.thickLine(18 * d, -14, 22 * d, -20 - (f % 3) * 2, 2, 'l');
        S.line(18 * d, -14, 21 * d, -18 - (f % 3) * 2, 'g');
        S.star(24 * d, -21 - (f % 4), 2, 'O', 'h');
    }
    S.star(0, -30 - (f % 2), 2, 'O', 'h');
}

// Row 31: Bespoke Ornate Ember Lantern (烬心灯 familiar)
for (let f = 0; f < 8; f++) {
    const k = f % 4;
    const bob = [0, -1, -2, -1][k];
    center(31, f, 0, bob);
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
    // Rising ember sparks
    S.dot(-6 + (f % 3) * 2, -9 - (f % 4), 'g');
    S.dot(6 - (f % 2) * 2, -10 - ((f + 2) % 4), 'O');
    if (k % 2 === 0) S.star(0, -1, 2, 'g', 'w');
}

S.png(out('Atlas.png'));
const names = [
    'Astra','Vick','Baal','Grunt','Archer','Brute','Boss','Pet',
    'Arrow','Orb','Hazard','Coin','Burst','Slash','Warning','Beam (line)','Spark',
    'Portal','Pedestal','Shadow','Glint'
];
const allRows = names
    .concat(names.slice(0, 8).map(n => n + 'Hit'))
    .concat(['EnragedBoss','SummonPortal','GoldPet'])
    .concat(['Shockwave','ShieldDome','HealPillar','ClawCross','SummonCircle','StarLance','FrostNova','GoldAura']);
writeFileSync(
    new URL('Atlas.json', import.meta.url),
    JSON.stringify({ columns: COLS, rowsCount: ROWS, layout: 'two-banks-of-20', origin: 'top-left', cell: CELL, rows: allRows }, null, 2) + '\n'
);
