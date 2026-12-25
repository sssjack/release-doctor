// Native runtime smoke test; no browser opened. Compares the bytes served by the
// exact release executable with the staged site built from the tagged source.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import http from 'node:http';
import { join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const exe=resolve(process.argv[2] || '');
const site=join(root,'build','site');
const child=spawn(exe,['--no-open'],{stdio:['ignore','pipe','inherit']});
const lines=createInterface({input:child.stdout});
const ready=await Promise.race([
 new Promise((res,rej)=>{ lines.once('line',res); child.once('error',rej); child.once('exit',(code)=>rej(Error('Exited before readiness: '+code))); }),
 new Promise((_,rej)=>{const t=setTimeout(()=>{child.kill();rej(Error('Launcher timed out'));},15000);t.unref();})
]);
try {
  assert.match(ready,/^http:\/\/127\.0\.0\.1:\d+\/$/);
  const page=await fetch(ready); assert.equal(page.status,200);
  assert.equal(await page.text(),await readFile(join(site,'index.html'),'utf8'));
  for (const file of await files(site)) {
    const path=relative(site,file).split(sep).map(encodeURIComponent).join('/');
    const r=await fetch(new URL(path,ready));assert.equal(r.status,200,path);
    assert.equal(digest(Buffer.from(await r.arrayBuffer())),digest(await readFile(file)),path);
  }
  assert.equal((await fetch(new URL('go-license',ready))).status,404);
  assert.equal((await fetch(new URL('GO-LICENSE.txt',ready))).status,200);
  assert.equal((await fetch(ready,{method:'POST',body:'blocked'})).status,405);
  const invalidHost=await new Promise((res,rej)=>{http.get(ready,{headers:{host:'unrelated.invalid'}},r=>{r.resume();res(r.statusCode);}).on('error',rej);});
  assert.equal(invalidHost,400);
  console.log('PASS: launcher on loopback, exact staged site bytes, unknown paths, read-only methods, host validation.');
} finally { lines.close(); child.kill(); }
async function files(dir) {
 const result=[]; for(const d of await readdir(dir,{withFileTypes:true})){
  if(d.isDirectory())result.push(...await files(join(dir,d.name)));
  else if(d.isFile())result.push(join(dir,d.name));else throw Error('Nonregular site entry: '+d.name);
 }return result;
}
function digest(x){return createHash('sha256').update(x).digest('hex');}
