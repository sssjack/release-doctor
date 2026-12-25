// Cache only the app's own static assets. No File object or report enters the cache.
const prefix='release-doctor:'+self.registration.scope+':';
const cacheName=prefix+'__RD_CACHE_FINGERPRINT__';
const cached=['./','./index.html','./app.css','./app.mjs','./locales.mjs','./core/index.mjs','./illustration.svg','./icon.svg','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/maskable.png','./icons/apple-touch-icon.png'];
const allowed=new Set(cached.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',e=>{e.waitUntil((async()=>{const c=await caches.open(cacheName);await c.addAll(cached.map(p=>new Request(new URL(p,self.registration.scope),{cache:'reload'})));await self.skipWaiting()})())});
self.addEventListener('activate',e=>{e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith(prefix)&&k!==cacheName)await caches.delete(k);await self.clients.claim()})())});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;const u=new URL(e.request.url);u.search='';u.hash='';if(!allowed.has(u.href))return;e.respondWith((async()=>{const c=await caches.open(cacheName);const hit=await c.match(u.href);return hit||fetch(e.request)})())});
