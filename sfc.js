'use strict';
// SXF feature comments are parsed locally. No drawing is sent to a server.
window.sfcToPng=async file=>{
 const fail=msg=>{const e=Error(msg);e.userMessage=msg;throw e}
 if(file.size>30*1024*1024)fail('SFCは30MB以下の図面を指定してください。')
 const text=new TextDecoder('shift-jis').decode(await file.arrayBuffer())
 if(!text.startsWith('ISO-10303-21;'))fail('SFC形式を確認してください。')
 const defs=new Map(),parts=[],widths=[], shapes=[],warnings=new Set()
 let pending=[]
 const rad=v=>v*Math.PI/180
 const num=v=>{const n=Number(v);if(!Number.isFinite(n))fail('SFCの数値が不正です。');return n}
 const ignored=new Set(['layer_feature','drawing_sheet_feature','drawing_attribute_feature','pre_defined_colour_feature','user_defined_colour_feature','user_defined_font_feature','pre_defined_font_feature','text_font_feature','composite_curve_org_feature'])
 let count=0
 for(const match of text.matchAll(/#\d+\s*=\s*(\w+)\((.*?)\)\s*SXF\d*\*\//gs)){
  if(++count>150000)fail('SFCの図形数が多すぎます。')
  const kind=match[1],p=[]
  // SXF strings use backslash-quoted delimiters. Numeric lists use plain quotes.
  const token=/\\'((?:[^\\]|\\(?!'))*)\\'|'([^']*)'/gs
  for(const v of match[2].matchAll(token))p.push(v[1]??v[2])
  if(kind==='width_feature'){widths.push(num(p[0]));continue}
  if(kind==='composite_curve_org_feature'){
   // This defines a reusable hatch boundary, rather than placing it.
   pending=[];warnings.add('複合曲線・ハッチ境界');continue
  }
  if(kind==='sfig_org_feature'){
   if(defs.has(p[0]))fail('同名の部分図があるSFCには未対応です。')
   defs.set(p[0],pending)
   if(p[1]==='2')parts.push(p[0])
   pending=[];continue
  }
  if(kind==='sfig_locate_feature'){
   const [,name,x,y,a,sx,sy]=p
   pending.push({ref:name,m:new DOMMatrix().translate(num(x),num(y)).rotate(num(a)).scale(num(sx),num(sy))})
   continue
  }
  if(ignored.has(kind))continue
  if(kind==='externally_defined_hatch_feature'){warnings.add('ハッチング');continue}
  const v=p.map(x=>Number(x))
  const style={width:widths[v[3]-1]||.13}
  if(kind==='line_feature'){
   pending.push({...style,pts:[[v[4],v[5]],[v[6],v[7]]]})
  }else if(kind==='polyline_feature'){
   const x=p[5].replace(/[()]/g,'').split(',').map(num),y=p[6].replace(/[()]/g,'').split(',').map(num)
   if(x.length!==num(p[4])||x.length!==y.length)fail('折線の頂点数が一致しません。')
   pending.push({...style,pts:x.map((a,i)=>[a,y[i]])})
  }else if(['circle_feature','arc_feature','ellipse_feature'].includes(kind)){
   let cx=v[4],cy=v[5],rx=v[6],ry=kind==='ellipse_feature'?v[7]:rx,rotation=kind==='ellipse_feature'?rad(v[8]):0
   let begin=0,span=Math.PI*2
   if(kind==='arc_feature'){
    begin=rad(v[8]);span=(rad(v[9])-begin+Math.PI*2)%(Math.PI*2)
    if(v[7]===1)span=span-Math.PI*2
    else if(v[7]!==0)fail('円弧の方向指定に未対応です。')
   }
   const n=Math.max(8,Math.ceil(Math.abs(span)*48)),pts=[]
   for(let i=0;i<=n;i++){
    const t=begin+span*i/n,x=rx*Math.cos(t),y=ry*Math.sin(t)
    pts.push([cx+x*Math.cos(rotation)-y*Math.sin(rotation),cy+x*Math.sin(rotation)+y*Math.cos(rotation)])
   }
   pending.push({...style,pts})
  }else if(kind==='text_string_feature'){
   if(v[13]!==1||v[12]!==5||Math.abs(v[11])>1e-9)warnings.add('文字の配置・傾き')
   pending.push({text:p[3],x:v[4],y:v[5],height:v[6],width:v[7],angle:v[9]})
  }else fail('このSFCの「'+kind+'」には未対応です。CADからPNGに書き出してください。')
 }
 if(!count)fail('SFCの図形が見つかりません。')
 function expand(items,m,stack=[]){
  for(const s of items){
   if(s.ref){
    if(stack.includes(s.ref)||stack.length>20||!defs.has(s.ref))fail('部分図の参照を解決できません。')
    expand(defs.get(s.ref),m.multiply(s.m),[...stack,s.ref]);continue
   }
   if(shapes.length>150000)fail('SFCの展開後の図形が多すぎます。')
   shapes.push({...s,m})
  }
 }
 if(parts.length>1)fail('複数の部分図があるSFCは、対象部分図だけをCADから書き出してください。')
 expand(parts.length?defs.get(parts[0]):pending,new DOMMatrix())
 if(warnings.size&&!confirm('SFCを簡易表示します。'+[...warnings].join('・')+'の表示は省略または近似です。CAD原図と比較してから位置を確認してください。続けますか？'))fail('取り込みを中止しました。')
 return renderCadShapes(shapes,file.name,.001)
}
window.renderCadShapes=async(shapes,name,unit)=>{
 const fail=msg=>{const e=Error(msg);e.userMessage=msg;throw e}
 const rad=v=>v*Math.PI/180
 const pts=[]
 for(const s of shapes){
  const textWidth=s.width||Math.max(1,String(s.text).length)*s.height
  const angle=rad(s.angle||0),co=Math.cos(angle),si=Math.sin(angle)
  const a=s.pts||[[0,-s.height*.3],[textWidth,-s.height*.3],[0,s.height],[textWidth,s.height]].map(([x,y])=>[s.x+x*co-y*si,s.y+x*si+y*co])
  for(const [x,y] of a){
   const q=s.m.transformPoint({x,y})
   if(!Number.isFinite(q.x)||!Number.isFinite(q.y))fail('図形座標が不正です。')
   pts.push([q.x,q.y])
  }
 }
 if(!pts.length)fail('表示可能な図形がありません。')
 let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
 for(const [x,y] of pts){left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y)}
 const range=Math.max(right-left,top-bottom)
 if(!Number.isFinite(range)||range<=0)fail('図面の範囲が不正です。')
 const margin=range*.01
 left-=margin;top+=margin
 const scale=4000/(range+2*margin)
 const c=document.createElement('canvas')
 c.width=Math.ceil((right-left+margin)*scale);c.height=Math.ceil((top-bottom+margin)*scale)
 const ctx=c.getContext('2d')
 ctx.setTransform(scale,0,0,-scale,-left*scale,top*scale)
 for(const s of shapes){
  ctx.save();ctx.transform(s.m.a,s.m.b,s.m.c,s.m.d,s.m.e,s.m.f)
  ctx.strokeStyle=ctx.fillStyle='#243c3a'
  const size=Math.hypot(s.m.a,s.m.b)*scale
  if(s.pts){
   ctx.lineWidth=Math.max(s.width,1/size);ctx.beginPath()
   s.pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke()
  }else{
   ctx.translate(s.x,s.y);ctx.rotate(rad(s.angle));ctx.scale(1,-1)
   ctx.font=s.height+'px sans-serif';ctx.textBaseline='alphabetic'
   ctx.fillText(s.text,0,0,s.width>0?s.width:undefined)
  }
  ctx.restore()
 }
 const blob=await new Promise(ok=>c.toBlob(ok,'image/png'))
 if(!blob)fail('SFCの画像変換に失敗しました。')
 return {shapes,extent:[left+margin,bottom,right,top-margin],file:new File([blob],name.replace(/\.[^.]+$/,'.png'),{type:'image/png'}),unit,
  coordinate:(x,y)=>[left+x/scale,top-y/scale],bounds:[left,top-c.height/scale,left+c.width/scale,top],width:c.width,height:c.height}
}
