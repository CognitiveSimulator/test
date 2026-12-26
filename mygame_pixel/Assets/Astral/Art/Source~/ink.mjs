// Authoring primitives for the integer grid. No runtime dependency.
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
export const out = file => new URL('../Resources/StarPixel/' + file, import.meta.url);
let seed = 123;
export const reset = k => seed = k;
export const rnd = (a,b) => (seed = (1664525 * seed + 1013904223) >>> 0, a+Math.floor(seed / 4294967296 * (b-a+1)));
export const pick = arr => arr[rnd(0,arr.length-1)];
const colors = {
    k:'14101d',n:'262038',q:'1b1829',s:'8c5259',t:'d9927c',f:'f7cfb2',
    b:'1b3358',c:'2b5ca8',d:'4ca3e8',e:'8fe2ff',w:'f0f7ff',
    u:'5e3418',v:'a86424',y:'e5a632',g:'ffd966',h:'fff6c4',
    i:'143d33',j:'1e7356',m:'38b87c',p:'8cf0a8',
    r:'4a1426',a:'992138',l:'e03c52',o:'ff8c7a',
    z:'2f1847',x:'63318f',V:'a05cd6',X:'dc9eff',
    A:'2d3345',B:'556078',C:'8d9cb5',D:'cbd6e6'
}
export const rgba = c => {
  if (typeof c === 'number') return c;
  const h=colors[c] || c;
  if (h=='.') return 0;
  if (!/^[a-f0-9]{6}([a-f0-9]{2})?$/i.test(h)) throw Error('bad color '+c)
  return parseInt(h.length===6 ? h+'ff' : h,16)>>>0;
}
export const mix = (a,b,f) => {
    const x=rgba(a), y=rgba(b);
    const lerp=(m,n)=> Math.round(m+(n-m)*Math.max(0,Math.min(1,f)));
    return ((lerp(x>>>24,y>>>24)<<24)+(lerp((x>>>16)&255,(y>>>16)&255)<<16)+(lerp((x>>>8)&255,(y>>>8)&255)<<8)+255)>>>0;
}
const I = Math.round;
export class Surface {
    constructor(w,h,color=0) {
        this.w=w; this.h=h; this.pixels=new Uint32Array(w*h).fill(rgba(color)); this.x=0; this.y=0;
    }
    at(x,y) {this.x=I(x); this.y=I(y); return this}
    dot(x,y,c){x=I(x)+this.x; y=I(y)+this.y; if(x>=0&&x<this.w&&y>=0&&y<this.h)this.pixels[x+y*this.w]=rgba(c)}
    box(x,y,w,h,c){
        const l=Math.max(0,I(x)+this.x),r=Math.min(this.w,I(x+w)+this.x),b=Math.min(this.h,I(y+h)+this.y),v=rgba(c);
        if(l>=r)return;
        for(let i=Math.max(0,I(y)+this.y);i<b;i++)this.pixels.fill(v,i*this.w+l,i*this.w+r)
    }
    line(x,y,u,v,c){
        x=I(x);y=I(y);u=I(u);v=I(v);
        let dx=Math.abs(u-x),dy=-Math.abs(v-y),sx=x<u?1:-1,sy=y<v?1:-1,err=dx+dy;
        for(;;){this.dot(x,y,c);if(x===u&&y===v)break;let e=2*err;if(e>=dy){err+=dy;x+=sx}if(e<=dx){err+=dx;y+=sy}}
    }
    path(c,...co){for(let i=2;i<co.length;i+=2)this.line(co[i-2],co[i-1],co[i],co[i+1],c)}
    poly(c,...co){
        const ys=co.filter((_,i)=>i%2),min=Math.min(...ys),max=Math.max(...ys);
        for(let y=Math.ceil(min);y<=max;y++){
            const xx=[];
            for(let i=0;i<co.length;i+=2){
                let j=(i+2)%co.length,x1=co[i],y1=co[i+1],x2=co[j],y2=co[j+1];
                if((y1>y)!=(y2>y))xx.push(I(x1+(y-y1)*(x2-x1)/(y2-y1)));
            }
            xx.sort((a,b)=>a-b);for(let i=0;i+1<xx.length;i+=2)this.box(xx[i],y,xx[i+1]-xx[i]+1,1,c);
        }
        this.path(c,...co,co[0],co[1]);
    }
    disc(x,y,w,h,c){
        for(let j=-h;j<=h;j++){let i=I(w*Math.sqrt(1-(j/h)**2));this.box(x-i,y+j,2*i+1,1,c)}
    }
    arc(x,y,w,h,c,a=0,b=Math.PI*2,tilt=0){
        let s=Math.sin(tilt),d=Math.cos(tilt),n=Math.max(5,Math.ceil((b-a)*Math.max(h,w)*1.4)),u,v;
        for(let j=0;j<=n;j++){
          let t=a+(b-a)*j/n,X=w*Math.cos(t),Y=h*Math.sin(t),m=x+d*X-s*Y,k=y+s*X+d*Y;
          if(j)this.line(u,v,m,k,c);u=m;v=k
        }
    }
    tile(x,y,rows){rows.forEach((r,j)=>{for(let i=0;i<r.length;i++)if(r[i]!=='.'&&r[i]!==' ')this.dot(x+i,y+j,r[i])})}
    star(x,y,r,c,core='h'){this.box(x-r,y,2*r+1,1,c);this.box(x,y-r-1,1,r*2+3,c);if(r>=3){this.box(x-1,y-1,3,3,c);this.box(x-1,y,3,1,core);this.box(x,y-1,1,3,core)}this.dot(x,y,core)}
    png(path){
        const be=n=>{let b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
        const chunk=(name,...data)=>{let buf=Buffer.concat([Buffer.from(name),...data]);return Buffer.concat([be(buf.length-4),buf,be(crc32(buf))])};
        let d=Buffer.alloc((this.w*4+1)*this.h);
        for(let y=0;y<this.h;y++)for(let x=0;x<this.w;x++)d.writeUInt32BE(this.pixels[x+y*this.w],1+y*(this.w*4+1)+x*4);
        writeFileSync(path,Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',be(this.w),be(this.h),Buffer.from([8,6,0,0,0])),chunk('IDAT',deflateSync(d,{level:9})),chunk('IEND')]))
    }
}
