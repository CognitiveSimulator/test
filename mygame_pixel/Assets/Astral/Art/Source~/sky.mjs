import {Surface,reset,rnd,pick,mix,out} from './ink.mjs';
const P=Math.PI, tau=P*2, F=Math.floor;
const S=new Surface(640,360);
reset(1591)
const sky=['0c0d21','12142f','1c1d46','26265a','342f71','4a3a83','674a99','925ba6','be729f','e48c96','ffb58c','ffdb9b'];
for(let i=0;i<sky.length;i++){
  let yy=[0,20,44,68,91,111,130,146,159,170,179,189][i];
  S.box(0,yy,640,360-yy,sky[i]);
  if(i)for(let k=0;k<22;k++){let x=rnd(0,639);S.box(x,yy-1-rnd(0,3),rnd(5,41),1,sky[i]);}
}
// A ribbon of stellar dust, several separate brightness clusters.
for(let j=0;j<1700;j++) {
    let x=rnd(0,639),y=F(142-x*.21)+rnd(-22,22)+rnd(-14,14);
    if(y<0||y>174)continue;
    let orig=S.pixels[x+y*640];
    S.box(x,y,rnd(1,3),1,mix(orig,pick(['729ff0','b498ff','6244a8']),rnd(1,4)/11));
}
for(let i=0;i<430;i++) {
    let x=rnd(0,639),y=rnd(0,155),s=rnd(0,38);
    if(s>36)S.star(x,y,rnd(1,2),pick(['d','X','e','g']));
    else S.dot(x,y,pick(['8ea1dc','fcebbb','6679bf','7185ca','c1cffa']));
}
function streak(x,y,r) {
    for(let d=r;d>=0;d--)S.box(x+d,y-F(d*.42),1,d<r*.5?2:1,mix('e','2d3164',d/r))
    S.star(x,y,2,'e','w')
}
streak(343,47,64);streak(589,70,43);streak(316,73,21);streak(120,68,38);
// Rose-gold observatory orbit, outer calibrated markers.
const cx=445,cy=137;
for(const r of [112,115,127]){
    S.arc(cx,cy,r,r,r===115?'ac7896':'634c7e',3.41,6.10);
}
for(let i=0;i<80;i++){
    let a=tau*i/80,x=Math.cos(a),y=Math.sin(a),r=i%5?117:123;
    if(y>-.21)continue;
    S.line(cx+x*113,cy+y*113,cx+x*r,cy+y*r,i%5?'ad788b':'f8bc88');
    if(!(i%5)){let X=cx+x*127,Y=cy+y*127;S.disc(X,Y,3,3,'654779');S.star(X,Y,2,'g')}
}
for(let x=0;x<640;x++)for(let y=0;y<221;y++){
    let r=Math.hypot(x-cx,y-cy);
    if(r>107)continue;
    if(r>86){let p=S.pixels[y*640+x];S.dot(x,y,mix(p,'ffac9d',.42*(1-F((r-86)/4)/5)));continue}
    const light=Math.min(1,(y-46)/135);
    S.dot(x,y,mix('fff5cd','ffab82',F(light*9)/9));
}
for(let i=0;i<95;i++){
    const x=rnd(cx-75,cx+75),y=rnd(54,183),r=rnd(2,10);
    if(Math.hypot(x-cx,y-cy)>84-r)continue;
    let c=S.pixels[y*640+x];
    S.disc(x,y,r,F(r/2),mix(c,'ec947e',.16));S.line(x-r+1,y,x+r-1,y,mix(c,'ec947e',.22));
}
S.arc(cx,cy,86,86,'fff5d3');S.arc(cx,cy,90,90,'ffd8a9',P*1.03,P*1.98);
S.arc(cx,cy,172,36,'f3ada0',P,2*P,-.32);S.arc(cx,cy,173,39,'ffd397',P,2*P,-.32);
for(const [x,y] of [[293,181],[598,85],[445,10],[369,34],[521,34]])S.star(x,y,4,'g','h')
function cloud(x,y,w,h,dark,mid,hi) {
    for(let j=0;j<3;j++){
        let z=[hi,mid,dark][j],a=y+[0,2,5][j];
        for(let i=0;i<w;i++){
            let t=i/w,hei=F(h*Math.sin(t*P)*(.61+.25*Math.sin(t*12.15)+.14*Math.cos(t*28.4)));
            if(hei>0)S.box(x+i,a-hei,1,hei,z)
        }
        for(let k=0;k<4;k++)S.box(x+rnd(-10,w-9),a+rnd(-4,3),rnd(7,54),1,z)
    }
}
for(const [x,y,w,h] of [[224,120,168,20],[274,130,110,8],[502,119,155,19],[491,127,86,7],[55,138,160,18],[83,112,158,14],[352,160,104,10],[480,160,161,16],[204,155,149,12],[15,167,138,15]])cloud(x,y,w,h,'935789','cc738e','ffae8b');
function peaks(y,amp,col,lit,phase) {
    let u=-10,v=y;
    while(u<640){
        const peak=rnd(14,61),x=u+peak,h=y-rnd(3,amp),end=x+rnd(15,57);
        S.poly(col,u,v,x,h,end,y,end,359,u,359);
        S.poly(lit,u,v,x,h,x-4,h+9,x-3,h+9,x-F(peak*.36),h+F((y-h)*.62),x-F(peak*.34),h+F((y-h)*.78),u,y+3);
        u=end-8;v=y-rnd(2,6)
    }
}
peaks(200,45,'935e90','d57b92');peaks(213,37,'6a4b82','a36091');
// Slender sunlit minarets on floating basalt shards, hung with lanterns.
function citadel(x,y,r,body,edge) {
    S.at(x,y)
    for(let i=-r;i<r;i+=5){
        let h=rnd(2,r)+F((r-Math.abs(i))*.95);
        S.box(i,0,5,h,body);S.box(i+3,1,2,F(h*.64),edge)
        if(rnd(0,5)===1){S.box(i,h,1,9,body);S.dot(i,h+11,edge)}
    }
    for(let i=-r+3;i<r;i+=6){
        let h=rnd(7,r)+F((r-Math.abs(i))*.77),w=rnd(2,4);
        if(Math.abs(i)<=3)h+=F(r*.92);
        S.box(i-w,-h,w*2+1,h,body);S.box(i+w,-h,1,h,edge);
        S.poly(body,i-w-2,-h+1,i,-h-rnd(7,16),i+w+2,-h+1);
        S.line(i,-h-13,i+w+1,-h,edge);S.box(i,-h-16,1,7,body);
        S.box(i-1,-h+3,1,4,'ffbb88');S.box(i-1,-h+11,1,2,'e38e8b');
    }
    S.box(-r-3,-1,r*2+6,3,body);S.box(-r-2,-1,r*2+4,1,edge);S.at(0,0)
}
citadel(343,175,16,'573f72','995c8a');citadel(527,165,12,'684877','a8678c');citadel(237,181,8,'5c4271','895889');citadel(604,141,10,'5d4271','94608a');
for(let i=0;i<12;i++)cloud(rnd(-110,590),rnd(203,222),rnd(99,181),rnd(11,23),'79558b','aa658c','e18c96');
peaks(243,41,'4e3b70','765085');peaks(275,50,'372e5b','65447c');
for(let i=0;i<14;i++)cloud(rnd(-120,610),rnd(253,298),rnd(102,205),rnd(11,27),'583f71','704a81','9a6090');
for(let i=0;i<9;i++){
    let x=rnd(235,640),y=rnd(187,291),r=rnd(2,5);
    S.poly('433465',x-r,y,x+r,y-1,x+r-2,y+5,x,y+9);S.line(x-r,y,x+r,y-1,'ac6b92')
}
function crystal(x,y,h,lean=0,colors=['153154','186b8b','31b6bf','85f6db','d6ffe0']) {
    let w=F(h*.23),s=F(h*.28);
    S.at(x,y)
    S.poly(colors[0],-w,0,-w+lean,-h+s,lean,-h,w+lean,-h+s,w,0);
    S.poly(colors[1],0,-1,lean+1,-h+2,w+lean-1,-h+s,w-1,0);
    S.poly(colors[2],-w+2,-1,-w+lean+1,-h+s,lean,-h+1,0,-3);
    S.poly(colors[3],-w+lean+1,-h+s,lean,-h+1,lean,-h+s+3);
    S.path(colors[4],-w+lean+1,-h+s,lean,-h,lean+w-1,-h+s-1);S.line(lean,-h+1,0,-5,colors[3]);
    S.at(0,0)
}
function pillar(x,y,h,w) {
    S.at(x,y);
    S.poly('15172e',-w,0,-w,-h+10,-w+6,-h,3,-h-3,w,-h+3,w,0);
    S.box(-w+2,-h+8,w*2-4,h-10,'2a2d54');S.box(-w+3,-h+8,3,h-10,'414172');S.box(w-4,-h+9,3,h-10,'73547c');
    for(let i=0;i<3;i++){
        let k=[-h+14,-22,-13][i];
        S.box(-w-2,k,w*2+5,6,'14182f');S.box(-w-1,k,w*2+2,2,'624870');S.box(w-3,k,4,2,'ffa988');
    }
    let k=-h+28;
    S.path('876490',0,k-6,-5,k,0,k+8,5,k,0,k-6);
    S.path('63e2d3',0,k-3,-2,k,0,k+4,2,k,0,k-3);
    S.line(0,k+11,0,-34,'5a4780');S.box(-w-8,-8,w*2+16,9,'202342');
    S.at(0,0);
}
pillar(646,271,168,18);pillar(604,259,95,10);pillar(285,251,103,10);pillar(242,251,150,18);
function chain(x1,y1,x2,y2,sag) {
    for(let i=x1;i<=x2;i+=3){
        const t=(i-x1)/(x2-x1),y=y1+t*(y2-y1)+Math.sin(P*t)*sag;
        S.box(i,y,4,3,'171831');S.box(i,y,2,1,'966188');
    }
}
chain(284,168,343,225,15);chain(534,224,605,184,15);chain(604,185,646,119,14);chain(244,130,284,167,17);
// Layered, weathered stone plinth. Engraved orbit and cardinal star motifs.
S.at(445,229);
for(let i=-120;i<120;i+=7){
    let h=rnd(14,54)+F(99-85*Math.abs(i)/120);
    S.box(i,0,8,h,'151832');S.box(i+1,0,4,h-rnd(1,12),'202346')
}
for(const [y,w,h,base,top,rim] of [[31,127,31,'12152d','363061','815276'],[23,120,30,'1b1c3b','54426c','c57d8a'],[12,110,28,'17192f','4a3d65','977389'],[-1,102,25,'24213f','746085','ffc38e']]){
    S.disc(0,y+10,w,h,base);S.disc(0,y+5,w,h,'423456');S.disc(0,y+2,w,h,base);S.disc(0,y,w,h,top);
    S.arc(0,y,w,h,rim);S.arc(0,y+4,w,h,'946071',0,P);
    for(let i=0;i<16;i++){let a=i*P/16;S.box(w*Math.cos(a),y+h*Math.sin(a)+1,2,8,base)}
}
S.disc(0,-1,93,22,'484062');S.arc(0,-1,87,20,'c1867b');S.arc(0,-1,69,16,'ffcb8d');S.arc(0,-1,46,11,'d89484');
for(let j=0;j<16;j++){
    let a=j*tau/16,x=Math.cos(a),y=Math.sin(a);
    S.line(72*x,16*y-1,89*x,21*y-1,'9a6f80');S.box(78*x-1,18*y-1,4,2,'ffca8e')
}
S.path('face94',0,-22,13,-5,81,-1,14,3,0,19,-14,3,-81,-1,-14,-5,0,-22)
S.at(0,0);
for(const side of [-1,1]){
    let X=(a)=>445+side*a;
    S.poly('10152a',X(130),237,X(235),224,X(242),360,X(69),360,X(75),319)
    for(let i=0;i<36;i++){
        let d=rnd(100,228),x=X(d),y=F(243+Math.max(0,132-d)*1.6)+rnd(-15,22),r=rnd(6,24);
        S.disc(x,y,r,F(r*.65),'19243e');S.disc(x,y-3,r-2,F(r*.65),'224052');S.arc(x,y-3,r-2,F(r*.65),'2d6366',3.28,5.13)
    }
    for(const [d,y,h,l] of [[157,240,44,5],[180,248,33,-6],[138,257,31,9],[189,260,64,-7],[131,275,44,0],[112,278,25,-5],[206,291,40,7],[97,318,25,-8]])crystal(X(d),y,h,l*side)
    for(let i=0;i<430;i++){
        let d=rnd(65,221),x=X(d),y=F(246+Math.max(0,143-d)*1.54)+rnd(0,105),w=rnd(2,9),h=rnd(3,11);
        let dark=y>295?['11152a','16213b','20354a']:['16344b','22526a','267779'];
        S.poly(dark[0],x,y,x-w,y-h,x+3,y-2);
        S.line(x,y,x-w,y-h,pick(dark));
        if(rnd(0,8)===0)S.box(x-w,y-h,2,2,pick(['p','ffd485','ff836e','45cead']))
    }
}
for(let i=0;i<640;i++){
    let t=Math.max(0,Math.min(1,(330-i)/116));
    for(let y=0;y<360;y++){
        let v=Math.max(t*.82,Math.min(.82,(y-297)/70));
        if(v>0)S.pixels[640*y+i]=mix(S.pixels[640*y+i],'080e22',Math.floor(v*19)/19)
    }
}
S.png(out('Sky.png'))
