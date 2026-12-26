import {Surface,reset,rnd,pick,mix,out} from './ink.mjs'
const S=new Surface(640,360,'11152c'),P=Math.PI,T=2*P, sin=Math.sin,cos=Math.cos;
reset(51256);
const N='1c2039', M='252d4a', B='333d59', H='41516b', G='7a6c6d';
for(let j=0;j<23;j++)for(let i=-1;i<=40;i++){
    const x=i*16+(j%2)*8,y=j*16;
    S.at(x,y)
    let v=pick(['2a334d','28324d','29324a','2c3651','2c3550','2c3550']);
    S.box(0,0,16,16,'222a45');
    S.box(0,0,15,15,v);S.line(1,0,13,0,mix(v,'88a4bd',.095));S.line(0,1,0,13,mix(v,'88a4bd',.06));
    S.dot(0,0,'222a45');S.dot(14,14,'222a45')
    if(rnd(0,11)===0)S.path('232c46',1,0,5,4,5,6,7,8)
    if(rnd(0,7)===0)S.box(rnd(1,9),rnd(4,12),rnd(2,5),1,'37415b')
    if(rnd(0,12)===0)S.path('38415a',5,7,7,5,9,7,7,9,5,7)
}
for(let i=0;i<440;i++){
    let x=rnd(0,639),y=rnd(0,359);
    if(x>81 && x<550 && y>82 && y<270)continue;
    S.at(x,y);
    for(let j=0;j<9;j++){
        S.box(rnd(-8,8),rnd(-7,7),rnd(2,6),rnd(1,3),pick(['293c4d','2f424e','2c3d4a']));
    }
}
// Directions etched into the slabs carry the eye towards the portal.
const dx=320,dy=175;
S.at(dx,dy)
for(let j of [-1,1])for(let h of [-1,1]){
    for(let [d,col] of [[0,'1f2941'],[1,'3b455e'],[5,'3f485e']]) {
        S.path(col,60*j,0,110*j,h*(50+d),196*j,h*(50+d),221*j,h*(25+d),331*j,h*(25+d));
        S.path(col,85*j,0,95*j,h*(10+d),201*j,h*(10+d),211*j,h*d);
    }
    let x=234*j,y=75*h;
    S.path('222841',x-33,y,x,y-25,x+33,y,x,y+25,x-33,y)
    S.path('3a4963',x-31,y,x,y-23,x+31,y,x,y+23,x-31,y)
    S.path('47536a',x-13,y,x-3,y-3,x,y-12,x+3,y-3,x+13,y,x+3,y+3,x,y+11,x-3,y+3,x-13,y)
    for(let c=0;c<5;c++)S.box(x-2-4*j*c,y-32*h,2,1,B)
}
const orbit=(r,c,a=0,b=T)=>S.arc(0,0,r,Math.round(r*.79),c,a,b)
for(let [r,col] of [[161,M],[159,H],[155,N],[154,H],[150,B],[121,N],[120,H],[118,B],[110,G],[108,N],[107,B],[71,B],[68,H],[66,N],[39,H],[36,M]])orbit(r,col);
for(let n=0;n<64;n++){
    let a=n*T/64,x=cos(a),y=sin(a)*.79;
    let rr=n%4?149:143;
    S.line(154*x,154*y,rr*x,rr*y,n%4?'485572':'826968');
    if(n%4===0){
        let u=sin(a),v=cos(a)*.79;
        S.path(n%8?H:G,135*x,135*y,117*x-4*u,117*y+4*v,101*x,101*y,117*x+4*u,117*y-4*v,135*x,135*y);
        S.line(125*x,125*y,107*x,107*y,'56637b')
        S.dot(117*x,117*y,'bb956e')
    }
    if(n%8===0){
        let b=a+P/8,l=n%16?94:119;
        S.path('435269',l*x,l*y,43*cos(b),34*sin(b),23*x,23*y)
        S.path('465972',l*x,l*y,43*cos(a-P/8),34*sin(a-P/8),23*x,23*y);
        S.line(l*x,l*y,38*x,38*y,'44506a')
    }
}
for(let y=0;y<360;y++)for(let x=0;x<640;x++){
    let v=Math.max(0,1-Math.hypot(x-320,(y-175)*1.39)/300);
    S.pixels[x+y*640]=mix(S.pixels[x+y*640],'57839a',Math.floor(v*9)/48)
}
// Stepped garden ruins, links to raised battlements on all four sides.
S.at(0,0);
for(let j of [-1,1]) {
    let x=j<0?0:619;
    for(let y=0;y<360;y+=24){
        S.box(x,y,21,24,'161c32');S.box(x+2,y+1,17,21,'35425b');S.box(x+3,y+3,13,16,'26334c');S.box(x+3,y+1,13,1,'52647a')
    }
    let y=j<0?30:313;
    for(let x=0;x<640;x+=24){
        S.box(x,y,24,13,'12192d');S.box(x+1,y+1,22,9,'35445e');S.box(x+2,y+3,20,6,'2b334e');S.box(x+4,y+1,15,1,'536579')
        if(x%72===0)S.box(x+11,y+3,2,3,'8c7b6b')
    }
}
for(let y=0;y<360;y++)for(let x=0;x<640;x++){
    let v=Math.max(0,Math.min(1,(45-y)/40,(x+3)/7),Math.min(1,(y-302)/35));
    if(v>0)S.pixels[x+y*640]=mix(S.pixels[x+y*640],'101329',Math.floor(v*12)/14)
}
function bush(x,y) {
    S.at(x,y);S.disc(0,0,8,4,'182539')
    for(let j=0;j<13;j++){
        let u=rnd(-6,6),v=rnd(-4,2),r=rnd(2,5);
        S.line(u,v,u+(u<0?-2:2),v-r,pick(['194252','205962','22616b','203448']));
        S.dot(u+(u<0?-2:2),v-r,pick(['36756d','2e696b','265965']))
    }
    if(rnd(0,4)===0)S.tile(-1,-6,['.o..','oyg.','.y..'])
}
for(let i=0;i<126;i++){
    if(i%2===0)bush(rnd(0,639),pick([rnd(22,40),rnd(312,330)]))
    else bush(pick([rnd(-4,18),rnd(620,643)]),rnd(30,328))
}
function lantern(x,y) {
    S.at(x,y);
    S.disc(2,6,14,5,'14182d');
    S.box(-12,-2,25,9,'182035');S.box(-11,-4,23,6,'465069');S.box(-9,-3,19,4,'615969');
    S.box(-8,-17,17,17,'17223b');S.box(-7,-16,14,15,'30405c');S.box(-6,-15,2,14,'55647b');
    S.box(-9,-17,19,4,'a9754d');S.box(-10,-19,21,4,'1b253e');S.box(-9,-18,19,2,'52677c')
    S.tile(-3,-11,['...v...','..vyv..','.vymyv.','vympmyv','.vymyv.','..vyv..','...v...'])
    S.tile(-6,-36,['......p......','.....pep.....','.....pep.....','....pmep.....','....mwep..m..','..mmpweppm...','..mpwweppm...','.jmpwwweppm..','.jmpwwwwpem..','.jmppwwepmm..','..jmppppmjj..','..yyyyyyyyy..','.vghgyyyggyv.','..vyyvvvyyv..','...vygygv....','....vyyv.....','.....vv......'])
}
for(let x of [18,163,477,622])for(let y of [50,321])lantern(x,y)
for(let x of [13,626])for(let y of [123,243])lantern(x,y)
S.at(0,0);
S.png(out('Arena.png'))
// Each chapter shifts the stone and foliage palette without changing gameplay landmarks.
for (const [name,tones,glow] of [
    ['Dusk',['161329','392b49','71526b','bc826e','fcc88d'],'fabc70'],
    ['Jade',['09182c','173447','31706d','63b69c','b7ffe0'],'7cf0db']
]) {
    let floor=new Surface(640,360);
    for(let i=0;i<S.pixels.length;i++){
        const c=S.pixels[i],r=c>>>24,g=(c>>>16)&255,b=(c>>>8)&255;
        let value=Math.min(3.99,Math.max(0,((r+2*g+b)*.25-21)/34)),k=Math.floor(value);
        floor.pixels[i]=mix(c,mix(tones[k],tones[k+1],value-k),.78)
    }
    floor.at(320,175);
    for(let n=0;n<8;n++){
       const a=n*T/8;
       floor.arc(0,0,153,121,mix(tones[1],glow,.40),a-.05,a+.05);
       floor.star(117*cos(a),92*sin(a),1,mix(tones[1],glow,.46),glow)
    }
    floor.png(out('Arena'+name+'.png'))
}
