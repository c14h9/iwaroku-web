const cacheName='iwaroku-v22-'+self.registration.scope
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(['./','./index.html','./style.css','./app.js','./excel.js','./jszip.min.js','./stability.png','./leaflet.js','./leaflet.css','./proj4.js','./dxf-parser.js','./cad.js','./cad-dwg.js','./libredwg-web.js','./libredwg-web.wasm','./sfc.js','./map.js','./materials.js']))))
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('iwaroku-')&&k.endsWith(self.registration.scope)&&k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim())))
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return
 const url=new URL(event.request.url)
 if(url.origin!==location.origin||!url.pathname.startsWith(new URL(self.registration.scope).pathname))return
 event.respondWith(caches.open(cacheName).then(async cache=>{
  const cached=await cache.match(event.request,{ignoreSearch:true})
  if(cached)return cached
  const response=await fetch(event.request)
  if(response.ok)await cache.put(event.request,response.clone())
  return response
 }))
})
