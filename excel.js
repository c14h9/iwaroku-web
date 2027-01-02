'use strict'
const templateInputs=['templateZip','energyFile','reportFile']
for(const id of templateInputs)document.getElementById(id).onchange=()=>{
 if(id==='templateZip')$('energyFile').value=$('reportFile').value=''
 else $('templateZip').value=''
 $('templateState').textContent='選択したひな形で出力します。'
}
async function getTemplates(){
 const file=$('templateZip').files[0]
 if(file){
  const zip=await JSZip.loadAsync(file)
  const find=async name=>{
   const item=zip.file(name)
   if(!item)throw Error('ひな形ZIPにはEN表.xlsxと落石調査表.xlsxが必要です。')
   return item.async('blob')
  }
  return {energy:await find('EN表.xlsx'),report:await find('落石調査表.xlsx')}
 }
 const energy=$('energyFile').files[0],report=$('reportFile').files[0]
 if(energy&&report)return {energy,report}
 if(!energy&&!report){
  const saved=await io('pics','get','excel-templates-v1')
  if(saved)return saved
 }
 $('excelOptions').open=true
 throw Error('Excelひな形の設定で、ひな形ZIPまたはExcel 2冊を選んでください。')
}
async function rememberTemplates(pair){
 if(!templateInputs.some(k=>$(k).files.length))return
 try{
  await io('pics','put',{energy:pair.energy.slice(),report:pair.report.slice()},'excel-templates-v1')
  for(const id of templateInputs)$(id).value=''
 }catch{alert('ひな形を端末に保存できませんでした。次回も選択してください。')}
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
 return {records}
}

async function attachStonePhotos(book,path,sheet,records,page,photo){
 const parse=s=>new DOMParser().parseFromString(s,'application/xml')
 const serialize=d=>new XMLSerializer().serializeToString(d)
 const ns='http://schemas.openxmlformats.org/package/2006/relationships'
 const xdr='http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing'
 const a='http://schemas.openxmlformats.org/drawingml/2006/main'
 const rns='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 const types='http://schemas.openxmlformats.org/package/2006/content-types'
 const base=path.slice(0,path.lastIndexOf('/')+1)
 const relPath=base+'_rels/'+path.split('/').pop()+'.rels'
 const rel=book.file(relPath)?parse(await book.file(relPath).async('string')):parse('<Relationships xmlns="'+ns+'"/>')
 const resolve=target=>{
  const parts=(base+target).split('/'),out=[]
  for(const p of parts)if(p==='..')out.pop();else if(p&&p!=='.')out.push(p)
  return out.join('/')
 }
 let drawingRef=sheet.getElementsByTagName('drawing')[0]
 let drawingPath
 const content=parse(await book.file('[Content_Types].xml').async('string'))
 if(drawingRef){
  const id=drawingRef.getAttributeNS(rns,'id')
  const link=[...rel.documentElement.children].find(x=>x.getAttribute('Id')===id)
  if(!link)throw Error('写真欄の図形参照が見つかりません。')
  drawingPath=resolve(link.getAttribute('Target'))
 }else{
  let n=1
  while(book.file('xl/drawings/iwaroku'+n+'.xml'))n++
  drawingPath='xl/drawings/iwaroku'+n+'.xml'
  let id=1
  while([...rel.documentElement.children].some(x=>x.getAttribute('Id')==='rId'+id))id++
  const link=rel.createElementNS(ns,'Relationship')
  for(const [k,v] of Object.entries({Id:'rId'+id,Type:rns+'/drawing',Target:'../drawings/iwaroku'+n+'.xml'}))link.setAttribute(k,v)
  rel.documentElement.append(link)
  drawingRef=sheet.createElementNS(sheet.documentElement.namespaceURI,'drawing')
  drawingRef.setAttributeNS(rns,'r:id','rId'+id)
  const following=[...sheet.documentElement.children].find(x=>['legacyDrawing','legacyDrawingHF','picture','oleObjects','controls','webPublishItems','tableParts','extLst'].includes(x.localName))
  sheet.documentElement.insertBefore(drawingRef,following||null)
  const override=content.createElementNS(types,'Override')
  override.setAttribute('PartName','/'+drawingPath);override.setAttribute('ContentType','application/vnd.openxmlformats-officedocument.drawing+xml')
  content.documentElement.append(override)
 }
 const drawing=book.file(drawingPath)?parse(await book.file(drawingPath).async('string')):parse('<xdr:wsDr xmlns:xdr="'+xdr+'" xmlns:a="'+a+'"/>')
 const drawingRelPath=drawingPath.replace(/([^/]+)$/,'_rels/$1.rels')
 const links=book.file(drawingRelPath)?parse(await book.file(drawingRelPath).async('string')):parse('<Relationships xmlns="'+ns+'"/>')
 const starts=[4,22,59,77,114,132,169,187,224,242]
 // Replace pictures inside the designated photo cells, retaining the stability diagrams.
 for(const anchor of [...drawing.documentElement.children]){
  const from=anchor.getElementsByTagNameNS(xdr,'from')[0]
  if(!from)continue
  const col=+from.getElementsByTagNameNS(xdr,'col')[0]?.textContent
  const row=+from.getElementsByTagNameNS(xdr,'row')[0]?.textContent+1
  const last=Math.max(...records.keys())-(page-1)*10
  if(row>1+55*Math.ceil(last/2)){anchor.remove();continue}
  const ours=[...anchor.getElementsByTagNameNS(xdr,'cNvPr')].some(x=>x.getAttribute('name')?.startsWith('岩録写真 '))
  if(ours||col>=18&&col<35&&starts.some(n=>row>=n&&row<n+16))anchor.remove()
 }
 let id=Math.max(0,...[...drawing.getElementsByTagNameNS(xdr,'cNvPr')].map(x=>+x.getAttribute('id')))+1
 let relId=1
 const colWidths=Array.from({length:35},(_,i)=>{
  const c=[...sheet.getElementsByTagName('col')].find(c=>+c.getAttribute('min')<=i+1&&+c.getAttribute('max')>=i+1)
  const w=+(c?.getAttribute('width')||sheet.querySelector('sheetFormatPr')?.getAttribute('defaultColWidth')||8.43)
  return Math.floor((256*w+Math.floor(128/7))/256*7)
 })
 const height=row=>+(sheet.querySelector('row[r="'+row+'"]')?.getAttribute('ht')||sheet.querySelector('sheetFormatPr')?.getAttribute('defaultRowHeight')||15)*4/3
 const marker=(x,y)=>{
  let col=0,row=1
  while(col<colWidths.length-1&&x>=colWidths[col])x-=colWidths[col++]
  while(y>=height(row)&&row<1048576)y-=height(row++)
  return '<xdr:col>'+col+'</xdr:col><xdr:colOff>'+Math.round(x*9525)+'</xdr:colOff><xdr:row>'+(row-1)+'</xdr:row><xdr:rowOff>'+Math.round(y*9525)+'</xdr:rowOff>'
 }
 for(const [slot,start] of starts.entries()){
  const record=records.get((page-1)*10+slot+1)
  if(!record?.pics?.length)continue
  if(!photo)throw Error('写真の読み込み処理が指定されていません。')
  for(const [index,key] of record.pics.entries()){
   const blob=await photo(key),url=URL.createObjectURL(blob),img=new Image()
   try{img.src=url;await img.decode()}catch{throw Error('石番号 '+record.石番号+' の写真を読み込めません。')}finally{URL.revokeObjectURL(url)}
   const bytes=new Uint8Array(await blob.arrayBuffer())
   const ext=bytes[0]===255&&bytes[1]===216?'jpg':bytes[0]===137&&bytes[1]===80?'png':null
   if(!ext)throw Error('写真はJPEGまたはPNGを使用してください。')
   const half=index%2,items=Math.ceil((record.pics.length-half)/2),pos=Math.floor(index/2)
   const columns=Math.ceil(Math.sqrt(items)),rows=Math.ceil(items/columns)
   const top=start+half*8
   const width=colWidths.slice(18,35).reduce((a,b)=>a+b,0)
   const fullHeight=Array.from({length:8},(_,i)=>height(top+i)).reduce((a,b)=>a+b,0)
   const cw=width/columns,ch=fullHeight/rows
   const scale=Math.min((cw-8)/img.naturalWidth,(ch-8)/img.naturalHeight)
   const w=img.naturalWidth*scale,h=img.naturalHeight*scale
   const x=colWidths.slice(0,18).reduce((a,b)=>a+b,0)+(pos%columns)*cw+(cw-w)/2
   const y=Array.from({length:top-1},(_,i)=>height(i+1)).reduce((a,b)=>a+b,0)+Math.floor(pos/columns)*ch+(ch-h)/2
   while([...links.documentElement.children].some(x=>x.getAttribute('Id')==='rId'+relId))relId++
   const rid='rId'+relId++
   let media='iwaroku-'+page+'-'+record.石番号+'-'+(index+1),suffix=0
   while(book.file('xl/media/'+media+'.'+ext))media='iwaroku-'+page+'-'+record.石番号+'-'+(index+1)+'-'+(++suffix)
   book.file('xl/media/'+media+'.'+ext,bytes)
   const link=links.createElementNS(ns,'Relationship')
   for(const [k,v] of Object.entries({Id:rid,Type:rns+'/image',Target:'../media/'+media+'.'+ext}))link.setAttribute(k,v)
   links.documentElement.append(link)
   if(![...content.documentElement.children].some(x=>x.getAttribute('Extension')?.toLowerCase()===ext)){
    const def=content.createElementNS(types,'Default')
    def.setAttribute('Extension',ext);def.setAttribute('ContentType','image/'+(ext==='jpg'?'jpeg':'png'));content.documentElement.append(def)
   }
   const xml='<xdr:oneCellAnchor xmlns:xdr="'+xdr+'" xmlns:a="'+a+'" xmlns:r="'+rns+'"><xdr:from>'+marker(x,y)+'</xdr:from><xdr:ext cx="'+Math.round(w*9525)+'" cy="'+Math.round(h*9525)+'"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="'+id+++'" name="岩録写真 '+record.石番号+'-'+(index+1)+'"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="'+rid+'"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>'
   drawing.documentElement.append(drawing.importNode(parse(xml).documentElement,true))
  }
 }
 book.file(drawingPath,serialize(drawing));book.file(drawingRelPath,serialize(links))
 book.file(relPath,serialize(rel));book.file('[Content_Types].xml',serialize(content))
}


async function addWorkbooks(folder,data,energy,report,photo){
 if(data.some(r=>+r.石番号>400))throw Error('この調査票は石番号1～400に対応しています。')
 for(const [file,isReport] of [[energy,false],[report,true]]){
  const result=await makeWorkbook(file,data,isReport,photo)
  folder.file(isReport?'落石調査表.xlsx':'EN表.xlsx',result)
 }
}

// Edit only the relevant Open XML parts so drawings, styles and print settings survive.
async function makeWorkbook(file,data,report,photo){
 const templateOnly=data==null
 data=data||[]
 const book=await JSZip.loadAsync(file)
 const mismatch=()=>{throw Error((report?'落石調査表':'落石エネルギー表')+'のひな形を確認してください。')}
 const read=async path=>{
  const part=book.file(path)
  if(!part)mismatch()
  // Some Excel writers prefix SpreadsheetML elements with x:.
  let text=await part.async('string')
  if(text.includes('xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')){
   text=text.replace(/<(\/?)x:/g,'<$1').replace('xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"','xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')
  }
  const xml=new DOMParser().parseFromString(text,'application/xml')
  if(xml.querySelector('parsererror'))mismatch()
  return xml
 }
 const write=(path,doc)=>book.file(path,new XMLSerializer().serializeToString(doc))
 const node=(doc,tag,attrs={})=>{
  const el=doc.createElementNS(doc.documentElement.namespaceURI,tag)
  for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v)
  return el
 }
 const workbook=await read('xl/workbook.xml'),sheets=[...workbook.querySelectorAll('sheet')]
 const rel=await read('xl/_rels/workbook.xml.rels')
 const paths=sheets.map(s=>{
  const target=rel.querySelector('[Id="'+s.getAttribute('r:id')+'"]').getAttribute('Target')
  return target.startsWith('/')?target.slice(1):'xl/'+target
 })
 if(sheets[0].getAttribute('name')!=='入力用'||sheets.length!==(report?42:2)||sheets[1].getAttribute('name')!==(report?'1～10':'1'))mismatch()
 const tablePath='xl/tables/table1.xml',table=await read(tablePath)
 const cols=table.querySelector('tableColumns')
 const headers=['No.',...en.slice(1)]
 if(![8,10].includes(cols.children.length)||[...cols.children].some((c,i)=>c.getAttribute('name')!==headers[i]))mismatch()
 const input=await read(paths[0]),sheetData=input.querySelector('sheetData')
 const rowMap=new Map([...sheetData.children].map(r=>[+r.getAttribute('r'),r]))
 const maxNo=templateOnly?(report?400:148):Math.max(...data.map(r=>+r.石番号))
 const end=maxNo+2
 for(const [n,row] of rowMap)if(n>end){
  for(const c of [...row.children])if(/^[A-J]\d+$/.test(c.getAttribute('r')))c.remove()
  if(!row.children.length)row.remove()
 }
 if(!Number.isInteger(end)||end<3||end>402)mismatch()
 for(let i=cols.children.length;i<10;i++)cols.append(node(table,'tableColumn',{id:i+1,name:headers[i]}))
 cols.setAttribute('count',10)
 for(const e of table.querySelectorAll('table,autoFilter'))e.setAttribute('ref','A2:J'+end)
 write(tablePath,table)
 input.querySelector('dimension')?.setAttribute('ref','A2:L'+Math.max(8,end))
 const widths=input.querySelector('cols')
 for(const col of [...widths.children]){
  const lo=+col.getAttribute('min'),hi=+col.getAttribute('max')
  if(hi<9||lo>10)continue
  if(lo<9){const left=col.cloneNode();left.setAttribute('max',8);col.before(left)}
  if(hi>10){const right=col.cloneNode();right.setAttribute('min',11);col.after(right)}
  col.remove()
 }
 const next=[...widths.children].find(c=>+c.getAttribute('min')>10)
 for(const [i,width] of [[9,75],[10,24]])widths.insertBefore(node(input,'col',{min:i,max:i,width,customWidth:1}),next)
 const byNo=new Map(data.map(r=>[+r.石番号,r]))
 function value(c,v){
  c.replaceChildren();c.removeAttribute('t')
  if(v==null||v==='')return
  if(typeof v==='number'){
   if(!Number.isFinite(v))throw Error('数値を確認してください。'+c.getAttribute('r'))
   const x=node(c.ownerDocument,'v');x.textContent=v;c.append(x)
  }else{
   const x=node(c.ownerDocument,'is'),t=node(c.ownerDocument,'t')
   c.setAttribute('t','inlineStr');t.textContent=v;x.append(t);c.append(x)
  }
 }
 for(let n=2;n<=end;n++){
  let row=rowMap.get(n)
  if(!row){row=node(input,'row',{r:n});sheetData.append(row)}
  const record=byNo.get(n-2)
  for(let i=n===2?8:0;i<10;i++){
   const letter='ABCDEFGHIJ'[i],ref=letter+n
   let c=row.querySelector('[r="'+ref+'"]')
   if(!c){
    const sample=rowMap.get(n===2?2:3).querySelector('[r="'+(i>=8?'H':letter)+(n===2?2:3)+'"]')
    c=node(input,'c',{r:ref,s:sample?.getAttribute('s')||0})
    row.insertBefore(c,[...row.children].find(x=>x.getAttribute('r')[0]>letter)||null)
   }
   if(n===2){value(c,headers[i]);continue}
   if(i===0){if(!c.querySelector('f'))value(c,n-2);continue}
   if(templateOnly&&i<8)continue
   const raw=record?.[en[i]]
   value(c,raw==null||raw===''?null:i<8?Number(raw):raw)
  }
 }
 write(paths[0],input)
 const pages=templateOnly?(report?40:1):Math.ceil(maxNo/(report?10:64))
 const manifest=await read('[Content_Types].xml')
 if(report){
  const lastTitle=((pages-1)*10+1)+'～'+maxNo
  sheets[pages].setAttribute('name',lastTitle)
  for(let i=pages+1;i<=(templateOnly?40:41);i++){
   sheets[i].remove()
   rel.querySelector('[Id="'+sheets[i].getAttribute('r:id')+'"]').remove()
   const sheetRel=paths[i].replace('worksheets/','worksheets/_rels/')+'.rels'
   const remove=path=>{
    book.remove(path)
    manifest.querySelector('[PartName="/'+path+'"]')?.remove()
   }
   if(book.file(sheetRel)){
    for(const link of (await read(sheetRel)).documentElement.children){
     const path=link.getAttribute('Target').replace(/^\.\.\//,'xl/')
     if(path.startsWith('xl/drawings/')){
      remove(path);remove(path.replace('drawings/','drawings/_rels/')+'.rels')
     }
    }
    remove(sheetRel)
   }
   remove(paths[i])
  }
  for(const def of workbook.querySelectorAll('definedName[localSheetId]')){
   const id=+def.getAttribute('localSheetId')
   if(id>pages)def.remove()
   else if(id===pages&&def.getAttribute('name')==='_xlnm.Print_Area')def.textContent="'"+lastTitle+"'!$B$1:$AI$"+(1+55*Math.ceil(((maxNo-1)%10+1)/2))
  }
  workbook.querySelector('workbookView')?.setAttribute('activeTab',1)
 }else for(let i=2;i<=pages;i++){
  const clone=sheets[1].cloneNode(true),id='enPage'+i
  clone.setAttribute('name',String(i));clone.setAttribute('sheetId',100+i)
  clone.setAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','r:id',id)
  sheets[1].parentNode.append(clone)
  paths[i]='xl/worksheets/en'+i+'.xml'
  const link=rel.querySelector('[Id="'+sheets[1].getAttribute('r:id')+'"]').cloneNode()
  link.setAttribute('Id',id);link.setAttribute('Target','worksheets/en'+i+'.xml');rel.documentElement.append(link)
  const type=manifest.querySelector('[PartName="/'+paths[1]+'"]').cloneNode()
  type.setAttribute('PartName','/'+paths[i]);manifest.documentElement.append(type)
  const area=workbook.querySelector('definedName[name="_xlnm.Print_Area"]')
  if(area){const extra=area.cloneNode(true);extra.setAttribute('localSheetId',i);extra.textContent="'"+i+"'!$A$1:$AW$96";area.after(extra)}
 }
 write('[Content_Types].xml',manifest)
 const energySource=!report?await read(paths[1]):null
 for(let i=1;i<=pages;i++){
  const doc=report?await read(paths[i]):energySource.cloneNode(true)
  const cells=new Map([...doc.getElementsByTagName('c')].map(c=>[c.getAttribute('r'),c]))
  if(!templateOnly)for(const c of cells.values())if(c.querySelector('f'))c.querySelector('v')?.remove()
  if(report){
   const starts=[4,22,59,77,114,132,169,187,224,242]
   const refs=new Set()
   for(const [j,n] of starts.entries()){
    const number=(i-1)*10+j+1,r=byNo.get(number)
    if(number>maxNo)continue
    if(!templateOnly){
     value(cells.get('G'+n),number)
     const grade=cells.get('G'+(n+8))
     const f=node(doc,'f')
     f.textContent=`IFERROR(VLOOKUP(VLOOKUP($G${n},'入力用'!$A$3:$J$${end},6,FALSE),'入力用'!$K$4:$L$8,2,FALSE),"")`
     grade.replaceChildren(f);grade.removeAttribute('t')
    }
    for(const [offset,col,key] of [[9,9,'発生機構'],[10,10,'運動形態']]){
     const ref='G'+(n+offset),c=cells.get(ref)
     if(!c||!cells.has('G'+n))mismatch()
     refs.add(ref+':R'+(n+offset))
     const f=node(doc,'f'),v=node(doc,'v')
     const lookup='VLOOKUP($G'+n+",'入力用'!$A$3:$J$"+end+','+col+',FALSE)'
     f.textContent='IFERROR(IF('+lookup+'=0,"",'+lookup+'),"")'
     v.textContent=r?.[key]||''
     c.setAttribute('t','str');c.replaceChildren(f,v)
    }
   }
   const validations=doc.querySelector('dataValidations')
   if(validations){
    for(const v of [...validations.children])if(refs.has(v.getAttribute('sqref')))v.remove()
    if(validations.children.length)validations.setAttribute('count',validations.children.length)
    else validations.remove()
   }
  }else if(!templateOnly){
   for(let n=5;n<=68;n++){
    const number=(i-1)*64+n-4,record=byNo.get(number)
    const row=doc.querySelector('row[r="'+n+'"]')
    if(number>maxNo)row.setAttribute('hidden',1)
    else row.removeAttribute('hidden')
    if(cells.has('C'+n))value(cells.get('C'+n),record?.形状)
    for(const col of ['O','P','Q','S','U','V','W','X','Y']){
     const f=cells.get(col+n)?.querySelector('f')
     const distance=['O','P','Q'].includes(col)?'':'R'+n+'="",R'+n+'=0,'
     if(f?.textContent)f.textContent='IF(OR('+distance+'COUNT(INDIRECT("入力用!H"&($B'+n+'+2)))=0),"",'+f.textContent+')'
    }
    for(const k of ['B','R','AA','AB','AC','AD','Z']){
     const c=cells.get(k+n)
     if(!c||c.querySelector('f'))continue
     const raw=k==='B'&&number<=maxNo?number:k==='R'?record?.水平距離:null
     value(c,raw?Number(raw):null)
    }
   }
  }
  if(report&&!templateOnly)await attachStonePhotos(book,paths[i],doc,byNo,i,photo)
  if(report&&i===pages&&!templateOnly){
   const count=(maxNo-1)%10+1,cut=1+55*Math.ceil(count/2)
   for(const row of doc.querySelectorAll('row')){
    const n=+row.getAttribute('r')
    if(n>cut)row.remove()
    else if(count%2&&n>=cut-35&&n<=cut-19)row.setAttribute('hidden',1)
   }
   const merges=doc.querySelector('mergeCells')
   for(const c of [...merges.children])if(+c.getAttribute('ref').match(/\d+/)[0]>cut)c.remove()
   merges.setAttribute('count',merges.children.length)
   doc.querySelector('dimension')?.setAttribute('ref','B1:BF'+cut)
   const breaks=doc.querySelector('rowBreaks')
   if(breaks){
    for(const b of [...breaks.children])if(+b.getAttribute('id')>=cut)b.remove()
    if(!breaks.children.length)breaks.remove()
    else for(const k of ['count','manualBreakCount'])breaks.setAttribute(k,breaks.children.length)
   }
  }
  write(paths[i],doc)
 }
 workbook.querySelector('calcPr')?.setAttribute('fullCalcOnLoad','1')
 write('xl/workbook.xml',workbook)
 book.remove('xl/calcChain.xml')
 rel.querySelector('[Target="calcChain.xml"]')?.remove()
 write('xl/_rels/workbook.xml.rels',rel)
 const types=await read('[Content_Types].xml')
 types.querySelector('[PartName="/xl/calcChain.xml"]')?.remove()
 write('[Content_Types].xml',types)
 return book.generateAsync({type:'uint8array',compression:'DEFLATE'})
}
