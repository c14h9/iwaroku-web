'use strict'
const $=id=>document.getElementById(id), video=document.querySelector('video')
const groups={base:['石番号','調査日','現場名','調査者'],size:['高さ','幅','奥行'],geo:['勾配','安定度','標高','路面','水平距離','落石高さ'],obs:['石種','形状','周辺状況','所見']}
const fields=Object.values(groups).flat(), en=['石番号',...groups.size,...groups.geo.slice(0,4)]
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
let db,current,rows=[],urls=[],speech,busy=false,token=0
const say=s=>$('status').textContent=s
const numeric=k=>[...groups.size,...groups.geo,'石番号'].includes(k)&&k!=='安定度'
for(const [group,keys] of Object.entries(groups)){
 for(const k of keys){
 const unit=k==='勾配'?'°':numeric(k)&&k!=='石番号'?'m':''
 const l=document.createElement('label')
 if(['周辺状況','所見'].includes(k))l.className='wide'
 l.innerHTML=k+(unit?'（'+unit+'）':'')+'<div>'+(l.className?'<textarea rows="2"></textarea>':'<input type="'+(k==='調査日'?'date':'text')+'">')+'</div>'
 $(group).append(l)
 const input=l.querySelector('input,textarea');input.id=k
 if(k==='安定度'){input.inputMode='numeric';input.placeholder='1〜5'}
 if(numeric(k))input.inputMode=k==='石番号'?'numeric':'decimal'
 input.oninput=()=>{current[k]=input.value.normalize('NFKC').trim();save()}
 if(k==='調査日')continue
 const b=document.createElement('button');b.setAttribute('aria-label',k+'を音声入力')
 b.innerHTML='<svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5M9 22h6"/></svg>'
 b.onclick=()=>dictate(k,b);input.after(b)
 }}
function dictate(k,b){
 if(speech){speech.stop();return}
 const SR=window.SpeechRecognition||window.webkitSpeechRecognition
 const fallback=()=>{say('キーボードのマイクをご利用ください');$(k).focus()}
 if(!SR)return fallback()
 const id=current.id
 try{
 const r=speech=new SR();r.lang='ja-JP'
 r.onresult=e=>{
 if(current.id!==id)return
 let v=e.results[0][0].transcript.normalize('NFKC').trim()
 if(numeric(k)){
 v=v.replace(/メートル|度|°|m|。/g,'').replace(/点|てん/g,'.').replace(/\s/g,'')
 if(!/^-?\d+(\.\d+)?$/.test(v))return say('数値を確認してください　'+v)
 }
 $(k).value=(['所見','周辺状況'].includes(k)?$(k).value:'')+v;$(k).oninput()
 }
 r.onerror=fallback;r.onend=()=>{b.classList.remove('live');speech=null;if($('status').textContent.includes('聞き取り'))say('音声入力終了')}
 r.start();b.classList.add('live');say(k+'を聞き取り中　再タップで停止')
 }catch{speech=null;fallback()}
}
function io(store,method,...args){
 return new Promise((ok,fail)=>{
 const tx=db.transaction(store,method.startsWith('get')?'readonly':'readwrite')
 const req=tx.objectStore(store)[method](...args)
 tx.oncomplete=()=>ok(req.result);tx.onabort=()=>fail(tx.error)
 })
}
function valid(r){return /^[1-9]\d{0,7}$/.test(r.石番号)&&!rows.some(o=>o!==r&&o.石番号===r.石番号)}
async function save(){
 const r=current
 $('no').textContent='No. '+(r.石番号||'—')
 say('保存中…')
 try{await io('rows','put',r);if(r===current)say(valid(r)?'✓ 端末に保存済み　・　全 '+rows.length+' 件':'石番号は重複のない正の整数にしてください');return true}
 catch{say('保存失敗　空き容量を確認してください');return false}
}
function openRow(r){
 speech?.abort()
 current=r;for(const k of fields)$(k).value=r[k]||''
 $('no').textContent='No. '+r.石番号
 say(valid(r)?'端末の記録　・　全 '+rows.length+' 件':'石番号を確認してください')
 gallery();window.scrollTo(0,0)
}
function create(){
 const n=Math.max(0,...rows.map(r=>valid(r)?+r.石番号:0))+1
 const r={id:crypto.randomUUID(),石番号:String(n),調査日:today(),現場名:current?.現場名||'',調査者:current?.調査者||'',pics:[]}
 rows.push(r);openRow(r);save()
}
function filled(r){return r.pics.length||fields.slice(4).some(k=>r[k])}
$('next').onclick=async()=>{if(busy||!valid(current))return say('処理中または石番号に誤りがあります');if(!filled(current))return say('写真、寸法、位置、観察記録のいずれかを入力してください');busy=true;try{if(await save())create()}finally{busy=false}}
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
try{$('limit').value=localStorage.getItem('jpgSize')||'4608'}catch{}
$('limit').onchange=()=>{try{localStorage.setItem('jpgSize',$('limit').value)}catch{}}
video.onresize=()=>{
 const w=video.videoWidth,h=video.videoHeight
 if(w&&h)$('res').textContent='映像 '+w+'×'+h+' → JPG '+frame(w,h).join('×')
}
async function add(source){
 const w=source.videoWidth||source.naturalWidth,h=source.videoHeight||source.naturalHeight
 if(!w||!h)throw Error()
 const c=document.createElement('canvas'),[W,H]=frame(w,h)
 c.width=W;c.height=H
 const ratio=Math.min(W/w,H/h),ctx=c.getContext('2d')
 ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H)
 ctx.drawImage(source,(W-w*ratio)/2,(H-h*ratio)/2,w*ratio,h*ratio)
 const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.9))
 if(!blob||blob.type!=='image/jpeg')throw Error()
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
 speech?.abort()
 const t=++token
 try{
 $('cam').showModal();count();$('snap').disabled=true
 const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:4608},height:{ideal:2592},aspectRatio:{ideal:$('limit').value==='1280'?4/3:16/9}},audio:false})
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
$('out').onclick=()=>{if(!busy){$('total').textContent=rows.length+' 件　 /　写真 '+rows.reduce((n,r)=>n+r.pics.length,0)+' 枚';$('export').showModal()}}
function csv(data,keys){
 const quote=v=>{let s=String(v??'');if(/^[=+@-]/.test(s)&&!/^-\d+(\.\d+)?$/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
 return '\ufeff'+[keys,...data.map(r=>keys.map(k=>r[k]))].map(a=>a.map(quote).join(',')).join('\r\n')
}
for(const mode of ['zip','single','csv'])$(mode).onclick=async()=>{
 if(busy)return
 const data=(mode==='single'?[current]:rows.filter(filled)).sort((a,b)=>a.石番号-b.石番号)
 if(!data.length)return alert('調査地点のみの記録は全件出力から除外します。個別に出力してください。')
 if(mode!=='single'&&data.length<rows.length&&!confirm('調査地点のみの記録を除いた'+data.length+'件を出力しますか？'))return
 if(!data.every(valid))return alert('石番号に重複または入力誤りがあります')
 busy=true
 $('export').oncancel=e=>e.preventDefault()
 $('export').querySelectorAll('button').forEach(b=>b.disabled=true)
 try{
 const z=new JSZip()
 z.file('EN表_入力用.csv',csv(data,en));z.file('EN表_水平距離.csv',csv(data,['石番号','水平距離']))
 z.file('落石調査票_入力用.csv',csv(data,fields))
 z.file('記録.json',JSON.stringify(data.map(({pics,...r})=>({...r,写真枚数:pics.length})),null,2))
 if(mode!=='csv')for(const r of data)for(const [i,id] of r.pics.entries()){
 const blob=await io('pics','get',id);if(!blob)throw Error()
 z.file('写真まとめ/'+r.石番号+'-'+(i+1)+'.jpg',await blob.arrayBuffer())
 }
 const a=document.createElement('a')
 const blob=await z.generateAsync({type:'blob'},p=>$('total').textContent='作成中 '+Math.floor(p.percent)+'%')
 a.download='岩録_'+today()+'_'+data[0].石番号+'-'+data.at(-1).石番号+'_'+Date.now()+'.zip'
 const download=()=>{
 a.href=URL.createObjectURL(blob)
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 }
 $('export').close();say('書き出し先をご確認ください')
 const payload={files:[new File([blob],a.download,{type:'application/zip'})]}
 if(navigator.canShare?.(payload)&&/iPhone|iPad|Android/.test(navigator.userAgent)){
 $('filename').textContent=a.download+'　'+(blob.size/1048576).toFixed(2)+' MB'
 $('share').onclick=async()=>{try{await navigator.share(payload);$('sharebox').close()}catch(e){if(e.name!=='AbortError')alert('共有できません。端末への保存をお試しください。')}}
 $('download').onclick=download
 $('sharebox').onclose=()=>{$('share').onclick=$('download').onclick=null}
 $('sharebox').showModal()
 }else download()
 }catch{alert('書き出し失敗。1件ずつお試しください。')}finally{busy=false;$('export').oncancel=null;$('export').querySelectorAll('button').forEach(b=>b.disabled=false)}
}
const scope=location.pathname.endsWith('/')?location.pathname:location.pathname.slice(0,location.pathname.lastIndexOf('/')+1)
const base=scope||'/'
const req=indexedDB.open('iwaroku-'+base,1)
req.onupgradeneeded=()=>{req.result.createObjectStore('rows',{keyPath:'id'});req.result.createObjectStore('pics')}
req.onerror=()=>say('保存領域を開けません。通常ブラウザで開いてください')
if(location.protocol==='https:'&&'serviceWorker' in navigator)navigator.serviceWorker.register(base+'sw.js',{scope:base}).catch(()=>say('オフライン準備に失敗しました'))
req.onsuccess=async()=>{db=req.result;rows=await io('rows','getAll');rows.sort((a,b)=>a.石番号-b.石番号);if(rows.length)openRow(rows.at(-1));else create()}
