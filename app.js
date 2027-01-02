'use strict'
const $=id=>document.getElementById(id), video=document.querySelector('video')
const groups={setting:['現場名'],base:['石番号'],location:['緯度','経度','標高'],size:['高さ','幅','奥行'],geo:['勾配'],work:['予防工'],dimensions:['予防高高さ','予防高幅'],obs:['所見']}
const fields=Object.values(groups).flat().slice(1), en=['石番号',...groups.size,'勾配','安定度','標高','路面','発生機構','運動形態']
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
let db,current,rows=[],all=[],site='',urls=[],speech,busy=false,token=0,gpsId=0
const say=s=>$('status').textContent=s
const numeric=k=>!['現場名','調査日','予防工','所見'].includes(k)
for(const [group,keys] of Object.entries(groups))for(const k of keys){
 const unit=k==='勾配'?'（°）':numeric(k)&&!['石番号','緯度','経度'].includes(k)?'（m）':''
 const l=document.createElement('div')
 l.className='field'+(['標高','勾配'].includes(k)?' wide':'')
 l.innerHTML='<label for="'+k+'">'+k.replace('予防高','')+unit+'</label><div>'+(k==='所見'?'<textarea rows="6"></textarea>':'<input type="'+(k==='調査日'?'date':'text')+'">')+'</div>'
 $(group).append(l)
 const input=l.querySelector('input,textarea');input.id=k
 if(numeric(k))input.inputMode=k==='石番号'?'numeric':'decimal'
 if(k==='標高')input.placeholder='GPSで取得／手入力も可'
 if(k!=='現場名')input.oninput=()=>{
  if(group==='location')resetGPS()
  current[k]=numeric(k)?input.value.normalize('NFKC').trim():input.value
  save()
 }
 if(k==='調査日')continue
}
const mechanisms=['1.抜落ち（転石）型・・・下部が土砂の斜面','2-1.はく離型・・・受け盤、流れ盤の複合斜面で不連続面を持つ斜面','2-2.はく離（浮石）型・・・不連続面が水平か受け盤','2-3.はく離型・・・不連続面が流れ盤となっている斜面']
const motions=['1.すべり運動','2.ころがり運動','3.飛跳運動']
const mechanismFor=r=>mechanisms[r.形状==='浮石'?1:0]
function withChoices(r){
 return {...r,発生機構:r.発生機構||mechanismFor(r),運動形態:r.運動形態||motions[1]}
}
function showChoices(){
 const values=withChoices(current)
 for(const k of ['発生機構','運動形態'])$(k).value=values[k]
 $('mechanismText').textContent=values.発生機構.split('・・・')[1]||''
}
for(const [key,options] of Object.entries({発生機構:mechanisms,運動形態:motions})){
 for(const v of options)$(key).add(new Option(v,v))
 $(key).onchange=()=>{current[key]=$(key).value;showChoices();save()}
}
const grades=[
 ['木で停止','完全に分離','近い将来必ず滑落すると考えられるもの'],
 ['急崖上で停止、または完全露出','下部の侵食が進行','時期は予測できないが、いずれ滑落すると考えられるもの'],
 ['下部やや緩傾斜または2/3以上露出','不安定な形状','滑落する可能性が大きい'],
 ['下部に平坦面あり、または2/3～1/2程度露出','亀裂が発達','滑落する可能性がある'],
 ['平坦面で停止、または1/2以下露出','ほぼ健全','滑落の可能性がほとんどない']
]
function renderGrades(){
 const floating=current.形状==='浮石'
 $('grades').replaceChildren()
 grades.forEach((g,i)=>{
  const l=document.createElement('label')
  l.innerHTML='<input type="radio" name="grade" value="'+(i+1)+'"><span><b>'+(i+1)+'：'+g[+floating]+'</b><em>'+g[2]+'</em></span><i class="grade-illustration '+(floating?'floating':'rolling')+' g'+(i+1)+'"></i>'
  l.lastChild.style.backgroundPosition=(floating?'100%':'0%')+' '+i*25+'%'
  l.firstChild.checked=+current.安定度===i+1
  l.firstChild.onchange=()=>{current.安定度=String(i+1);save()}
  $('grades').append(l)
 })
}
$('形状').onchange=()=>{current.形状=$('形状').value;current.発生機構=mechanismFor(current);showChoices();current.安定度='';renderGrades();save()}
$('clearGrade').onclick=()=>{current.安定度='';renderGrades();save()}
function resetGPS(){
 gpsId++;$('gps').disabled=false;$('accuracy').textContent=''
}
$('gps').onclick=()=>{
 if(!navigator.geolocation)return $('accuracy').textContent='位置情報が使えません。手入力してください。'
 const id=++gpsId
 $('gps').disabled=true;$('accuracy').textContent='現在地を取得中…'
 function finish(msg){$('gps').disabled=false;$('accuracy').textContent=msg}
 navigator.geolocation.getCurrentPosition(({coords:c})=>{
  if(id!==gpsId)return
  const alt=Number.isFinite(c.altitude)
  for(const [k,v] of [['緯度',c.latitude.toFixed(6)],['経度',c.longitude.toFixed(6)],['標高',alt?c.altitude.toFixed(1):current.標高||'']])current[k]=$(k).value=v
  finish('水平精度 約'+Math.round(c.accuracy)+' m'+(alt?'':'。標高は未取得です。手入力値をご確認ください。'));save()
 },e=>{if(id===gpsId)finish(e.code===1?'位置情報の利用を許可するか、手入力してください。':'現在地を取得できません。再試行または手入力してください。')},{enableHighAccuracy:true,timeout:15000,maximumAge:0})
}
function cancelVoice(){
 const prev=speech;speech=null;prev?.abort()
 document.querySelector('.live')?.classList.remove('live');$('voice').hidden=true
}
$('dismiss').onclick=cancelVoice
function dictate(k,b){
 if(speech){speech.stop();return}
 const input=$(k),SR=window.SpeechRecognition||window.webkitSpeechRecognition
 const hint=msg=>{$('voice').hidden=false;$('voice').firstElementChild.textContent=msg}
 $('keyboard').onclick=()=>{
  cancelVoice()
  const mode=input.inputMode;input.inputMode='text';input.focus()
  input.addEventListener('blur',()=>input.inputMode=mode,{once:true})
  hint('キーボードのマイクを押して話してください。')
 }
 const fail=msg=>hint(msg+'「キーボード入力」から標準マイクも使えます。')
 if(!SR)return fail('このブラウザでは音声認識を使えません。')
 let result=false
 try{
  const r=speech=new SR();r.lang='ja-JP';r.interimResults=true
  const timer=setTimeout(()=>{if(speech===r){cancelVoice();fail('音声認識が応答しません。')}},30000)
  function done(){clearTimeout(timer);if(speech===r){speech=null;b.classList.remove('live')}}
  r.onresult=e=>{
   if(speech!==r)return
   const last=e.results[e.resultIndex||0]
   let v=last[0].transcript.normalize('NFKC').trim()
   if(last.isFinal===false)return hint('認識中　'+v)
   result=true
   if(numeric(k)){
    v=v.replace(/メートル|度|°|m|。|\s/g,'').replace(/点|てん/g,'.').replace(/^マイナス/,'-').replace(/[〇零一二三四五六七八九]/g,x=>String(Math.max(0,'〇零一二三四五六七八九'.indexOf(x)-1)))
    if(!/^-?\d+(\.\d+)?$/.test(v))return fail('数値を確認してください　'+v+'。')
   }
   input.value=(k==='所見'?input.value:'')+v;input.dispatchEvent(new Event('input'));$('voice').hidden=true
  }
  r.onerror=e=>{if(speech!==r)return;done();fail(({'not-allowed':'マイク・音声認識の許可をご確認ください。','no-speech':'声を検出できません。','network':'通信を確認してください。','audio-capture':'マイクを利用できません。'})[e.error]||'音声認識を開始できません。')}
  r.onend=()=>{if(speech!==r)return;done();if(!result)fail('聞き取れませんでした。')}
  b.classList.add('live');hint(k+'を聞き取り中。再タップで停止');r.start()
 }catch{cancelVoice();fail('音声認識を利用できません。')}
}
function io(store,method,...args){
 return new Promise((ok,fail)=>{
 const tx=db.transaction(store,method.startsWith('get')?'readonly':'readwrite')
 const req=tx.objectStore(store)[method](...args)
 tx.oncomplete=()=>ok(req.result);tx.onabort=()=>fail(tx.error)
 })
}
function valid(r,list=rows){return /^[1-9]\d{0,7}$/.test(r.石番号)&&!list.some(o=>o!==r&&o.石番号===r.石番号)}
async function save(){
 const r=current
 $('no').textContent='No. '+(r.石番号||'—')
 say('保存中…')
 try{await io('rows','put',r);if(r===current)say(valid(r)?'✓ 端末に保存済み　・　全 '+rows.length+' 件':'石番号は重複のない正の整数にしてください');return true}
 catch{say('保存失敗　空き容量を確認してください');return false}
}
// Keep site metadata separate from UUID-keyed photos and stone records.
const siteNames=new Set(), registrationPrefix='site-name:', planPrefix='site-plan:'
const planKey=name=>planPrefix+name
// Only explicit folder keys define hierarchy. Legacy names stay intact.
const folderPrefix='site-folder:', separator=' ＞ ', parents=new Map()
const leaf=name=>parents.has(name)?name.slice(parents.get(name).length+separator.length):name
function lineage(name){
 const path=[]
 for(let n=name;n;n=parents.get(n))path.unshift(n)
 return path
}
function showChildren(parent,container){
 container.replaceChildren()
 const counts=new Map()
 for(const r of all){
  if(!filled(r))continue
  for(const key of lineage(r.現場名))counts.set(key,(counts.get(key)||0)+1)
 }
 for(const name of siteNames){
  if((parents.get(name)||'')!==parent)continue
  const b=document.createElement('button')
  b.textContent=leaf(name)+'　／ '+(counts.get(name)||0)+' 件'
  b.onclick=()=>openProject(name)
  container.append(b)
 }
}
function showFolders(name){
 const nav=$('ancestors')
 nav.replaceChildren()
 for(const ancestor of lineage(name).slice(0,-1)){
  const b=document.createElement('button')
  b.textContent=leaf(ancestor)
  b.onclick=()=>openProject(ancestor)
  nav.append(b,'›')
 }
 $('projectName').textContent=leaf(name)
 $('folderName').value=''
 if($('folderDialog').open)$('folderDialog').close()
 showChildren(name,$('folders'))
}
$('newFolder').onclick=()=>{
 $('folderName').value=leaf(selectedSite)
 $('folderDialog').showModal()
 $('folderName').focus();$('folderName').select()
}
$('cancelFolder').onclick=()=>$('folderDialog').close()
let selectedSite=''
function setup(){
 window.resetMapView?.()
 cancelVoice();resetGPS();current=null;site=selectedSite='';rows=[]
 $('project').hidden=true
 $('active').hidden=$('survey').hidden=document.querySelector('footer').hidden=true
 $('setup').hidden=false;$('sites').replaceChildren();$('register').disabled=false
 $('notice').textContent=siteNames.size?'現場を選択してください。':'登録済みの現場はありません。'
 showChildren('',$('sites'))
 window.scrollTo(0,0)
}
async function openProject(name){
 window.resetMapView?.()
 cancelVoice();resetGPS();current=null;site='';rows=[]
 selectedSite=name
 $('setup').hidden=$('active').hidden=$('survey').hidden=document.querySelector('footer').hidden=true
 showFolders(name)
 $('project').hidden=false
 resetMaterials(name)
 $('planStatus').textContent='平面図を確認中…'
 window.scrollTo(0,0)
 try{
  const key=await io('pics','getKey',planKey(name))
  if(selectedSite===name)$('planStatus').textContent=key?'平面図を保存済み':'平面図は未登録です。'
 }catch{if(selectedSite===name)$('planStatus').textContent='平面図の保存状態を確認できません。'}
}
$('folderForm').onsubmit=async e=>{
 e.preventDefault()
 const parent=selectedSite,label=$('folderName').value.trim()
 if(!parent||$('addFolder').disabled)return
 if(!label)return $('folderName').focus()
 if(label.includes('＞'))return alert('フォルダ名に階層の区切り「＞」は使えません。')
 const name=parent+separator+label
 if(siteNames.has(name))return alert('同じ名前のフォルダまたは現場が登録されています。')
 $('addFolder').disabled=true
 try{
  await io('pics','put',true,folderPrefix+name)
  parents.set(name,parent);siteNames.add(name)
  if(selectedSite===parent&&!$('project').hidden)openProject(name)
 }catch{alert('フォルダを保存できません。端末の空き容量を確認してください。')}
 finally{$('addFolder').disabled=false}
}
$('registerForm').onsubmit=async e=>{
 e.preventDefault()
 const name=$('現場名').value.trim()
 if(!name)return $('現場名').focus()
 if(name.includes('＞'))return alert('現場名に階層の区切り「＞」は使えません。現場登録後にサブフォルダを作成してください。')
 if($('register').disabled)return
 if(siteNames.has(name))return alert('同じ現場名が登録されています。「登録済み現場」から選択してください。')
 $('register').disabled=true
 try{
  await io('pics','put',true,registrationPrefix+name)
  siteNames.add(name);$('現場名').value=''
  if(!$('setup').hidden)openProject(name)
 }catch{alert('現場を登録できません。端末の空き容量を確認してください。')}
 finally{$('register').disabled=false}
}
$('backSites').onclick=setup
function start(name){
 if(!name)return $('現場名').focus()
 $('tabs').hidden=false
 site=name;$('site').textContent=name;$('現場名').value=''
 rows=all.filter(r=>r.現場名===name).sort((a,b)=>a.石番号-b.石番号)
 $('project').hidden=true
 $('setup').hidden=true;$('active').hidden=$('survey').hidden=document.querySelector('footer').hidden=false
 if(rows.length)openRow(rows.at(-1));else create()
}
$('start').onclick=()=>start(selectedSite)
// Only remove empty forms with known defaults. Preserve unknown legacy data.
function emptyStone(r){
 if(!Array.isArray(r.pics)||filled(r))return false
 const defaults=['id','現場名','調査日','石番号','pics','発生機構','運動形態']
 return Object.entries(r).every(([k,v])=>defaults.includes(k)||v==null||v===''||(k==='形状'&&v==='転石'))
}
function finishSurvey(name){
 const ids=new Set(rows.filter(emptyStone).map(r=>r.id))
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(['rows','pics'],'readwrite')
  const store=tx.objectStore('rows'),read=store.getAll()
  tx.onabort=()=>reject(tx.error)
  // Recheck persisted records within the deletion transaction, including changes in other tabs.
  read.onsuccess=()=>{
   const keep=[]
   for(const r of read.result){
    if(r.現場名!==name)continue
    if(ids.has(r.id)&&emptyStone(r))store.delete(r.id)
    else keep.push(r)
   }
   tx.objectStore('pics').put(true,registrationPrefix+name)
   tx.oncomplete=()=>resolve(keep)
  }
 })
}
$('end').onclick=async()=>{
 if(busy||!current||!confirm('調査を終了して現場ページに戻りますか？ 石番号だけの未入力の石は自動で削除します。入力途中の記録は残ります。'))return
 busy=true
 const name=site,panels=[$('active'),$('survey'),document.querySelector('footer')]
 panels.forEach(el=>el.inert=true)
 try{
  cancelVoice();resetGPS()
  if(!emptyStone(current)&&!await save())return
  const keep=await finishSurvey(name)
  all=all.filter(r=>r.現場名!==name).concat(keep)
  await openProject(name)
 }catch{alert('調査を終了できませんでした。端末の保存状態を確認してください。')}
 finally{busy=false;panels.forEach(el=>el.inert=false)}
}
function openRow(r){
 cancelVoice();resetGPS()
 current=r
 for(const k of fields)$(k).value=r[k]??''
 if(!['転石','浮石'].includes(r.形状)){
  if(r.形状)r.旧形状=r.形状
  r.形状=r.旧形状?'':'転石'
 }
 $('形状').value=r.形状;showChoices();renderGrades()
 $('no').textContent='No. '+r.石番号
 say(valid(r)?'端末の記録　・　全 '+rows.length+' 件':'石番号を確認してください')
 gallery();window.scrollTo(0,0)
}
function create(){
 const numbered=new Map(rows.map(r=>[Number(r.石番号),r]))
 let n=1
 while(numbered.has(n)&&filled(numbered.get(n)))n++
 // Reuse the blank form left behind when an earlier stone was reopened.
 if(numbered.has(n))return openRow(numbered.get(n))
 const r={発生機構:mechanisms[0],運動形態:motions[1],id:crypto.randomUUID(),石番号:String(n),調査日:today(),現場名:site,形状:'転石',pics:[]}
 all.push(r);rows.push(r);openRow(r);save()
}
function filled(r){return (r.発生機構&&r.発生機構!==mechanismFor(r))||(r.運動形態&&r.運動形態!==motions[1])||r.pics.length||r.形状==='浮石'||r.安定度||fields.slice(1).some(k=>r[k])||r.旧形状||r.石種||r.周辺状況||r.水平距離||r.路面||r.落石高さ}
function missingFields(r){
 const empty=k=>!String(r[k]??'').trim()
 const missing=[]
 const gps=groups.location.filter(empty)
 if(gps.length)missing.push(['GPS情報（'+gps.join('・')+'）',gps[0]])
 if(!r.pics.length)missing.push(['写真','shoot'])
 for(const k of [...groups.size,'勾配','安定度'])if(empty(k))missing.push([k,k==='安定度'?'grades':k])
 return missing
}
async function advanceStone(){
 if(busy||!current)return
 if(!valid(current))return say('石番号の重複または入力誤りを確認してください')
 const stone=current
 busy=true
 try{if(await save()&&current===stone&&filled(stone))create()}finally{busy=false}
}
$('next').onclick=()=>{
 if(busy||!current)return
 if(!valid(current))return say('石番号の重複または入力誤りを確認してください')
 const missing=missingFields(current)
 if(!missing.length)return advanceStone()
 $('missingTitle').textContent='石番号 '+current.石番号+' の未入力項目'
 $('missingList').replaceChildren(...missing.map(([label])=>{
  const item=document.createElement('li');item.textContent=label;return item
 }))
 $('continueStone').hidden=!filled(current)
 $('missingDialog').showModal()
}
$('returnToStone').onclick=()=>{
 $('missingDialog').close()
 const first=missingFields(current)[0]
 if(first)$(first[1]).scrollIntoView({block:'center'})
}
$('continueStone').onclick=()=>{
 $('missingDialog').close()
 return advanceStone()
}
$('show').onclick=()=>{
 if(busy)return
 $('list').replaceChildren()
 for(const r of [...rows].sort((a,b)=>a.石番号-b.石番号)){
 const b=document.createElement('button');b.textContent='No. '+r.石番号+'　'+(r.現場名||'地点未入力')+'　 /　'+r.pics.length+'枚'
 b.onclick=()=>{$('records').close();openRow(r)}
 $('list').append(b)
 }
 $('records').showModal()
}
let generation=0
async function gallery(){
 const g=++generation
 urls.forEach(u=>URL.revokeObjectURL(u));urls=[];$('photos').replaceChildren()
 $('count').textContent=current.pics.length+' 枚'
 for(const [i,id] of current.pics.entries()){
 const blob=await io('pics','get',id);if(g!==generation)return
 const url=URL.createObjectURL(blob);urls.push(url)
 const b=document.createElement('button');b.innerHTML='<img alt="写真" src="'+url+'">'+(i+1)+'枚目'
 b.onclick=()=>{
 if(busy)return
 document.querySelector('#preview img').src=url
 $('remove').onclick=async()=>{
 if(!confirm('この写真を削除し、以降の番号を詰めますか？'))return
 current.pics.splice(i,1)
 if(await save())await io('pics','delete',id);else current.pics.splice(i,0,id)
 $('preview').close();gallery()
 }
 $('preview').showModal()
 }
 $('photos').append(b)
 }}
function frame(w,h){
 const size=+$('limit').value
 if(size===1600){const s=Math.min(1,1600/Math.max(w,h));return [Math.round(w*s),Math.round(h*s)]}
 const short=size===4608?2592:960
 return w>=h?[size,short]:[short,size]
}
const photoPreference='jpgSizeWG80'
try{
 const saved=localStorage.getItem(photoPreference)
 if(['1280','4608','1600'].includes(saved))$('limit').value=saved
}catch{}
$('limit').onchange=()=>{try{localStorage.setItem(photoPreference,$('limit').value)}catch{}}
video.onresize=()=>{
 const w=video.videoWidth,h=video.videoHeight
 if(w&&h)$('res').textContent='映像 '+w+'×'+h+' → JPG '+frame(w,h).join('×')
}
async function encodePhoto(canvas,matchWG80){
 const encode=async quality=>{
  const blob=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',quality))
  if(blob?.type!=='image/jpeg')throw Error('JPEG変換に失敗しました')
  return blob
 }
 if(!matchWG80)return encode(.9)
 // Keep the closest encoding, including when the browser rounds quality levels.
 const target=250000
 let low=1,high=98,quality=85,best
 while(low<=high){
  const blob=await encode(quality/100)
  if(!best||Math.abs(blob.size-target)<Math.abs(best.size-target))best=blob
  if(Math.abs(best.size-target)<=12500)break
  if(blob.size>target)high=quality-1
  else low=quality+1
  quality=Math.floor((low+high)/2)
 }
 return best
}
async function add(source){
 const w=source.videoWidth||source.naturalWidth,h=source.videoHeight||source.naturalHeight
 if(!w||!h)throw Error()
 const c=document.createElement('canvas'),[W,H]=frame(w,h)
 c.width=W;c.height=H
 const ratio=Math.min(W/w,H/h),ctx=c.getContext('2d')
 ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H)
 ctx.drawImage(source,(W-w*ratio)/2,(H-h*ratio)/2,w*ratio,h*ratio)
 const blob=await encodePhoto(c,$('limit').value==='1280')
 c.width=c.height=1
 const id=crypto.randomUUID()
 await io('pics','put',blob,id);current.pics.push(id)
 if(!await save()){current.pics.pop();throw Error()}
}
$('files').onchange=async e=>{
 if(busy)return
 busy=true
 try{for(const f of e.target.files){
 const img=new Image();img.src=URL.createObjectURL(f)
 try{await img.decode();await add(img)}finally{URL.revokeObjectURL(img.src)}
 }}catch{alert('一部の写真を保存できません。形式と空き容量をご確認ください。')}
 finally{busy=false;e.target.value='';gallery()}
}
function count(){ $('counter').textContent='No. '+current.石番号+'　｜　'+current.pics.length+' 枚'}
function stop(){
 token++;video.srcObject?.getTracks().forEach(t=>t.stop());video.srcObject=null
 if($('cam').open)$('cam').close()
 gallery()
}
$('shoot').onclick=async()=>{
 if(busy)return
 cancelVoice()
 const t=++token
 try{
 $('cam').showModal();count();$('snap').disabled=true
 const wg80=$('limit').value==='1280'
 const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:wg80?1280:4608},height:{ideal:wg80?960:2592},aspectRatio:{ideal:wg80?4/3:16/9}},audio:false})
 if(t!==token){stream.getTracks().forEach(track=>track.stop());return}
 video.srcObject=stream;await video.play();$('snap').disabled=false
 }catch{if(t===token){stop();alert('カメラを利用できません。HTTPSとカメラの許可をご確認ください。「写真を追加」も使えます。')}}
}
$('done').onclick=stop;$('cam').oncancel=e=>{e.preventDefault();if(!busy)stop()}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&$('cam').open)stop()})
$('snap').onclick=async()=>{
 if(busy)return
 busy=$('snap').disabled=$('done').disabled=true
 try{await add(video);count();if(!$('cam').open)gallery()}
 catch{alert('写真の保存に失敗しました。空き容量をご確認ください。')}
 finally{busy=$('snap').disabled=$('done').disabled=false}
}
let exportContext
function showExport(name,records,record=null){
 if(busy)return
 if(!record&&!records.some(filled))return alert('この現場には書き出せる調査記録がありません。')
 exportContext={site:name,rows:[...records],current:record}
 $('single').hidden=!record
 $('total').textContent=name+'　'+records.filter(filled).length+' 件　 /　写真 '+records.reduce((n,r)=>n+r.pics.length,0)+' 枚'
 $('export').showModal()
}
$('out').onclick=()=>showExport(site,rows,current)
$('projectExport').onclick=()=>showExport(selectedSite,all.filter(r=>r.現場名===selectedSite))
function csv(data,keys){
 const quote=v=>{let s=String(v??'');if(/^[=+@-]/.test(s)&&!/^-\d+(\.\d+)?$/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
 return '\ufeff'+[keys,...data.map(r=>keys.map(k=>r[k]))].map(a=>a.map(quote).join(',')).join('\r\n')
}
for(const mode of ['zip','single','csv'])$(mode).onclick=async()=>{
 if(busy)return
 if(!exportContext)return
 const {site,rows,current}=exportContext
 if(mode==='single'&&!current)return
 let data=(mode==='single'?[current]:rows.filter(filled)).sort((a,b)=>a.石番号-b.石番号)
 if(!data.length)return alert('書き出せる調査記録がありません。')
 if(mode!=='single'&&data.length<rows.length&&!confirm('未入力の石を除き、調査記録'+data.length+'件を書き出しますか？'))return
 if(!data.every(r=>valid(r,rows)))return alert('石番号に重複または入力誤りがあります')
 busy=true
 $('export').oncancel=e=>e.preventDefault()
 $('export').querySelectorAll('button').forEach(b=>b.disabled=true)
 try{
 const folder=site.replace(/[\\/:*?"<>|\x00-\x1F]/g,'_').replace(/[. ]+$/,'')||'現場'
 data=data.map(withChoices)
 const archive=new JSZip(),z=archive.folder(folder)
 const points=surveyPoints(data)
 z.file('落石位置.gpx',makeGpx(points))
 z.file('EN表_入力用.csv',csv(data,en))
 if(data.some(r=>r.水平距離))z.file('EN表_水平距離.csv',csv(data,['石番号','水平距離']))
 z.file('落石調査票_入力用.csv',csv(data,['現場名',...groups.base,'形状',...groups.location,...groups.size,'勾配','安定度','予防工',...groups.dimensions,'所見','発生機構','運動形態']))
 if(mode!=='csv')z.folder('写真まとめ')
 z.file('記録.json',JSON.stringify(data.map(({pics,...r})=>({...r,写真枚数:pics.length})),null,2))
 if(mode!=='csv')for(const r of data)for(const [i,id] of r.pics.entries()){
 const blob=await io('pics','get',id);if(!blob)throw Error('写真が見つかりません。')
 z.file('写真まとめ/'+r.石番号+'-'+(i+1)+'.jpg',await blob.arrayBuffer())
 }
 const a=document.createElement('a')
 const blob=await archive.generateAsync({type:'blob'},p=>$('total').textContent='作成中 '+Math.floor(p.percent)+'%')
 a.download=folder+'_岩録_'+today()+'_'+data[0].石番号+'-'+data.at(-1).石番号+'_'+Date.now()+'.zip'
 const download=()=>{
 a.href=URL.createObjectURL(blob)
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 }
 $('export').close();say('書き出し先をご確認ください')
 const payload={files:[new File([blob],a.download,{type:'application/zip'})]}
 if(/iPhone|iPad|Android/.test(navigator.userAgent)){
 $('share').hidden=!navigator.canShare?.(payload)
 $('delivery').hidden=true
 $('filename').textContent=a.download+'　'+(blob.size/1048576).toFixed(2)+' MB'
 $('share').onclick=async()=>{try{await navigator.share(payload);$('sharebox').close()}catch(e){if(e.name!=='AbortError')alert('共有できません。端末への保存をお試しください。')}}
 $('download').onclick=()=>{download();$('delivery').hidden=false}
 $('sharebox').onclose=()=>{$('share').onclick=$('download').onclick=null}
 $('sharebox').showModal()
 }else download()
 }catch(err){alert('書き出し失敗。'+err.message)}finally{busy=false;$('export').oncancel=null;$('export').querySelectorAll('button').forEach(b=>b.disabled=false)}
}
const scope=location.pathname.endsWith('/')?location.pathname:location.pathname.slice(0,location.pathname.lastIndexOf('/')+1)
const base=scope||'/'
const req=indexedDB.open('iwaroku-'+base,1)
req.onupgradeneeded=()=>{req.result.createObjectStore('rows',{keyPath:'id'});req.result.createObjectStore('pics')}
req.onerror=()=>$('notice').textContent=('保存領域を開けません。通常ブラウザで開いてください')
if(location.protocol==='https:'&&'serviceWorker' in navigator)navigator.serviceWorker.register(base+'sw.js',{scope:base}).catch(()=>say('オフライン準備に失敗しました'))
req.onsuccess=async()=>{
 db=req.result;all=await io('rows','getAll')
 for(const r of all)r.現場名=r.現場名?.trim()||'旧記録（現場未設定）'
 for(const r of all)siteNames.add(r.現場名)
 for(const prefix of [registrationPrefix,planPrefix,folderPrefix]){
  const keys=await io('pics','getAllKeys',IDBKeyRange.bound(prefix,prefix+'\uffff'))
  for(const key of keys){
   const name=key.slice(prefix.length)
   siteNames.add(name)
   if(prefix===folderPrefix){
    const parent=name.slice(0,name.lastIndexOf(separator))
    parents.set(name,parent);siteNames.add(parent)
   }
  }
 }
 setup()
}
