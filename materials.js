'use strict'
function surveyPoints(records){
 const present=v=>v!=null&&String(v).trim()!==''&&Number.isFinite(Number(v))
 return records.filter(r=>present(r.緯度)&&present(r.経度)&&Math.abs(r.緯度)<=90&&Math.abs(r.経度)<=180)
 .map(r=>({id:String(r.石番号),lat:+r.緯度,lon:+r.経度,ele:present(r.標高)?+r.標高:null}))
}
function makeGpx(points){
 const body=points.map(p=>'<wpt lat="'+p.lat.toFixed(8)+'" lon="'+p.lon.toFixed(8)+'">'+
  (p.ele===null?'':'<ele>'+p.ele+'</ele>')+'<name>'+p.id+'</name></wpt>').join('\n')
 return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="岩録" xmlns="http://www.topografix.com/GPX/1/1">\n'+body+'\n</gpx>'
}
async function readSurveyZip(file,name){
 const zip=await JSZip.loadAsync(file)
 const entries=zip.file(/^(?:[^/]+\/)?記録\.json$/)
 if(entries.length!==1)throw Error('写真を含む岩録の調査ZIPを選択してください。')
 const records=JSON.parse(await entries[0].async('string'))
 if(!Array.isArray(records)||!records.length||records.some(r=>r.現場名!==name))throw Error('調査ZIPと現場名・フォルダが一致しません。')
 const prefix=entries[0].name.slice(0,-'記録.json'.length)
 for(const r of records){
  if(!valid(r,records)||!Number.isInteger(r.写真枚数)||r.写真枚数<0||r.写真枚数>Object.keys(zip.files).length)throw Error('石番号または写真枚数を確認してください。')
  r.pics=Array.from({length:r.写真枚数},(_,i)=>zip.file(prefix+'写真まとめ/'+r.石番号+'-'+(i+1)+'.jpg'))
  if(r.pics.includes(null))throw Error('石番号 '+r.石番号+' の写真が不足しています。写真付きの調査ZIPを選んでください。')
 }

 const expected=surveyPoints(records),entry=zip.file(prefix+'落石位置.gpx')
 let points=expected
 if(entry){
  const doc=new DOMParser().parseFromString(await entry.async('string'),'application/xml')
  const error='落石位置.gpxと記録.jsonが一致しません。調査ZIPを確認してください。'
  if(doc.documentElement.localName!=='gpx')throw Error(error)
  const unmatched=new Map(expected.map(p=>[p.id,p]))
  points=Array.from(doc.getElementsByTagNameNS('*','wpt'),w=>{
   const id=w.getElementsByTagNameNS('*','name')[0]?.textContent.trim()
   const p=unmatched.get(id),a=w.getAttribute('lat'),b=w.getAttribute('lon')
   if(!p||!a?.trim()||!b?.trim()||!(Math.abs(a-p.lat)<1e-7&&Math.abs(b-p.lon)<1e-7))throw Error(error)
   unmatched.delete(id)
   return {...p,lat:+a,lon:+b}
  })
  if(unmatched.size)throw Error(error)
 }
 return {records:records.map(withChoices).sort((a,b)=>a.石番号-b.石番号),points,legacy:!entry}
}

for(const [from,to] of [['crs','materialCrs'],['cadUnit','materialUnit'],['cadAxis','materialAxis']]){
 $(to).innerHTML=$(from).innerHTML
}
async function resetMaterials(name){
 for(const k of ['materialCad','materialZip',...templateInputs])$(k).value=''
 for(const k of ['materialCrs','materialUnit','materialAxis'])$(k).selectedIndex=0
 $('materialStatus').textContent=''
 const pair=await io('pics','get','excel-templates-v1').catch(()=>null)
 if(selectedSite!==name)return
 $('excelOptions').open=!pair
 $('templateState').textContent=pair?'このブラウザに保存したひな形を使用します。':'初回はExcelひな形を選択してください。'
}

function placeSurveyPoints(cad,points,code,unit,swap){
 const convert=proj4('EPSG:4326',cadProjection(code))
 const [left,bottom,right,top]=cad.bounds
 const [minX,minY,maxX,maxY]=cad.extent
 return points.map(p=>{
  let [x,y]=convert.forward([p.lon,p.lat]).map(v=>v/unit)
  if(swap)[x,y]=[y,x]
  if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('座標変換に失敗しました。座標系を確認してください。')
  return {...p,x,y,inside:x>=minX&&x<=maxX&&y>=minY&&y<=maxY,
   px:(x-left)*cad.width/(right-left),py:(top-y)*cad.height/(top-bottom)}
 })
}
async function markedPlan(cad,points){
 const canvas=document.createElement('canvas')
 canvas.width=cad.width;canvas.height=cad.height
 const ctx=canvas.getContext('2d'),img=new Image()
 ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height)
 img.src=URL.createObjectURL(cad.file)
 try{await img.decode();ctx.drawImage(img,0,0)}finally{URL.revokeObjectURL(img.src)}
 ctx.font='bold 38px sans-serif';ctx.lineWidth=6;ctx.strokeStyle='white';ctx.fillStyle='#cc132e'
 const labels=[]
 for(const {px,py,id,inside} of points){
  if(!inside)continue
  ctx.beginPath();ctx.arc(px,py,12,0,2*Math.PI);ctx.stroke();ctx.fill()
  const width=ctx.measureText(id).width
  const x=px+width+24<canvas.width?px+18:px-width-18
  let y=Math.min(canvas.height-8,Math.max(40,py+12))
  for(let i=1;i<20&&labels.some(l=>Math.abs(l.y-y)<44&&x<l.right&&x+width>l.x);i++){
   y=Math.min(canvas.height-8,Math.max(40,py+12+(py>canvas.height/2?-1:1)*44*i))
  }
  labels.push({x,right:x+width,y})
  ctx.strokeText(id,x,y);ctx.fillText(id,x,y)
 }
 const blob=await new Promise(resolve=>canvas.toBlob(resolve))
 if(!blob)throw Error('平面図の画像を作成できません。')
 return blob
}

// Write flattened geometry in the same native coordinates as the CAD reader.
function surveyDxf(cad,points){
 const chunks=[]
 const emit=(...args)=>chunks.push(args.join('\r\n')+'\r\n')
 const xy=(x,y)=>[10,x,20,y,30,0]
 const [l,b,r,t]=cad.bounds,size=Math.max(r-l,t-b)/300
 emit(0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1009',9,'$EXTMIN',...xy(l,b),9,'$EXTMAX',...xy(r,t),0,'ENDSEC')
 emit(0,'SECTION',2,'TABLES',0,'TABLE',2,'LAYER',70,3)
 for(const layer of ['0','PLAN','GPX'])emit(0,'LAYER',2,layer,70,0,62,layer==='GPX'?1:7,6,'CONTINUOUS')
 emit(0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'ENTITIES')
 for(const s of cad.shapes){
  const m=s.m
  const at=(x,y)=>xy(m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f)
  if(s.pts){
   if(s.pts.length<2)continue
   emit(0,'POLYLINE',8,'PLAN',66,1,...xy(0,0),70,0)
   for(const p of s.pts)emit(0,'VERTEX',8,'PLAN',...at(...p))
   emit(0,'SEQEND',8,'PLAN')
  }else{
   const label=String(s.text).replace(/[\x00-\x1f]/g,' ').replace(/[^\x20-\x7e]/g,c=>'\\U+'+c.charCodeAt(0).toString(16).padStart(4,'0').toUpperCase())
   if(label.trim())emit(0,'TEXT',8,'PLAN',...at(s.x,s.y),40,s.height*Math.hypot(m.a,m.b),1,label,50,(s.angle||0)+Math.atan2(m.b,m.a)*180/Math.PI)
  }
 }
 for(const {x,y,id} of points){
  emit(0,'POINT',8,'GPX',...xy(x,y),0,'CIRCLE',8,'GPX',...xy(x,y),40,size)
  emit(0,'TEXT',8,'GPX',...xy(x+size*1.4,y),40,size*2,1,id)
 }
 emit(0,'ENDSEC',0,'EOF')
 return chunks.join('')
}

$('makeMaterials').onclick=async()=>{
 const name=selectedSite,file=$('materialCad').files[0],zip=$('materialZip').files[0]
 const code=Number($('materialCrs').value),specified=Number($('materialUnit').value),swap=$('materialAxis').value==='ne'
 const status=msg=>{if(selectedSite===name)$('materialStatus').textContent=msg}
 if(!file||!zip||!code)return status('平面図・調査ZIP・座標系を指定してください。')
 const inputs=$('materials').querySelectorAll('input,select,button')
 inputs.forEach(el=>el.disabled=true)
 try{
  status('調査記録と写真を確認中…')
  const {records,points,legacy}=await readSurveyZip(zip,name)
  const pair=await getTemplates()
  status('平面図を読み込み中…')
  const cad=await readCad(file),unit=specified||cad.unit
  if(!unit)throw Error('図面の単位を自動取得できません。mまたはmmを選択してください。')
  const plotted=placeSurveyPoints(cad,points,code,unit,swap)
  const outside=plotted.filter(p=>!p.inside).map(p=>p.id)
  const missing=records.filter(r=>!points.some(p=>p.id===String(r.石番号))).map(r=>r.石番号)
  const summary=['調査 '+records.length+'件、図面範囲内 '+(points.length-outside.length)+'点',
   legacy?'旧ZIPの記録座標を使用しました。':'落石位置.gpxを使用しました。',
   missing.length?'GPSなし（配置対象外） 石番号 '+missing.join('、'):'',
   outside.length?'図面範囲外（DXFのみ配置） 石番号 '+outside.join('、')+'。座標系・単位・調査位置をご確認ください。':''].filter(Boolean).join('\n')
  const output=new JSZip()
  output.file('配置結果.txt',summary+'\n'+$('materialCrs').selectedOptions[0].text+' / '+$('materialAxis').selectedOptions[0].text+
   '\nDXFは元の図面座標で出力。'+(code===4326?'1単位＝'+unit+'度':'1単位＝'+unit+'m')+'。手動補正なし。PLANは簡易図形、GPXは石の位置と番号です。')
  output.file('平面図.dxf',surveyDxf(cad,plotted))
  output.file('平面図.png',await markedPlan(cad,plotted))
  status('Excelに調査記録と写真を転記中…')
  await addWorkbooks(output,records,pair.energy,pair.report,entry=>entry.async('blob'))
  const blob=await output.generateAsync({type:'blob'})
  if(name!==selectedSite)return
  await rememberTemplates(pair)
  if(await io('pics','get','excel-templates-v1').catch(()=>null)){
   $('excelOptions').open=false
   $('templateState').textContent='ひな形をこのブラウザに保存済みです。'
  }
  const a=document.createElement('a')
  a.download=name.replace(/[\\/:*?"<>|]/g,'_')+'_基礎調査資料_'+today()+'.zip'
  a.href=URL.createObjectURL(blob);document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  status('基礎調査資料を作成しました。\n'+summary)
 }catch(e){status(e.userMessage||e.message||'ファイルを確認してください。')}
 finally{inputs.forEach(el=>el.disabled=false)}
}
