/* AFKARI service worker
   Cache cleanup is limited to this app's own caches ("afkari-" prefix).
   It never deletes a cache that belongs to another app on the same origin
   (for example ORTI HUB's "orti-hub-" caches).
*/
const V='afkari-v2';
const PREFIX='afkari-';
const FILES=['./','index.html','style.css','core.js','app.js','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.indexOf(PREFIX)===0&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request).catch(()=>caches.match('index.html'))));
});
