import {Surface,out} from './ink.mjs';
import {writeFileSync} from 'node:fs';
const A = new Surface(128,64), P=Math.PI;
const names=['Bow','Staff','Greatsword','Dagger','Clock','Prism','Goblet','RuneBlue','RuneRed','RuneViolet','Sapphire','Ruby','Emerald','Amethyst','Citrine','Aquamarine','Rose','Moonstone','Obsidian','Pliers','Amulet','Spectrum','Shield','Coin','Bag','Card','Wolf','Wasp','Crystal','Lamp','Heart','Star'];
const gems=[
  ['b','c','d','e'],['r','a','l','o'],['i','j','m','p'],['z','x','V','X'],['u','v','y','g'],['14354f','16678e','18bdc9','93fff1'],['671b53','ac3489','f96aab','ffb8cf'],['A','B','C','D'],['q','n','564468','967bbc']
];
for(let i=0;i<32;i++) {
   let S=new Surface(16,16),T=(x,y,...a)=>S.tile(x,y,a);
   if(i===0){
       S.path('k',1,3,6,2,10,3,13,6,14,12,12,15,1,3);
       S.line(1,2,13,14,'D');S.line(2,13,12,3,'w');
       T(1,0,'kkkkk.........','kgyggkkk......','.kyyynggkk....','..kkkkyycgk..e','......kddegeee','.......keeecek','........kcyygk','.........kgvyk','..........kvyk','..........kvgk','...........kgk','...........kgk','..........kgyk','..........kyk.','..........kk..')
       T(0,10,'.e.e.','.dee.','edec.','ec...','e....')
   }
   if(i===1){
       S.line(2,13,12,3,'k');S.line(3,14,13,4,'k');S.line(2,14,12,4,'v');S.line(3,13,9,7,'y');
       T(6,0,'....kkk...','..kkXXVkk.','.kgXwwXVgk','kgVXwXVVgk','kgVVXVxgyk','.kgxxxgyk.','..kyggyk..','.kyyhyk...','..kyyk....','...kk.....')
       T(1,11,'.kk..','kgyk.','kyk..','kk...')
   }
   if(i===2||i===3){
       S.tile(0,0,[
       '............kkk.','...........kDwK.','..........kDwCk.','.........kDwCBk.','........kDwCBk..','.......kDwCBk...','..kk..kDwCBk....','..kgkkDwCBk.....','..kgyDCBBk......','...kygBBk.......','...kkygykk......','..kvkkyggk......','.kvyk.kkk.......','kgyk............','kyk.............','kk..............'].map((r,j)=>i===3?(j<=2?'':r.replace(/D/g,'p').replace(/C/g,'m').replace(/B/g,'j').replace(/y/g,'V').replace(/K/g,'k')):r.replace(/K/g,'k')))
       if(i===3)S.path('k',8,4,10,3,13,3,11,5)
   }
   if(i===4){
       for(let n=0;n<8;n++)S.box(6+6*Math.cos(n*P/4),6+6*Math.sin(n*P/4),4,4,'u')
       S.disc(7,7,6,6,'y');S.disc(7,7,4,4,'u');S.disc(7,7,3,3,'b');S.path('g',7,4,7,7,9,8);S.dot(7,7,'h');S.arc(7,7,5,5,'g',P,1.7*P)
   }
   if(i===5||i===21){
       let [a,b,c,d]=gems[i===5?3:5];
       S.poly('k',7,0,15,13,11,15,0,13);S.poly(b,7,2,13,12,2,12);S.poly(c,7,2,7,10,2,12);S.poly(a,7,10,13,12,10,14,2,12);
       S.path(d,2,12,7,2,13,12);S.path(d,7,3,7,10,3,12);S.line(7,10,13,12,'w');
       if(i===21){S.line(0,8,7,8,'w');for(let j=0;j<4;j++)S.line(8,8,15,4+2*j,['o','g','p','X'][j])}
   }
   if(i===6)T(0,0,'..kkkkkkkkkkk...','.kyhhhhhhhhhyk..','kkkygggggggykkk.','kgkyhyyyygvyk gk.'.replace(' ',''),'kgkyhyyyggvykgk.','kgyyhgllggvyygk.','.kyyygllgyvyyk..','..kkyyggvvvkk...','....kgyyygk.....','.....kkgkk......','......kgk.......','.....kgyvk......','....kygggyk.....','...kghgggyyk....','...kkkkkkkkk....')
   if(i>=7&&i<=9){
       let [a,b,c,d]=gems[[0,1,3][i-7]];
       S.poly('k',7,0,14,4,14,11,7,15,1,11,1,4);S.poly(b,7,1,13,4,13,11,7,14,2,11,2,4);S.poly(a,7,3,11,5,11,10,7,12,4,10,4,5);S.path(d,2,10,2,4,7,1,12,4);
       if(i===7)S.path(d,5,8,7,5,9,8,7,10,5,8)
       if(i===8)S.path(d,5,10,9,6,5,6,9,10)
       if(i===9)S.path(d,6,5,9,7,6,10,6,5)
       S.dot(7,2,'h')
   }
   if(i>=10&&i<=18){
       let [a,b,c,d]=gems[i-10];
       S.poly('k',4,1,11,1,15,6,8,15,0,6);S.poly(b,4,2,11,2,14,6,8,13,1,6);
       S.poly(c,4,2,11,2,13,6,2,6);S.poly(a,10,6,14,6,8,13);S.poly(c,5,6,10,6,8,12);S.poly(d,4,2,7,2,5,5,2,5);
       S.path(d,2,6,13,6);S.path(b,5,5,7,2,10,5);S.line(5,6,7,10,d);S.star(4,4,1,'w','w')
   }
   if(i===19)T(1,0,'..k........k..','.kCk......kCk.','.kDCk....kDCk.','.kDCCkkkkCDSk.'.replace('S','B'),'..kBCCBBCCBk..','...kkCCCCkk...','....kByyBk....','....kByyBk....','...kBBkkBBk...','..kllk..kllk..','.klak....kalk.','.klak....kalk.','klaak....kaalk','klak......kalk','kkk........kkk')
   if(i===20)T(1,0,'.kgk......kgk.','..kgk....kgk..','...kyk..kyk...','....kgyygk....','....kyggyk....','...kgypmygk...','..kgyppmpygk..','.kgyppwwmpygk.','kgympwwwmmpygk','.kgympppmmygk.','..kgyjmpjygk..','...kgyjjygk...','....kyggyk....','.....kyyk.....','......kk......')
   if(i===22)T(1,0,'.....kkkk.....','..kkkyggykkk..','kkygghhhgggykk','kgdddeeecccbgk','kgdeeegecccbgk','kgdeegggcccbgk','kgdeegggcccbgk','kgdggghgggcbgk','.kgccgggccbgk.','.kgccgggccbgk.','..kgccgccbgk..','..kybcccbgyk..','...kybbbgyk...','....kyggyk....','.....kyyk.....','......kk......')
   if(i===23){
       S.disc(8,8,7,7,'u');S.disc(7,7,6,6,'g');S.disc(7,7,5,5,'v');S.disc(7,7,4,4,'y');S.arc(7,7,6,6,'h',P,1.42*P);S.path('h',7,4,5,7,7,10,9,7,7,4);S.line(7,5,7,8,'g')
   }
   if(i===24)T(0,0,'.....kkkkkk.....','...kkvyggyvkk...','..kvvkkkkkkvvk..','.kvyyyyyyyyyyvk.','.kgyyyyyyyyyyvk.','.khyvvvvvvvvyvk.','kkgyvkyyykvvyvkk','kvkvykgwgkyvvkvk','kykvvkygykvvvkvk','kykyykkkkkyyykvk','kykyvyyyyyyvvkvk','kkkyvvyvvvyvvkkk','..kyvvyyyyvvvk..','..kvuuuuuuuuvk..','...kkkkkkkkkk...')
   if(i===25)T(2,0,'.kkkkkkkkkk.','kgggggggggyk','kgbbbccccbgk','kgbecccccbyk','kgcccedccbyk','kgccdedccbyk','kgcdewedcbyk','kgccdedccbyk','kgcccedccbyk','kgcccccccbyk','kgcccccccbyk','kgbbbbbbbbgk','kyggggggggyk','.kkkkkkkkkk.')
   if(i===26)T(0,0,'..k..........k..','.kCk........kCk.','.kDCkkk..kkkCDk.','.kCBBCCkkCCBBCk.','kCBABCCCCCCABBCk','kBAAACCDCCAAABAk','.kBAkkCCCkkAABk.','kBBCoeBCBeoACBBk','.kBCCBDDDBCCCBk.','..kBCDDDDDCCBk..','...kCDkkkDCCk...','....kDkkkDDk....','.....kDDDDk.....','......kCCk......','.......kk.......')
   if(i===27)T(0,0,'..kk........kk..','.kweekk..kkeewk.','.keecckkkkcceek.','.kecckgyygkccek.','..kkkgyhyygkkk..','...kyykkykkyk...','..kkylkgyklgkk..','..kckyyyygykck..','..kckkkkkkkkck..','...kgyyygyygk...','....kkkkkkkk....','.....kggyyk.....','......kkkk......','.......kyk......','........k.......')
   if(i===28){
       for(let n=0;n<6;n++){
           let a=n*P/3,x=Math.sin(a),y=Math.cos(a);S.line(7,7,7+x*7,7+y*7,'d');
           S.line(8,7,8+x*7,7+y*7,'e');for(let j of [-1,1])S.line(7+4*x,7+4*y,7+5*x+2*y*j,7+5*y-2*x*j,'e')
       }
       S.star(7,7,2,'w','w')
   }
   if(i===29)T(1,0,'.....kkkk.....','....kykkyk....','....kykkyk....','..kkyyyyyykk..','.kyggyhggggyk.','..kukkllkkuk..','..kyklollkyk..','..kyloooolyk..','..kylohgloyk..','..kylghhglyk..','..kylohhloyk..','..kuallllauk..','.kygyyyyyyggk.','..kkkkkkkkkk..')
   if(i===30)T(0,1,'..kkkk....kkkk..','.kolllk..klllok.','kohhollkkloooolk','kohhollollooollk','koolllllllllllak','klllllllllllllak','.kallllllllllak.','..kallllllllak..','...kallllllak...','....kallllak....','.....kallaak....','......kaak......','.......kk.......')
   if(i===31){
       let points=[];for(let j=0;j<10;j++){let a=j*P/5,r=j%2?3.8:7.85;points.push(7.5+r*Math.sin(a),7.6-r*Math.cos(a))}
       S.poly('y',...points);S.path('h',0,5,5,5,8,0,10,5,15,5);S.poly('g',8,1,8,9,3,14,5,9,1,6,6,6);S.star(7,7,2,'h','w')
   }
   if(!S.pixels.some(p=>p!==0))throw Error('Empty icon '+i);
   for(let y=0;y<16;y++)for(let x=0;x<16;x++)A.dot((i%8)*16+x,Math.floor(i/8)*16+y,S.pixels[y*16+x]);
}
A.png(out('Icons.png'))
writeFileSync(new URL('Icons.json',import.meta.url),JSON.stringify({columns:8,origin:'top-left',cell:16,items:names},null,2)+'\n')
