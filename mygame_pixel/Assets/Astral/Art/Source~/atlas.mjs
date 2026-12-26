import { Surface,reset,rnd,rgba,out } from './ink.mjs';
import {writeFileSync} from 'node:fs';
const S=new Surface(48*8,48*32),TAU=Math.PI*2,P=Math.PI;
const heroes=[
[
'.......kkk.......',
'....kkkeggkk.....',
'..kkedcggyybk....',
'.kddccdeggycbk...',
'kddccbeedcycbk...',
'kbccbeehgggydk...',
'kbdcehgghgygvvk..',
'kbcdyhgfgyfftfk..',
'.kbdygyfkffkftk..',
'.kbdvyffbffbftk..',
'..kbvyttfffftk...',
'...kkcggyyykk....',
'..kdcydhgcdbk....',
'.kcecdgyeebcbk...',
'.kbdbbcddcbytfk..',
'.kttkvyggvkkttk..',
'..kkcdebgdcbkk...',
'...kdcbgybcbk....',
'....kkk..kkk.....'
],[
'.........kk......',
'.......kkXVk.....',
'.....kkXVxxk.....',
'....kXVVxzzxk....',
'...kXVxxxvxVkk...',
'..kVXxzyyygXyxk..',
'.kXVzgghgXgghgyk.',
'kXxgyzzVgzxzzxgk.',
'kxzyzxXttttttxzk.',
'.kzxzXtfkffkftxk.',
'.kzzxXtfVffVftzk.',
'..kzxVttfffftk...',
'...kxgVxgXgyk....',
'..kVXzXyXhVxzk...',
'..kxVzzVgVzXXk...',
'..ktfkzVgzxktfk..',
'...kkxVygyzkkk...',
'...kxVyzzVygk....',
'..kVggVxzxVgyk...',
'..kkkkkkkkkkkk...'
],[
'......kkkkk......',
'....kkDDDCBkk....',
'...kDwDCgCCBBk...',
'..kDDCByhyCBBk...',
'..kDCByDhgBCABk..',
'..kDCBygyyBAAAk..',
'..kDCByyyyBBBBk..',
'..kCAkkgykkkkAk..',
'..kCAnkhykeknAk..',
'..kBCBgyyBAAABk..',
'...kBCgByCBBAk...',
'..kkkCBvBBAkkk...',
'.kDCBgyllaygCBk..',
'kwDDCBylalvBDCBk.',
'kCCBCBByygBBABAk.',
'kBACkCCDDCABkCBk.',
'.kCBkuyggyvkkAAk.',
'..kkkDBCBBBAkkk..',
'....kkk..kkk.....'
]];
function hero(i,f){
   const stride=f>=4?[0,2,0,-2][f%4]:0,bob=f%4===2?1:0,sway=[0,1,1,0][f%4];
   S.at(f*48+12,i*48+12);
   const paint=[['b','c','d','e'],['z','x','V','X'],['r','a','l','o']][i];
   S.poly('k',8,11,13,12,12,19,7,20,1,19+sway,4,16);
   S.poly(paint[1],7,13,13,14,11,19,4,18+sway);S.path(paint[2],7,13,5,16,3,18+sway);
   for(let side of [-1,1]){
       const x=10+(side<0?-3:2)+side*stride,y=19-(f>=4&&side===(f%4===0?1:-1)?1:0)
       S.tile(x,y,['kkkk.','kABk.','kBVkk','kvuyk','kkkkk'].map(r=>r.replace('V',paint[1])))
   }
   if(i===0) {
       S.at(f*48+12,i*48+12+bob)
       S.tile(0,7+sway,['..kkk...', '.kdcekk.','kdeecbkk','kkbcccbb','..kkbbbb','..kcckk.','.kdek...','kdbk....','kkk.....'])
       S.tile(2,0,['.kk....','keekk..','kddedk.','.kbdcck','..kkbbk','....kkk'])
       S.tile(3,1,heroes[i])
       S.tile(16,4,['..kk...','..kgk..','..kgyk.','..cgyk.','..ckgyk','..ckgyk','..ckvgk','kkkkyyk','kgtvyyk','kkkkyyk','..ckvgk','..ckgyk','..cgyk.','..kgyk.','..kgk..','..kk...'])
       S.line(15,13,23,13,'h');S.dot(22,12,'g');S.dot(22,14,'g')
   } else if(i===1) {
       S.at(f*48+12,i*48+12+bob);
       S.tile(2,1,heroes[i])
       S.tile(0,12+sway,['...kk','..kVk','.kxxk','kVVk.','kxk..','kk...'])
       S.tile(16,2,['...k....','..kXk...','kkXwXkk.','kyVXXyk.','kgxVxgk.','.kygyk..','..kgk...','..kyk...','..kvk...','..kgk...','..kyk...','..kvk...','..kgk...','..ktk...','..kyk...','..kvk...','..kyk...','..kvk...','..kkk...'])
       if(f%4===2)S.star(19,4,1,'X','w')
   } else {
       S.at(f*48+12,i*48+13+bob)
       S.tile(3,1,heroes[i])
       S.tile(1,-1+sway,['...kkkkkkk..','..koolllllk.','.kolllaaaalk','kllakkkkrak.','kark....kk..','kk..........']);
       S.tile(12,1,['.........kk.','........kDk.','.......kDCk.','......kDwCk.','.....kDwCBk.','....kDwCBk..','...kDwCBk...','..kDwCBk....','.kDwCBk.....','kyDCBk......','kgyCk.......','.kgyyk......','..kygyk.....','...kkgk.....','.....kk.....']);
       S.tile(11,13,['..kyk','..kvk','.kyk.','kyk..','kk...'])
   }
}
const minnows=[
['...kk.....kk....','..kok.....kok...','..klkkkkkkklk...','.klllooooolllk..','.kralalllllaak..','krraaaaaaaaarrk.','krkekkakkekkkrk.','kakgokakogkkark.','.kaarrrrrrraark.','..krlhllhlrrkk..','.klarkkkkralk...','kalakkrrkkaalk..','kkk..kkkk..kkk..'],
['......kk.......','....kkpkk......','...kmpmmik.....','..kmpmjjjikk...','..kmjjiijjmk...','.kmjikkkkijk...','.kjikoklokik...','..kjkrkkkrik...','...kmyggymkk...','..kmmjvgyjjk...','.kmijgyjigjk...','.kjikyvymjijk..','kiikjimyijkik..','kkkiijijjikkk..','...kkk..kkk....'],
['..kk............kk..','.kgk...kkkkkk...kgk.','.kgykkkCCDCBkkkkyyk.','..kygwDCCgBCBBBgyk..','..kkyCBBgogBAABgk...','..kCBBBAgggBAAABk...','..kBAkrkkykkrkAAk...','..kAAkoekykookAAk...','...kCBArkykrAABk....','.kkkABCkyyykBAAkkk..','kCCCBBBBAABBBBCCCBk.','kBBBCommygyllACBBAk.','kAABkyarrrralkAABAk.','kCCBkkrllalrkkCCCBk.','kBBBkyyyyyyyykBBBBAk','kAAAkAABBBBBAkAAAAk.','.kkkBCCBAABCCBkkkk..','...kAAAk..kAAAk.....','...kkkk....kkkk.....']
]
function fiend(i,f){
    let a=f%4,hop=[0,-1,0,1][a],rows=minnows[i],w=rows[0].length;
    S.at(f*48+24,(i+3)*48+24);
    if(i!==1)for(let j of [-1,1]){let x=j*(i===2?5:3)-2+(f>=4?hop*j:0);S.tile(x,i===2?7:5,['kkkk','kAAk','kkkk'])}
    S.at(f*48+24,(i+3)*48+24+hop)
    if(i===0)for(let j of [-1,1]){
        S.poly('k',j*5,1,j*9,-3+hop,j*11,-2+hop,j*10,4+hop,j*8,2+hop,j*6,3);
        S.poly('a',j*6,1,j*9,-2+hop,j*10,hop,j*9,2+hop);
    }
    S.tile(-Math.ceil(w/2),-Math.ceil(rows.length/2),rows)
    if(i===1)S.tile(4,-4,['.kk..','.kyk.','.kgyk','.kkgk','yykyk','kkkgk','.kyk.','.kk..'])
    if(i===2)S.tile(-12,-4,['.kkk.','kgBkk','kBBCk','kBBCk','kAAAk','.kyk.','.kuk.','.kyk.','.kuk.','.kkk.'])
}
function king(f){
    let t=[0,1,0,-1][f%4];S.at(f*48+24,6*48+24+t)
    for(let j of [-1,1]) {
       S.poly('k',0,-5,13*j,-3,19*j,17,14*j,14,12*j,17,9*j,13,5*j,20,0,18);
       S.poly('z',0,-4,12*j,-2,17*j,15,13*j,11,9*j,9,5*j,17,0,15);
       S.poly('x',3*j,3,11*j,1,12*j,10,6*j,5,5*j,13);
       S.poly('k',6*j,-7,15*j,-13,20*j,-19,19*j,-11,14*j,-4,7*j,0);
       S.poly('y',7*j,-7,15*j,-12,19*j,-16,17*j,-10,13*j,-6,7*j,-3);
       S.path('h',7*j,-7,15*j,-12,18*j,-15)
    }
    S.tile(-10,-22,[
        '.........kk.........','........kgwk........','..kk...kghhgk...kk..','..kgk.kgyggygk.kgk..','..khgkgykXXkygkgyk..','...kgghyxwwxyhgyk...','...kyyvvkXXkvvyyk...','..kBCCCBBggBBCCCBk..','..kCBBByyyyyyBBBAk..','..kBBAkkkggkkkAABk..','..kBAkrokyykorkAAk..','..kBakXokyykoXkaAk..','...kBCrrkyykrrCAk...','....kBBBgXXgABBk....','.....kByyggyyBk.....','......kkgyygkk......','........kkkk........']);
    S.tile(-10,-6,['.kkk...kkkkkk...kkk.','kDCBkkkyyyyyykkkBCBk','kCCCBBygXXXXgyBBCCBk','kBAABkyVXwwXVyBkAABk','.kABAkgyXwwXygkAAAk.','..kkABkyVXXVykAAkk..','....kBAkyVVykABk....','.....kCByggyBCk.....','.....kABByyBBAk.....','......kyyyyyyk......','......kvvggvvk......','.....kBBByyABBk.....','.....kBAAyyAABk.....','....kBAAgyygAABk....','....kAAgyXXygAAk....','....kAgykXXkygAk....','....kgykkXXkkygk....','....kyk..kk..kyk....','....kk........kk....'])
    for(const j of [-1,1]) {
       let x=j<0?-23:13;
       S.tile(x,-7+j*t,['....kk....','..kkgykk..','.kDgBBgyk.','kDCBgyBBBk','kCBgXwygAk','kBABygBAAk','.kBAAABBk.','..kgyyyk..','.kCCBCBBk.','.kBBAABAk.','.kBAkkAAk.','.kkk..kkk.'])
       S.star(j*18,-2+j*t,1,'X','w')
    }
    if(!t)S.star(0,-3,2,'X','w')
}
function item(i,f){
   let k=f%4,t=[0,1,0,-1][k];S.at(f*48+24,i*48+24);
   if(i===7){
      for(let j of [-1,1]){S.poly('j',j*3,-1,8*j,-4+t,7*j,0+t,4*j,1+t);S.line(j*4,-1,j*7,-3+t,'p')}
      S.tile(-4,-5,['....k....','...kgk...','..kgpgk..','.kgpmpgk.','kgyewdygk','.kgddd gk.'.replace(' ',''),'..kgygk..','...kyk...','....k....'])
   }
   if(i===8){
      S.box(-12,-1,17,3,'4ca3e85f');S.line(-8,0,5,0,'e');S.line(-3,0,5,0,'w');
      S.tile(0,-3,['...e....','...wee..','eeewwwee','wwwwwwww','eeewwwee','...wee..','...e....'])
   }
   if(i===9||i===10){
      let w=i===9?['63318f8a','x','V','X','w']:['e03c523a','r','l','o','h'];
      for(let j=0;j<5;j++){let r=[7+t,5,4,3,1][j];S.disc(0,0,r,r,w[j])}
      S.star(0,0,2,w[3],w[4]);
   }
   if(i===11){
      let w=[4,3,2,3][k];S.disc(0,0,w,5,'u');S.disc(0,-1,w-1,4,'y');S.line(0,-3,0,1,'h');S.box(-1,-2,3,1,'g')
   }
}
for(let f=0;f<8;f++){
    for(let i=0;i<3;i++){hero(i,f);fiend(i,f)}
    king(f);for(let i=7;i<12;i++)item(i,f);
}
for(let i=0;i<8*48*S.w;i++)if(S.pixels[i]!==0)S.pixels[i+21*48*S.w]=0xffffffff;
function effects(f) {
    const t=f/7, r=[7,14,18,20,21,22,22,22][f], a=t*P;
    reset(816);
    S.at(f*48+24,12*48+24);
    if(f<3)S.disc(0,0,7-f*2,7-f*2,'w');
    for(let i=0;i<12;i++){
        let b=i*P/6,u=Math.cos(b),v=Math.sin(b),l=r-rnd(0,5);
        S.line(l*u,l*v,l*u*(.25+.72*t),l*v*(.25+.72*t),'w');
        if(f<4)S.line(l*u+1,l*v,l*u*.32+1,l*v*.32,'cbd6e6a5')
    }
    if(f<5)S.arc(0,0,Math.max(1,r-3),Math.max(1,r-3),'cbd6e6b2')
    S.at(f*48+24,13*48+24);
    for(let i=0;i<6;i++){
        let start=(-1.3+t*.78+i*.14),end=(.35+t*.99-i*.07);
        S.arc(0,0,22-i,22-i,i<2?'w':'cbd6e69e',start,end)
    }
    S.star(Math.cos(.32+t*.99)*21,Math.sin(.32+t*.99)*21,2,'w','w');
    S.at(f*48+24,14*48+24);
    S.disc(0,0,22,22,'ffffff36');S.arc(0,0,22,22,'ffffff');S.arc(0,0,21,21,'ffffff9c');
    for(let j=0;j<12;j++)S.arc(0,0,18,18,'ffffffd0',j*P/6+f*.13,j*P/6+.25+f*.13)
    S.box(-1,-7,3,9,'ffffff');S.box(-1,5,3,3,'ffffff');
    S.at(f*48+24,16*48+24);
    for(let j=0;j<7;j++){
        let b=(j+.13)*TAU/7,d=r*(j%2===1?.65:.86);
        S.star(Math.cos(b)*d,Math.sin(b)*d, f<4?2:1,'w','w')
    }
    S.at(f*48+24,17*48+24);
    S.disc(0,0,22,22,'38b87c22');S.disc(0,0,17,20,'38b87c44');
    for(let j=0;j<3;j++){
        let b=TAU*j/3+f*P/4;
        S.arc(0,-2,14,17,'m',b,b+1.7);S.arc(0,-2,13,16,'p',b,b+1.2);
        S.arc(0,-2,10,12,'8fe2ff9a',b-.2,b+1.25)
    }
    let bob=[0,0,-1,-2,-2,-1,0,0][f];
    S.tile(-5,-10+bob,['.....h.....','....php....','....pwp....','...pmwmp...','..pmmwmmp..','.pmpew epmp.'.replace(' ',''),'pmpwwwwwpmp','.pmpewepmp.','..pmmwmmp..','...pmwmp...','....pwp....','....php....','.....h.....'])
    for(let j=0;j<3;j++)S.box(j*9-10,10-((f*3+j*7)%23),1,2,'h');
    S.at(f*48+24,18*48+24);
    let c=['B','p','g','l'][f%4];
    S.disc(0,5,22,13,'q');S.disc(0,2,22,13,'A');S.arc(0,2,22,13,'B');S.arc(0,2,18,11,c);S.disc(0,2,15,9,'b');S.arc(0,2,14,8,'A')
    for(let j=0;j<8;j++){
        let x=Math.cos(j*P/4),y=Math.sin(j*P/4);
        S.line(17*x,2+10*y,21*x,2+13*y,c);
    }
    S.path('B',-12,2,-3,0,0,-5,3,0,12,2,3,4,0,9,-3,4,-12,2)
    S.at(f*48+24,19*48+24);S.disc(0,0,f===1?18:9,f===1?5:3,'14101d91');
    S.at(f*48+24,20*48+24);S.star(0,0,f,'g','h')
}
for(let f=0;f<8;f++)effects(f)
// Warm alternate palettes distinguish the enraged guardian, summoning gate and rare familiar.
function variant(source,dest,palette) {
    const table=new Map(Object.entries(palette).map(([k,v])=>[rgba(k),rgba(v)]));
    for(let i=0;i<48*S.w;i++){
       const c=S.pixels[source*48*S.w+i];
       S.pixels[dest*48*S.w+i]=table.get(c)??c;
    }
}
variant(6,29,{z:'r',x:'a',V:'l',X:'o',B:'s',C:'t',w:'h'});
variant(17,30,{m:'y',p:'g',e:'o',w:'h','38b87c22':'f7a64122','38b87c44':'e03c5244','8fe2ff9a':'ff8c7a9a'});
variant(7,31,{j:'v',m:'y',p:'g',d:'o',e:'h'});
for(let f=0;f<8;f++) {
    S.at(48*f+24,29*48+24);
    for(let d of [-1,1]) {
        S.line(15*d,-11,17*d,-15-f%3,'l');
        S.line(15*d,-11,16*d,-13-f%3,'g');
        S.box(20*d,-15-f%4,1,2,'o');
    }
}
S.png(out('Atlas.png'));
let names=['Astra','Vick','Baal','Grunt','Archer','Brute','Boss','Pet','Arrow','Orb','Hazard','Coin','Burst','Slash','Warning','Beam (line)','Spark','Portal','Pedestal','Shadow','Glint'];
writeFileSync(new URL('Atlas.json',import.meta.url),JSON.stringify({columns:8,origin:'top-left',cell:48,rows:names.concat(names.slice(0,8).map(n=>n+'Hit'),['EnragedBoss','SummonPortal','GoldPet'])},null,2)+'\n');
