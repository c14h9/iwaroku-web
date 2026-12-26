'use strict';
(()=>{
const main=document.querySelector('main'), footer=document.querySelector('footer')
let map, tiles, pins, drawing, plan, project, data, selected, anchors=[], marks=[], revision=0
const viewing=()=>$('viewer').hidden===false
const validPoint=(lat,lng)=>Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=85.05&&Math.abs(lng)<=180
function point(r){
 const lat=String(r.緯度??'').trim(),lng=String(r.経度??'').trim()
 return lat&&lng&&validPoint(+lat,+lng)?[+lat,+lng]:null
}
function display(on){
 main.classList.toggle('mapping',on)
 $('mapPanel').hidden=!on
 $('survey').hidden=footer.hidden=on
 $('inputTab').setAttribute('aria-pressed',String(!on))
 $('mapTab').setAttribute('aria-pressed',String(on))
 window.scrollTo(0,0)
}
window.resetMapView=()=>{
 clearPlan()
 map?.remove();map=tiles=pins=data=selected=null
 display(false)
 $('tabs').hidden=$('viewer').hidden=$('mapError').hidden=true
}
$('inputTab').onclick=()=>{if(map)display(false)}
$('mapTab').onclick=()=>{
 if(busy||!$('mapPanel').hidden)return
 if($('gps').disabled)return alert('現在地の取得が終わってから開いてください。')
 showMap(rows,site,false)
}
$('closeViewer').onclick=()=>setup()
function showMap(records,name,readonly){
 if(!window.L)return alert('地図の読み込みに失敗しました。通信環境と leaflet.js をご確認ください。')
 project=name;data=records
 $('viewer').hidden=!readonly
 $('viewerName').textContent=name+'　／ 閲覧のみ'
 $('setup').hidden=true
 display(true)
 if(!map){
  map=L.map('terrain',{minZoom:9,maxZoom:22,zoomAnimation:false,worldCopyJump:true})
  map.attributionControl.setPrefix(false)
  tiles=L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',{
   maxNativeZoom:18,maxZoom:22,attribution:'出典：<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院</a>（標準地図）'
  }).addTo(map)
  tiles.on('tileerror',()=>$('mapError').hidden=false).on('tileload',()=>$('mapError').hidden=true)
  L.control.scale({imperial:false}).addTo(map)
  pins=L.layerGroup().addTo(map)
  map.on('click',e=>place(false,e.latlng)).on('zoomend moveend viewreset',renderPlan)
  map.setView([35.68,139.76],9)
 }
 map.invalidateSize()
 pins.clearLayers()
 const options=$('stones')
 options.replaceChildren(new Option('石番号を選択',''))
 selected=null
 let count=0
 data.forEach((r,i)=>{
  const p=point(r)
  if(!p)return
  count++
  const label=document.createElement('span')
  label.textContent=String(r.石番号||'?')
  options.add(new Option('No. '+label.textContent+'　'+(r.形状||''),i))
  const marker=L.marker(p,{title:'石番号 '+label.textContent,icon:L.divIcon({className:'rockPin',html:label,iconSize:null,iconAnchor:[0,0]})}).addTo(pins)
  marker.recordIndex=i
  marker.on('click',()=>{if(aligning())place(false,marker.getLatLng());else select(i)})
 })
 $('mapCount').textContent='表示 '+count+' 件　／　座標なし・範囲外 '+(data.length-count)+' 件'
 $('stoneInfo').textContent=count?'石番号を選択すると詳細を表示します。':'表示できる座標がありません。'
 $('editStone').hidden=true
 if(!plan)fit()
 if(!readonly&&point(current)&&!aligning())select(data.indexOf(current),false)
}
function fit(){
 const pts=data.map(point).filter(Boolean)
 if(pts.length)map.fitBounds(pts,{padding:[35,35],maxZoom:18,animate:false})
}
$('fit').onclick=fit
$('stones').onchange=e=>{if(e.target.value!=='')select(+e.target.value)}
function select(i,pan=true){
 selected=data[i]
 $('stones').value=i
 pins.eachLayer(m=>{
  const active=m.recordIndex===i
  m.getElement().classList.toggle('chosen',active)
  m.setZIndexOffset(active?10000:0)
 })
 $('stoneInfo').textContent=['No. '+selected.石番号,selected.形状,selected.安定度?'安定度 '+selected.安定度:'',point(selected).join(', '),selected.所見].filter(Boolean).join('　')
 $('editStone').hidden=viewing()
 if(pan)map.setView(point(selected),Math.max(18,map.getZoom()),{animate:false})
}
$('editStone').onclick=()=>{display(false);openRow(selected)}
function picker(button,input,read){
 $(button).onclick=()=>$(input).click()
 $(input).onchange=async e=>{
  const file=e.target.files[0]
  if(!file)return
  e.target.value=''
  const id=++revision
  try{await read(file,id)}catch(err){console.warn(err);alert('ファイルを開けません。岩録の書き出し形式または画像をご確認ください。')}
 }
}
picker('readSurvey','surveyFile',async(file,id)=>{
 let json
 if(/\.zip$/i.test(file.name)){
  const zip=await JSZip.loadAsync(file), entries=zip.file(/(^|\/)記録\.json$/)
  if(entries.length!==1)throw Error('記録.json')
  json=await entries[0].async('string')
 }else json=await file.text()
 const records=JSON.parse(json.replace(/^\uFEFF/,''))
 if(!Array.isArray(records)||!records.length||records.some(r=>!r||r.石番号==null||r.現場名!==records[0].現場名))throw Error('現場')
 if(id===revision&&!$('setup').hidden)showMap(records,String(records[0].現場名||'旧記録'),true)
})

function aligning(){return !!plan&&anchors.length<4}
function removeDrawing(){
 drawing?.remove();drawing=null
 $('drawing').hidden=$('alignHelp').hidden=true
 $('panes').classList.remove('aligning')
 map?.invalidateSize({pan:false})
}
function clearPlan(){
 revision++
 if(plan){plan.img.remove();URL.revokeObjectURL(plan.img.src)}
 plan=null;anchors=[]
 marks.forEach(m=>m.remove());marks=[]
 removeDrawing()
 $('planTools').hidden=$('adjust').hidden=true
}
$('discard').onclick=clearPlan
picker('pickPlan','planFile',async(file,id)=>{
 let saved
 if(/\.zip$/i.test(file.name)){
  const zip=await JSZip.loadAsync(file)
  saved=JSON.parse(await zip.file('plan.json').async('string'))
  if(saved.project!==project)return alert('この平面図は別の現場で保存されています。')
  file=new Blob([await zip.file('plan.image').async('arraybuffer')],{type:saved.type})
 }
 const bytes=new Uint8Array(await file.slice(0,8).arrayBuffer())
 const type=bytes[0]===255&&bytes[1]===216?'image/jpeg':bytes[0]===137&&bytes[1]===80?'image/png':null
 if(!type)throw Error('画像形式')
 const blob=new Blob([file],{type}),img=new Image()
 img.src=URL.createObjectURL(blob)
 try{
  await img.decode()
  const w=img.naturalWidth,h=img.naturalHeight
  if(saved){
   const p=saved.anchors
   if(!Array.isArray(p)||p.length!==4||!p.every((v,i)=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&(i%2?validPoint(...v):v[0]>=0&&v[0]<=w&&v[1]>=0&&v[1]<=h))||!separated(p))throw Error('基準点')
  }
  if(id!==revision)return
  clearPlan()
  plan={img,w,h,blob}
  $('planTools').hidden=false
  if(saved){anchors=saved.anchors;$('opacity').value=saved.opacity;finish();locate()}
  else begin()
 }finally{if(plan?.img!==img)URL.revokeObjectURL(img.src)}
})
function begin(){
 const {img,w,h}=plan
 img.remove();anchors=[]
 marks.forEach(m=>m.remove());marks=[]
 removeDrawing()
 $('adjust').hidden=true
 $('drawing').hidden=$('alignHelp').hidden=false
 $('panes').classList.add('aligning')
 map.invalidateSize()
 drawing=L.map('drawing',{crs:L.CRS.Simple,minZoom:-9,maxZoom:5,attributionControl:false,zoomAnimation:false})
 const bounds=[[0,0],[h,w]]
 L.imageOverlay(img.src,bounds).addTo(drawing)
 drawing.fitBounds(bounds)
 drawing.on('click',e=>place(true,e.latlng))
 promptPoint()
 $('alignHelp').scrollIntoView({block:'start'})
}
$('restartPlan').onclick=begin
function promptPoint(){
 const n=anchors.length
 $('alignHelp').textContent=(n+1)+'/4　'+(n%2?'地図で同じ地点':'平面図で基準点')+(n<2?' A':' B')+' を指定してください。'
}
function separated(p){
 return Math.hypot(p[2][0]-p[0][0],p[2][1]-p[0][1])>1&&L.latLng(p[1]).distanceTo(p[3])>0.1
}
function place(onPaper,ll){
 if(!aligning()||onPaper!==(anchors.length%2===0))return
 const v=onPaper?[ll.lng,plan.h-ll.lat]:[ll.lat,ll.lng]
 if(onPaper&&(v[0]<0||v[1]<0||v[0]>plan.w||v[1]>plan.h))return
 if(!onPaper&&!validPoint(...v))return
 if(anchors.length===2&&Math.hypot(v[0]-anchors[0][0],v[1]-anchors[0][1])<=1||anchors.length===3&&!separated([...anchors,v]))return alert('基準点Aから離れた場所を指定してください。')
 anchors.push(v)
 if(anchors.length===4)return finish()
 marks.push(L.circleMarker(ll,{radius:5,color:'#c54213',interactive:false}).addTo(onPaper?drawing:map).bindTooltip(anchors.length<3?'A':'B',{permanent:true,direction:'top'}))
 promptPoint()
}
function finish(){
 marks.forEach(m=>m.remove());marks=[]
 removeDrawing()
 const {img,w,h}=plan
 img.className='sheet';img.style.width=w+'px';img.style.height=h+'px'
 map.getPane('overlayPane').append(img)
 $('adjust').hidden=false
 renderPlan()
}
function renderPlan(){
 if(!plan||anchors.length!==4)return
 // Project both control points at the current zoom, retaining subpixel precision.
 const [[x,y],p,[x2,y2],q]=anchors
 const u=map.project(p).subtract(map.getPixelOrigin()),d=map.project(q).subtract(map.project(p))
 const dx=x2-x,dy=y2-y,k=dx*dx+dy*dy
 const a=(dx*d.x+dy*d.y)/k,b=(dx*d.y-dy*d.x)/k
 plan.img.style.transform='matrix('+[a,b,-b,a,u.x-a*x+b*y,u.y-b*x-a*y].join(',')+')'
 plan.img.style.opacity=$('opacity').value/100
 $('percent').textContent=$('opacity').value+'%'
}
$('opacity').oninput=renderPlan
function locate(){
 const {img,w,h}=plan,t=new DOMMatrix(img.style.transform)
 const pts=[[0,0],[w,0],[w,h],[0,h]].map(([x,y])=>{
  const p=t.transformPoint({x,y})
  return map.layerPointToLatLng([p.x,p.y])
 })
 map.fitBounds(pts,{padding:[12,12],animate:false})
}
$('locatePlan').onclick=locate
$('exportPlan').onclick=async()=>{
 const zip=new JSZip(),a=document.createElement('a')
 zip.file('plan.json',JSON.stringify({project,anchors,type:plan.blob.type,opacity:$('opacity').value}))
 zip.file('plan.image',plan.blob)
 a.download=project.replace(/[\\/:*?"<>|]/g,'_')+'_平面図.zip'
 try{
  a.href=URL.createObjectURL(await zip.generateAsync({type:'blob'}))
  document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 }catch{alert('図面の保存に失敗しました。')}
}
})()
