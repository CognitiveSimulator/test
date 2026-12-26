import {Surface,reset,rnd,pick,mix,out} from './ink.mjs'
const W=1600, H=960, CX=800, CY=480;
const S=new Surface(W,H,'11152c'),P=Math.PI,T=2*P,sin=Math.sin,cos=Math.cos;
reset(51256);
const N='191e35', M='212842', B='2c354f', H1='394761', G='725f5c', L='475b76';

// 1. Flagstone masonry covering full 1600x960 expanse (calm, cohesive value range for figure-ground clarity)
for(let j=0;j<H/16+1;j++)for(let i=-1;i<=W/16;i++){
    const x=i*16+(j%2)*8, y=j*16;
    S.at(x,y);
    let v=pick(['222b44','242d47','212a42','262f4a','252e48','27314c']);
    S.box(0,0,16,16,'1a2238');
    S.box(0,0,15,15,v);
    S.line(1,0,13,0,mix(v,'7c98b3',.07));
    S.line(0,1,0,13,mix(v,'7c98b3',.04));
    S.dot(0,0,'1a2238'); S.dot(14,14,'1a2238');
    if(rnd(0,12)===0) S.path('1c243c',1,0,5,4,5,6,8,9);
    if(rnd(0,8)===0) S.box(rnd(1,9),rnd(4,12),rnd(2,6),1,'2f3954');
    if(rnd(0,16)===0) S.path('323c56',5,7,7,5,9,7,7,9,5,7);
}

// 2. Organic moss & weathered stone patches across outer aisles
for(let i=0;i<1600;i++){
    let x=rnd(0,W-1), y=rnd(0,H-1);
    if(Math.hypot(x-CX,(y-CY)*1.25)<210) continue;
    S.at(x,y);
    for(let j=0;j<8;j++)
        S.box(rnd(-9,9),rnd(-7,7),rnd(2,6),rnd(1,3),pick(['263a4c','2d414e','2a3c4a']));
}

// 3. Cardinal stone avenues & diagonal causeways linking center to 4 courtyards
S.at(CX,CY);
for(const s of [-1,1]){
    // East-West grand boulevard
    for(const [dy,col] of [[24,'1e2740'],[23,'3e4c68'],[18,'485773'],[17,'242d47']]){
        S.line(170*s,dy,745*s,dy,col);
        S.line(170*s,-dy,745*s,-dy,col);
    }
    for(let x=200;x<730;x+=48){
        S.box(x*s-2,-20,4,3,'4f617f');
        S.box(x*s-2,18,4,3,'4f617f');
        if(x%96===0) S.box(x*s-3,-2,6,4,'6e646c');
    }
    // North-South grand boulevard
    for(const [dx,col] of [[24,'1e2740'],[23,'3e4c68'],[18,'485773'],[17,'242d47']]){
        S.line(dx,142*s,dx,418*s,col);
        S.line(-dx,142*s,-dx,418*s,col);
    }
    for(let y=168;y<410;y+=44){
        S.box(-20,y*s-2,3,4,'4f617f');
        S.box(18,y*s-2,3,4,'4f617f');
    }
}

// 4. Four outer sanctuary sub-plazas with star mosaics
const plazas = [[-420,-220],[420,-220],[-420,220],[420,220]];
for(const [px,py] of plazas){
    S.at(CX+px,CY+py);
    // Etched pathways connecting toward center
    const sx = px<0?1:-1, sy = py<0?1:-1;
    S.path('202943',0,0,sx*150,0,sx*210,sy*60);
    S.path('3f4f6b',0,1,sx*150,1,sx*210,sy*60+1);
    S.path('202943',0,0,0,sy*110,sx*80,sy*165);
    S.path('3f4f6b',1,0,1,sy*110,sx*80+1,sy*165);
    // Outer plaza floor border & celestial diamond
    for(const [r,col] of [[108,M],[106,H1],[102,N],[100,B],[66,H1],[63,N],[36,G],[34,B]])
        S.arc(0,0,r,Math.round(r*.78),col);
    S.path('212841',-76,0,0,-58,76,0,0,58,-76,0);
    S.path('435470',-72,0,0,-54,72,0,0,54,-72,0);
    S.path('6a6875',-26,0,-6,-6,0,-22,6,-6,26,0,6,6,0,22,-6,6,-26,0);
    for(let n=0;n<16;n++){
        let a=n*T/16, x=cos(a), y=sin(a)*.78;
        S.line(100*x,100*y,(n%2?94:86)*x,(n%2?94:86)*y,n%2?'485572':'998070');
        if(n%4===0) S.dot(82*x,82*y,'d4a973');
    }
    S.star(0,0,5,'806d6e','c9a77c');
}

// 5. Grand Central Celestial Astrolabe at (800,480)
S.at(CX,CY);
const orbit=(r,c,a=0,b=T)=>S.arc(0,0,r,Math.round(r*.79),c,a,b);
for(const [r,col] of [[212,N],[209,H1],[204,M],[186,B],[178,G],[175,N],[172,H1],[146,N],[144,H1],[140,B],[128,G],[125,N],[123,B],[86,B],[82,H1],[79,N],[46,H1],[42,M]])
    orbit(r,col);
for(let n=0;n<64;n++){
    let a=n*T/64, x=cos(a), y=sin(a)*.79;
    let rr=n%4?168:158;
    S.line(175*x,175*y,rr*x,rr*y,n%4?'485572':'91756b');
    if(n%4===0){
        let u=sin(a), v=cos(a)*.79;
        S.path(n%8?H1:G,154*x,154*y,134*x-5*u,134*y+5*v,116*x,116*y,134*x+5*u,134*y-5*v,154*x,154*y);
        S.line(144*x,144*y,122*x,122*y,'5a6a84');
        S.dot(134*x,134*y,'d4ab78');
    }
    if(n%8===0){
        let b=a+P/8, l=n%16?108:138;
        S.path('435269',l*x,l*y,50*cos(b),39*sin(b),26*x,26*y);
        S.path('4b5f7a',l*x,l*y,50*cos(a-P/8),39*sin(a-P/8),26*x,26*y);
        S.line(l*x,l*y,44*x,44*y,'4d5b76');
    }
}

// 6. Subtle radial ambient light around center & 4 sub-plazas
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    let v=Math.max(0,1-Math.hypot(x-CX,(y-CY)*1.32)/360);
    for(const [px,py] of plazas){
        v=Math.max(v,.65*Math.max(0,1-Math.hypot(x-(CX+px),(y-(CY+py))*1.3)/200));
    }
    if(v>0) S.pixels[x+y*W]=mix(S.pixels[x+y*W],'57839a',Math.floor(v*9)/46);
}

// 7. Stepped Perimeter Battlements on all 4 edges of the 1600x960 map
S.at(0,0);
for(const j of [-1,1]){
    let x=j<0?0:W-24;
    for(let y=0;y<H;y+=24){
        S.box(x,y,24,24,'151b30');
        S.box(x+2,y+1,20,21,'384661');
        S.box(x+4,y+3,15,16,'26334c');
        S.box(x+4,y+1,15,1,'5b6f89');
        if(y%96===0) S.box(x+9,y+8,6,6,'6d6673');
    }
    let y=j<0?18:H-34;
    for(let x=0;x<W;x+=24){
        S.box(x,y,24,18,'11182c');
        S.box(x+1,y+1,22,12,'384763');
        S.box(x+2,y+4,20,8,'2a3450');
        S.box(x+3,y+1,18,1,'5a6e86');
        if(x%72===0) S.box(x+10,y+4,4,4,'94816f');
    }
}
// Vignette shadow right along the outer battlements
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    let v=Math.max(
        Math.max(0,(44-y)/42),
        Math.max(0,(y-(H-48))/46),
        Math.max(0,(36-x)/36),
        Math.max(0,(x-(W-36))/36)
    );
    if(v>0) S.pixels[x+y*W]=mix(S.pixels[x+y*W],'0d1024',Math.floor(Math.min(1,v)*10)/15);
}

// 8. Arcane bushes, crystals, and lanterns framing borders & courtyards
function bush(x,y){
    S.at(x,y); S.disc(0,0,9,4,'162236');
    for(let j=0;j<14;j++){
        let u=rnd(-7,7), v=rnd(-4,2), r=rnd(2,6);
        S.line(u,v,u+(u<0?-2:2),v-r,pick(['194252','205962','236670','203448']));
        S.dot(u+(u<0?-2:2),v-r,pick(['3d857b','2f7372','265d68']));
    }
    if(rnd(0,3)===0) S.tile(-1,-6,['.o..','oyg.','.y..']);
}
function crystal(x,y){
    S.at(x,y);
    S.disc(0,3,8,3,'141a30');
    S.tile(-5,-14,[
        '....e....',
        '...ewe...',
        '...dde...',
        '..cddde..',
        '..ccdde.e',
        '.bccddew.',
        '.bbccddd.',
        '.bbccdde.',
        '..bbccdd.',
        '..kbbcck.',
        '...kkkk..'
    ]);
}
function lantern(x,y){
    S.at(x,y);
    S.disc(2,6,14,5,'14182d');
    S.box(-12,-2,25,9,'182035'); S.box(-11,-4,23,6,'465069'); S.box(-9,-3,19,4,'615969');
    S.box(-8,-17,17,17,'17223b'); S.box(-7,-16,14,15,'30405c'); S.box(-6,-15,2,14,'55647b');
    S.box(-9,-17,19,4,'a9754d'); S.box(-10,-19,21,4,'1b253e'); S.box(-9,-18,19,2,'52677c');
    S.tile(-3,-11,['...v...','..vyv..','.vymyv.','vympmyv','.vymyv.','..vyv..','...v...']);
    S.tile(-6,-36,[
        '......p......','.....pep.....','.....pep.....','....pmep.....','....mwep..m..',
        '..mmpweppm...','..mpwweppm...','.jmpwwweppm..','.jmpwwwwpem..','.jmppwwepmm..',
        '..jmppppmjj..','..yyyyyyyyy..','.vghgyyyggyv.','..vyyvvvyyv..','...vygygv....',
        '....vyyv.....','.....vv......'
    ]);
}

// Scatter foliage along all 4 perimeter borders
for(let i=0;i<280;i++){
    if(i%2===0) bush(rnd(14,W-14),pick([rnd(18,40),rnd(H-42,H-18)]));
    else bush(pick([rnd(2,24),rnd(W-24,W-2)]),rnd(24,H-24));
}
// Crystals around borders & corners
for(const [x,y] of [[56,64],[W-56,64],[56,H-56],[W-56,H-56],[CX-300,48],[CX+300,48],[CX-300,H-44],[CX+300,H-44],[42,CY-190],[42,CY+190],[W-42,CY-190],[W-42,CY+190]])
    crystal(x,y);

// Perimeter lanterns at rhythmic intervals
for(let x=140;x<W;x+=264){ lantern(x,44); lantern(x,H-26); }
for(let y=170;y<H-100;y+=205){ lantern(20,y); lantern(W-20,y); }
// Inner landmark lanterns framing the central boulevard & outer plazas
for(const [x,y] of [[CX-230,CY-150],[CX+230,CY-150],[CX-230,CY+155],[CX+230,CY+155]])
    lantern(x,y);

S.at(0,0);
S.png(out('Arena.png'));

// Dusk (stage 6-10) & Jade (stage 11-15) chapters (calibrated low-glare tones)
for (const [name,tones,glow] of [
    ['Dusk',['141124','302440','5a415b','8f6460','c99b78'],'e8ad6a'],
    ['Jade',['091626','142c3e','265859','488e7c','8ad6bc'],'6de0cc']
]) {
    let floor=new Surface(W,H);
    for(let i=0;i<S.pixels.length;i++){
        const c=S.pixels[i],r=c>>>24,g=(c>>>16)&255,b=(c>>>8)&255;
        let value=Math.min(3.99,Math.max(0,((r+2*g+b)*.25-21)/34)),k=Math.floor(value);
        floor.pixels[i]=mix(c,mix(tones[k],tones[k+1],value-k),.78);
    }
    floor.at(CX,CY);
    for(let n=0;n<8;n++){
       const a=n*T/8;
       floor.arc(0,0,174,137,mix(tones[1],glow,.44),a-.05,a+.05);
       floor.star(134*cos(a),106*sin(a),2,mix(tones[1],glow,.5),glow);
    }
    for(const [px,py] of plazas){
        floor.at(CX+px,CY+py);
        floor.star(0,0,4,mix(tones[1],glow,.52),glow);
    }
    floor.png(out('Arena'+name+'.png'));
}
