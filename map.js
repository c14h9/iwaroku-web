'use strict';
(()=>{
const main=document.querySelector('main'), footer=document.querySelector('footer')
let map, tiles, pins, drawing, plan, project, data, selected, anchors=[], marks=[], revision=0, livePosition, locationRequest=0
let cropPoints=null,planDrag=null
// Translation is stored in Web Mercator metres, independent of map zoom.
const defaultCorrection=()=>({angle:0,scale:1,offsetX:0,offsetY:0})
function correctionValid(c){
 return c&&Number.isFinite(c.angle)&&Math.abs(c.angle)<=180&&Number.isFinite(c.scale)&&c.scale>=.1&&c.scale<=5&&
  (c.offsetX===undefined&&c.offsetY===undefined||
   Number.isFinite(c.offsetX)&&Number.isFinite(c.offsetY)&&Math.abs(c.offsetX)<=40075016.68557849&&Math.abs(c.offsetY)<=40075016.68557849)
}
function syncCorrection(){
 const c=plan?.correction||defaultCorrection()
 $('planAngle').value=$('planAngleRange').value=c.angle
 $('planScale').value=$('planScaleRange').value=Number((c.scale*100).toFixed(4))
}
function corrected(){return plan&&(plan.correction.angle!==0||plan.correction.scale!==1||plan.correction.offsetX!==0||plan.correction.offsetY!==0)}
$('enableCorrection').onchange=()=>{
 stopPlanDrag()
 $('correctionControls').hidden=!$('enableCorrection').checked
 $('terrain').classList.toggle('plan-movable',$('enableCorrection').checked)
}
function correctionChanged(){
 $('correctionStatus').textContent='未保存の補正です。「補正を保存」でこの現場に保存します。'
 renderPlan()
}
// Keep gestures off Leaflet panes, including markers and gaps outside the sheet.
const dragSurface=document.createElement('div')
dragSurface.id='planDragSurface'
dragSurface.onpointerdown=startPlanDrag
dragSurface.onpointermove=movePlanDrag
dragSurface.onpointerup=dragSurface.onpointercancel=endPlanDrag
dragSurface.onlostpointercapture=e=>{if(planDrag?.id===e.pointerId)stopPlanDrag()}
for(const type of ['touchstart','mousedown','click','dblclick','contextmenu']){
 dragSurface.addEventListener(type,e=>{e.stopPropagation();if(e.cancelable)e.preventDefault()},{passive:false})
}
function stopPlanDrag(){
 const drag=planDrag
 if(!drag)return
 planDrag=null
 if(dragSurface.hasPointerCapture(drag.id))dragSurface.releasePointerCapture(drag.id)
 if(map===drag.map&&drag.mapDragging)map.dragging.enable()
 $('terrain').classList.remove('dragging-plan')
}
function startPlanDrag(e){
 if(!plan||aligning()||!$('enableCorrection').checked||e.button!==0)return
 if(!e.isPrimary){stopPlanDrag();return}
 if(!$('planAngle').checkValidity()||!$('planScale').checkValidity())return
 e.preventDefault();e.stopPropagation()
 stopPlanDrag()
 planDrag={id:e.pointerId,map,mapDragging:map.dragging.enabled(),
  start:map.mouseEventToContainerPoint(e),offsetX:plan.correction.offsetX,offsetY:plan.correction.offsetY,
  unitsPerPixel:40075016.68557849/map.options.crs.scale(map.getZoom())}
 map.dragging.disable()
 try{dragSurface.setPointerCapture(e.pointerId)}catch{stopPlanDrag();return}
 $('terrain').classList.add('dragging-plan')
}
function movePlanDrag(e){
 if(!planDrag||e.pointerId!==planDrag.id)return
 e.preventDefault();e.stopPropagation()
 const d=map.mouseEventToContainerPoint(e).subtract(planDrag.start),factor=planDrag.unitsPerPixel
 const c={...plan.correction,offsetX:planDrag.offsetX+d.x*factor,offsetY:planDrag.offsetY-d.y*factor}
 if(!correctionValid(c))return
 plan.correction=c;correctionChanged()
}
function endPlanDrag(e){
 if(!planDrag||e.pointerId!==planDrag.id)return
 e.preventDefault();e.stopPropagation();stopPlanDrag()
}
window.addEventListener('blur',stopPlanDrag)
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopPlanDrag()})
function changeCorrection(source,other){
 if(!plan||aligning()||!$('enableCorrection').checked)return
 $(other).value=$(source).value
 const c={...plan.correction,angle:Number($('planAngle').value),scale:Number($('planScale').value)/100}
 if(!$('planAngle').value||!$('planScale').value||!correctionValid(c)){
  $('correctionStatus').textContent='回転は−180〜180°、拡大率は10〜500%で指定してください。'
  $('saveCorrection').disabled=true;return
 }
 plan.correction=c
 $('saveCorrection').disabled=false
 correctionChanged()
}
for(const [a,b] of [['planAngle','planAngleRange'],['planScale','planScaleRange']]){
 $(a).oninput=()=>changeCorrection(a,b)
 $(b).oninput=()=>changeCorrection(b,a)
}
$('resetCorrection').onclick=()=>{
 if(!plan||!$('enableCorrection').checked)return
 stopPlanDrag()
 plan.correction=defaultCorrection();syncCorrection();renderPlan()
 $('saveCorrection').disabled=false
 $('correctionStatus').textContent='元の配置に戻しました。保持する場合は「補正を保存」を押してください。'
}
$('saveCorrection').onclick=async()=>{
 if(!plan||aligning()||$('saveCorrection').disabled)return
 const id=revision,name=project,activePlan=plan
 const correction={...plan.correction}
 $('saveCorrection').disabled=true
 try{
  const archive=await planArchive()
  if(id!==revision||plan!==activePlan)return
  await io('pics','put',archive,planKey(name))
  if(id===revision&&plan===activePlan){
   const unchanged=['angle','scale','offsetX','offsetY'].every(k=>plan.correction[k]===correction[k])
   $('correctionStatus').textContent=unchanged?'この現場に補正を保存しました。':'保存後に変更があります。もう一度「補正を保存」を押してください。'
  }
 }catch{if(id===revision)$('correctionStatus').textContent='保存できません。端末の空き容量を確認してください。'}
 finally{$('saveCorrection').disabled=false}
}
$('cropPlan').onclick=()=>{
 if(!drawing||!plan)return
 cropPoints=[]
 $('alignHelp').textContent='平面図上で、残したい範囲の対角2点を指定してください。'
}
const viewing=()=>$('viewer').hidden===false
$('prepare').onclick=()=>showMap([],selectedSite,true,true)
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
 cadFile=null;$('cadFile').value='';$('cadName').textContent='';$('cadStatus').textContent=''
 locationRequest++;livePosition=null;$('myLocation').disabled=false;$('mapGPS').textContent=''
 clearPlan()
 map?.remove();map=tiles=pins=data=selected=null
 display(false)
 $('tabs').hidden=$('viewer').hidden=$('mapError').hidden=true
}
$('myLocation').onclick=()=>{
 if(!map||!navigator.geolocation)return $('mapGPS').textContent='位置情報を利用できません。'
 const id=++locationRequest, target=map
 $('myLocation').disabled=true;$('mapGPS').textContent='現在地を取得中…'
 navigator.geolocation.getCurrentPosition(({coords:c})=>{
  if(id!==locationRequest||target!==map)return
  $('myLocation').disabled=false
  if(!validPoint(c.latitude,c.longitude))return $('mapGPS').textContent='表示範囲外の座標です。'
  livePosition?.remove()
  livePosition=L.circleMarker([c.latitude,c.longitude],{radius:8,color:'#fff',weight:3,fillColor:'#1676dc',fillOpacity:1,interactive:false}).addTo(map)
  map.setView([c.latitude,c.longitude],Math.max(18,map.getZoom()),{animate:false})
  $('mapGPS').textContent='現在地　水平精度 約'+Math.round(c.accuracy)+' m'
 },e=>{
  if(id!==locationRequest||target!==map)return
  $('myLocation').disabled=false
  $('mapGPS').textContent=e.code===1?'Safariの位置情報の利用を許可してください。':'現在地を取得できません。再試行してください。'
 },{enableHighAccuracy:true,timeout:15000,maximumAge:0})
}
$('inputTab').onclick=()=>{if(map)display(false)}
$('mapTab').onclick=()=>{
 if(busy||!$('mapPanel').hidden)return
 if($('gps').disabled)return alert('現在地の取得が終わってから開いてください。')
 showMap(rows,site,false)
}
$('closeViewer').onclick=()=>openProject(selectedSite)
function showMap(records,name,readonly,prep=false){
 if(!window.L)return alert('地図の読み込みに失敗しました。通信環境と leaflet.js をご確認ください。')
 project=name;data=records
 $('viewer').hidden=!readonly
 $('viewerName').textContent=name+(prep?'　／ 平面図の準備':'　／ 閲覧のみ')
 $('prepTools').hidden=!prep
 $('savePlan').hidden=!prep
 document.querySelector('.mapTools').hidden=$('stoneInfo').hidden=$('mapCount').hidden=prep
 const first=!map
 $('project').hidden=true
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
  map.on('click',e=>place(false,e.latlng)).on('zoomstart',stopPlanDrag).on('zoomend moveend viewreset',renderPlan)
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
 if(first){
  const id=++revision
  io('pics','get',planKey(name)).then(file=>{
   if(file&&revision===id)return loadPlan(file,id,null,true)
  }).catch(()=>alert('保存した図面を開けません。現場用ZIPを再度取り込んでください。'))
 }else if(plan&&!aligning()&&!readonly&&point(current)&&!map.getBounds().contains(point(current)))map.panTo(point(current))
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
  try{await read(file,id)}catch(err){console.warn(err);alert('ファイルを開けません。'+(err.userMessage||'岩録の書き出し形式または図面をご確認ください。'))}
 }
}

function aligning(){return !!plan&&anchors.length<4}
function removeDrawing(){
 drawing?.remove();drawing=null
 $('drawing').hidden=$('alignHelp').hidden=true
 $('panes').classList.remove('aligning')
 map?.invalidateSize({pan:false})
}
function clearPlan(){
 stopPlanDrag();$('terrain').classList.remove('plan-movable','dragging-plan')
 $('manualCorrection').hidden=true;$('enableCorrection').checked=false;$('correctionControls').hidden=true
 $('correctionStatus').textContent='';$('saveCorrection').disabled=false
 cropPoints=null;$('cropPlan').hidden=true
 revision++
 if(plan){plan.img.remove();URL.revokeObjectURL(plan.img.src)}
 plan=null;anchors=[]
 marks.forEach(m=>m.remove());marks=[]
 removeDrawing()
 $('planTools').hidden=$('adjust').hidden=true
}
$('discard').onclick=clearPlan
const drop=$('planDrop')
let cadFile=null
$('cadFile').onchange=e=>{cadFile=e.target.files[0]||null;$('cadName').textContent=cadFile?.name||'';$('cadStatus').textContent=''}
drop.ondragover=e=>{e.preventDefault();drop.classList.add('dragging')}
drop.ondragleave=()=>drop.classList.remove('dragging')
drop.ondrop=async e=>{
 e.preventDefault();drop.classList.remove('dragging')
 if(e.dataTransfer.files.length!==1)return alert('図面は1ファイルずつ指定してください。')
 cadFile=e.dataTransfer.files[0];$('cadFile').value='';$('cadName').textContent=cadFile.name
 $('cadStatus').textContent='座標系を確認し「地理院地図に平面図を反映」を押してください。'
}
picker('importSite','siteFile',(file,id)=>loadPlan(file,id,null,false,true))
const origins=[[33,129.5],[33,131],[36,132+10/60],[33,133.5],[36,134+20/60],[36,136],[36,137+10/60],[36,138.5],[36,139+50/60],[40,140+50/60],[44,140.25],[44,142.25],[44,144.25],[26,142],[26,127.5],[26,124],[26,131],[20,136],[26,154]]
origins.forEach((_,i)=>$('crs').add(new Option('JGD2011 平面直角座標系 第'+(i+1)+'系（m）',i+1)))
window.cadProjection=code=>{
 const origin=origins[code-1]
 return origin?'+proj=tmerc +lat_0='+origin[0]+' +lon_0='+origin[1]+' +k=0.9999 +ellps=GRS80 +units=m +no_defs':'EPSG:'+code
}
$('applyCad').onclick=async()=>{
 const file=cadFile,code=Number($('crs').value),name=project,id=++revision
 if(!file||!code)return $('cadStatus').textContent='座標系と図面ファイルを指定してください。'
 const specified=Number($('cadUnit').value)||null,swap=$('cadAxis').value==='ne'
 $('applyCad').disabled=true;$('cadStatus').textContent='図面を読み込み中…'
 try{
 const cad=await readCad(file),unit=specified||cad.unit
 if(!unit)throw Object.assign(Error(),{userMessage:'図面に単位の設定がありません。「図面の単位」でmまたはmmを指定してください。加工済み図面では元の座標への復元も必要です。'})
 if(id!==revision||name!==project)return
 const def=window.cadProjection(code)
 const convert=proj4(def,'EPSG:4326')
 await loadPlan(cad.file,id,(x,y)=>{
  let [east,north]=cad.coordinate(x,y).map(v=>v*unit)
  if(swap)[east,north]=[north,east]
  const [lng,lat]=convert.forward([east,north])
  if(!validPoint(lat,lng)||lat<17||lat>47||lng<120||lng>156)throw Object.assign(Error(),{userMessage:'日本の範囲に配置できません。座標系・単位・座標の並び、元の実座標を確認してください。'})
  return [lat,lng]
 })
 if(!plan||project!==name)return
 await io('pics','put',await planArchive(),planKey(name))
 $('cadStatus').textContent='この現場に平面図を反映・保存しました。道路や既知点との一致を確認してください。'
 }catch(e){$('cadStatus').textContent=e.userMessage||'図面を反映できません。形式や座標情報を確認してください。';console.warn(e)}
 finally{$('applyCad').disabled=false}
}
async function loadPlan(file,id,geo=null,restore=false,importSite=false){
 let saved
 const archive=file
 if(importSite||restore||/\.zip$/i.test(file.name)){
  const zip=await JSZip.loadAsync(file)
  saved=JSON.parse(await zip.file('plan.json').async('string'))
  if(typeof saved.project!=='string'||!saved.project.trim())throw Error('現場名')
  if(saved.project!==(importSite?selectedSite:project))return alert('この平面図の現場名は「'+saved.project+'」です。同じ名前の現場を選択してください。')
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
  if(geo)saved={anchors:[[0,0],geo(0,0),[w,0],geo(w,0)],south:geo(0,h),opacity:100}
  if(saved?.south&&(!Array.isArray(saved.south)||!validPoint(...saved.south)))throw Error('座標')
  if(saved){
   if(saved.correction!==undefined&&!correctionValid(saved.correction))throw Error('補正値')
   const p=saved.anchors
   if(!Array.isArray(p)||p.length!==4||!p.every((v,i)=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&(i%2?validPoint(...v):v[0]>=0&&v[0]<=w&&v[1]>=0&&v[1]<=h))||!separated(p))throw Error('基準点')
  }
  if(id!==revision)return
  if(importSite){
   if($('project').hidden)return
   const key=planKey(saved.project)
   if(!confirm('「'+saved.project+'」の平面図を端末に保存しますか？ 保存済みの図面は置き換わります。石の記録は残ります。'))return
   try{await io('pics','put',archive,key)}catch{return alert('図面を保存できません。端末の空き容量を確認してください。')}
   if(id===revision&&!$('project').hidden)openProject(saved.project)
   return
  }
  clearPlan()
  plan={img,w,h,blob,south:saved?.south,correction:saved?.correction?{angle:saved.correction.angle,scale:saved.correction.scale,offsetX:saved.correction.offsetX??0,offsetY:saved.correction.offsetY??0}:defaultCorrection()}
  $('planTools').hidden=false
  if(saved){
   anchors=saved.anchors;$('opacity').value=saved.opacity;finish();locate()
   if(restore&&!viewing()&&point(current)&&!map.getBounds().contains(point(current)))map.panTo(point(current),{animate:false})
   if(geo)$('terrain').scrollIntoView({block:'center'})
  }else{$('opacity').value=100;begin()}
 }finally{if(plan?.img!==img)URL.revokeObjectURL(img.src)}
}
function begin(){
 stopPlanDrag();$('terrain').classList.remove('plan-movable','dragging-plan')
 $('enableCorrection').checked=false;$('correctionControls').hidden=true
 plan.correction=defaultCorrection();$('manualCorrection').hidden=true
 cropPoints=null;$('cropPlan').hidden=false
 const {img,w,h}=plan
 img.remove();anchors=[];plan.south=null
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
 if(cropPoints&&onPaper&&plan){
  cropPoints.push([Math.max(0,Math.min(plan.w,ll.lng)),Math.max(0,Math.min(plan.h,plan.h-ll.lat))])
  if(cropPoints.length===1){$('alignHelp').textContent='残したい範囲の反対側の点を指定してください。';return}
  const [[x1,y1],[x2,y2]]=cropPoints
  cropPoints=null
  const left=Math.floor(Math.min(x1,x2)),top=Math.floor(Math.min(y1,y2)),w=Math.ceil(Math.abs(x2-x1)),h=Math.ceil(Math.abs(y2-y1))
  if(w<10||h<10){promptPoint();return alert('10ピクセル以上の範囲を選んでください。')}
  const c=document.createElement('canvas');c.width=w;c.height=h
  c.getContext('2d').drawImage(plan.img,left,top,w,h,0,0,w,h)
  const id=++revision
  c.toBlob(async blob=>{
   if(id!==revision||!blob)return
   try{await loadPlan(new File([blob],'crop.png',{type:'image/png'}),id)}catch{alert('範囲を変更できません。')}
  },'image/png')
  return
 }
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
 cropPoints=null;$('cropPlan').hidden=true
 marks.forEach(m=>m.remove());marks=[]
 removeDrawing()
 const {img,w,h}=plan
 img.className='sheet';img.style.width=w+'px';img.style.height=h+'px'
 map.getPane('overlayPane').append(img)
 img.draggable=false
 $('terrain').append(dragSurface)
 $('adjust').hidden=false
 $('manualCorrection').hidden=false
 syncCorrection()
 $('correctionStatus').textContent=corrected()?'保存済みの補正を適用中です。':''
 renderPlan()
}
function renderPlan(){
 if(!plan||anchors.length!==4)return
 // Project both control points at the current zoom, retaining subpixel precision.
 const [[x,y],p,[x2,y2],q]=anchors
 const u=map.project(p).subtract(map.getPixelOrigin()),d=map.project(q).subtract(map.project(p))
 const dx=x2-x,dy=y2-y,k=dx*dx+dy*dy
 const a=(dx*d.x+dy*d.y)/k,b=(dx*d.y-dy*d.x)/k
 const down=plan.south?map.project(plan.south).subtract(map.project(p)).divideBy(plan.h):L.point(-b,a)
 const base=new DOMMatrix([a,b,down.x,down.y,u.x-a*x+b*y,u.y-b*x-a*y])
 const centre=base.transformPoint({x:plan.w/2,y:plan.h/2}),c=plan.correction
 const pixelsPerUnit=map.options.crs.scale(map.getZoom())/40075016.68557849
 const transform=new DOMMatrix().translate(c.offsetX*pixelsPerUnit,-c.offsetY*pixelsPerUnit).translate(centre.x,centre.y).rotate(c.angle).scale(c.scale).translate(-centre.x,-centre.y).multiply(base)
 plan.img.style.transform=transform.toString()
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
function planArchive(){
 const zip=new JSZip()
 zip.file('plan.json',JSON.stringify({project,anchors,south:plan.south,correction:plan.correction,type:plan.blob.type,opacity:$('opacity').value}))
 zip.file('plan.image',plan.blob)
 return zip.generateAsync({type:'blob'})
}
$('savePlan').onclick=async()=>{
 if(!plan||aligning()||project!==selectedSite||$('prepTools').hidden)return
 if(!confirm('「'+project+'」の平面図をこの端末に保存しますか？ 保存済みの図面は置き換わります。'))return
 const id=revision,name=project
 $('savePlan').disabled=true
 try{
  const archive=await planArchive()
  if(id!==revision)return
  await io('pics','put',archive,planKey(name))
  if(id===revision)openProject(name)
 }catch{alert('図面を保存できません。端末の空き容量を確認してください。')}
 finally{$('savePlan').disabled=false}
}
$('exportPlan').onclick=async()=>{
 const a=document.createElement('a')
 a.download=project.replace(/[\\/:*?"<>|]/g,'_')+'_平面図.zip'
 try{
  a.href=URL.createObjectURL(await planArchive())
  document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 }catch{alert('図面の保存に失敗しました。')}
}
})()
