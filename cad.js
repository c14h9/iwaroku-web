'use strict';
window.readCad=async file=>{
 const fail=s=>{const e=Error(s);e.userMessage=s;throw e}
 if(file.size>120*1024*1024)fail('図面は120MB以下を指定してください。')
 if(/\.sfc$/i.test(file.name))return sfcToPng(file)
 let buffer=await file.arrayBuffer(),source
 if(/\.dwg$/i.test(file.name)){
  if(!/^AC\d{4}/.test(new TextDecoder().decode(buffer.slice(0,6))))fail('DWG形式を確認してください。')
  const {LibreDwg}=await import('./cad-dwg.js')
  const lib=await LibreDwg.create(new URL('./',location.href).href)
  const dxf=lib.dwg_write_dxf(buffer)
  if(!dxf)fail('このDWGは読み込めません。CADでDXFまたはSFCとして保存してください。')
  buffer=dxf.buffer.slice(dxf.byteOffset,dxf.byteOffset+dxf.byteLength)
 }
 if(!/\.(dwg|dxf)$/i.test(file.name))fail('DWG・DXF・SFCの図面を指定してください。')
 source=new TextDecoder('shift-jis').decode(buffer)
 const version=source.match(/\$ACADVER\s+1\s+(AC\d+)/)?.[1]
 if(version&&Number(version.slice(2))>=1021)source=new TextDecoder('utf-8').decode(buffer)
 if(source.startsWith('AutoCAD Binary DXF'))fail('バイナリDXFは未対応です。ASCII DXFとして保存してください。')
 const db=new DxfParser().parseSync(source)
 if(!db?.entities?.length)fail('モデル空間に図形がありません。')
 const units={1:.0254,2:.3048,4:.001,5:.01,6:1,7:1000}
 const unit=units[db.header.$INSUNITS]||null
 const shapes=[],omitted=new Map()
 const xy=p=>[p.x,p.y],deg=a=>a*180/Math.PI
 const clean=s=>String(s||'').replace(/\\U\+([\dA-Fa-f]{4})/g,(_,n)=>String.fromCharCode(parseInt(n,16))).replace(/\\P/g,' ').replace(/\\[A-Za-z][^;]*;/g,'').replace(/[{}]/g,'')
 const add=(pts,m)=>shapes.push({pts,m,width:0})
 function expand(es,m,depth=0){
  if(depth>20||shapes.length>200000)fail('図面の図形数またはブロック階層が多すぎます。')
  for(const e of es){
   if(e.paperSpace||e.visible===false)continue
   const layer=db.tables?.layer?.layers?.[e.layer]
   if(layer&&(layer.visible===false||layer.frozen))continue
   const ext=e.extrusionDirection
   if(ext&&(Math.abs(ext.x)>1e-9||Math.abs(ext.y)>1e-9||ext.z!==1))fail('傾いた座標軸を持つ図形には未対応です。')
   if(e.type==='INSERT'){
    const block=db.blocks?.[e.name]
    if(!block?.entities){omitted.set('外部参照',1);continue}
    const p=e.position,o=block.position||{x:0,y:0}
    if((e.rowCount||1)>1||(e.columnCount||1)>1)fail('配列ブロックには未対応です。')
    expand(block.entities,m.translate(p.x,p.y).rotate(e.rotation||0).scale(e.xScale??1,e.yScale??1).translate(-o.x,-o.y),depth+1)
   }else if(['LINE','LWPOLYLINE','POLYLINE'].includes(e.type)){
    const verts=e.vertices,pts=[]
    const n=verts.length
    for(let i=0;i<n;i++){
     const p=verts[i],q=verts[(i+1)%n]
     pts.push(xy(p))
     if(p.bulge&&(i<n-1||e.shape)){
      const b=p.bulge,dx=q.x-p.x,dy=q.y-p.y,theta=4*Math.atan(b)
      const cx=(p.x+q.x)/2-dy*(1-b*b)/(4*b),cy=(p.y+q.y)/2+dx*(1-b*b)/(4*b)
      const a=Math.atan2(p.y-cy,p.x-cx),r=Math.hypot(p.x-cx,p.y-cy),steps=Math.max(2,Math.ceil(Math.abs(theta)*32))
      for(let j=1;j<steps;j++)pts.push([cx+r*Math.cos(a+theta*j/steps),cy+r*Math.sin(a+theta*j/steps)])
     }
    }
    if(e.shape)pts.push(xy(verts[0]))
    add(pts,m)
   }else if(['ARC','CIRCLE','ELLIPSE'].includes(e.type)){
    const c=e.center,start=e.startAngle||0
    const span=e.type==='CIRCLE'?Math.PI*2:((e.endAngle-start)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)||2*Math.PI
    const v=e.majorAxisEndPoint,rx=e.type==='ELLIPSE'?Math.hypot(v.x,v.y):e.radius,ry=e.type==='ELLIPSE'?rx*e.axisRatio:rx,rot=e.type==='ELLIPSE'?Math.atan2(v.y,v.x):0
    const n=Math.max(8,Math.ceil(span*48)),pts=[]
    for(let j=0;j<=n;j++){const a=start+span*j/n,x=rx*Math.cos(a),y=ry*Math.sin(a);pts.push([c.x+x*Math.cos(rot)-y*Math.sin(rot),c.y+x*Math.sin(rot)+y*Math.cos(rot)])}
    add(pts,m)
   }else if(['TEXT','MTEXT','ATTRIB','ATTDEF'].includes(e.type)){
    if(e.type==='ATTDEF')continue
    const p=e.position||e.startPoint
    if(p)shapes.push({text:clean(e.text),x:p.x,y:p.y,height:e.textHeight||e.height||1,width:0,angle:e.rotation||0,m})
   }else if(e.type==='POINT'){
    add([xy(e.position),xy(e.position)],m)
   }else omitted.set(e.type,(omitted.get(e.type)||0)+1)
  }
 }
 expand(db.entities,new DOMMatrix())
 if(omitted.size&&!confirm('次の図形は簡易表示で省略します。'+[...omitted.keys()].join('・')+'。CAD原図と表示を比較してください。続けますか？'))fail('取り込みを中止しました。')
 const result=await renderCadShapes(shapes,file.name,unit)
 result.unitCode=db.header.$INSUNITS
 return result
}
