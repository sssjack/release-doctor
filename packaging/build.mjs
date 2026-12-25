// No third-party build dependencies. Distribution requires Node, npm, and Go 1.22+.
import { constants, copyFile, cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const build = join(root, 'build'), site = join(build, 'site'), dist = join(root,'dist');
const mode=process.argv[2];
if (!['site','all'].includes(mode)) throw Error('Use npm run build:site or npm run dist.');
async function buildDir(path) {
  try { await mkdir(path); } catch(e) { if(e.code!=='EEXIST') throw e; }
  if(!(await lstat(path)).isDirectory()) throw Error('Refusing non-directory/symlink build output: '+path);
}
await buildDir(build);
// The site directory is exclusively generated output (never the source site).
await rm(site,{recursive:true,force:true});
await cp(join(root,'site'),site,{recursive:true});
await cp(join(root,'core'),join(site,'core'),{recursive:true});
await copyFile(join(root,'LICENSE'),join(site,'LICENSE.txt'));
await readFile(join(site,'index.html'));
// A change anywhere in the shell, translations or shared detector must update the
// worker itself, since an unchanged service worker doesn't install new cached bytes.
const shellHash=createHash('sha256');
async function hashTree(dir,prefix='') {
  const entries=(await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  for(const entry of entries) {
    const path=join(dir,entry.name),rel=prefix+entry.name;
    if(entry.isDirectory()) await hashTree(path,rel+'/');
    else if(entry.isFile()) { const data=await readFile(path); shellHash.update(JSON.stringify([rel,data.length])+'\n'); shellHash.update(data); }
    else throw Error('Unexpected non-regular site entry: '+rel);
  }
}
await hashTree(site);
const worker=join(site,'sw.js'), workerSource=await readFile(worker,'utf8');
const marker='__RD_CACHE_FINGERPRINT__';
if(!workerSource.includes(marker)) throw Error('Missing worker cache fingerprint marker.');
await writeFile(worker,workerSource.replaceAll(marker,shellHash.digest('hex').slice(0,24)));
console.log('Built static website: build/site/');
if (mode==='all') {
  const npmCli=process.env.npm_execpath;
  if (!npmCli) throw Error('Please invoke this script through npm run dist.');
  const go=process.env.GO_BINARY || 'go';
  const goEnv={...process.env, CGO_ENABLED:'0', GO111MODULE:'off', GOTOOLCHAIN:'local', GOPROXY:'off', GOSUMDB:'off'};
  // Build in a fresh temporary folder and move only this version's artifacts into dist.
  const tmp=await mkdtemp(join(tmpdir(),'release-doctor-build-'));
  try {
    const files=[];
    const emptyNpmrc=join(tmp,'empty.npmrc'); await writeFile(emptyNpmrc,'');
    const pack=JSON.parse(execFileSync(process.execPath,[npmCli,'pack','--offline','--ignore-scripts','--json','--pack-destination',tmp],{cwd:root,encoding:'utf8',env:{...process.env,npm_config_update_notifier:'false',npm_config_cache:join(tmp,'npm-cache'),npm_config_userconfig:emptyNpmrc}}));
    const tgz='release-doctor-'+pkg.version+'.tgz';
    await rename(join(tmp,pack[0].filename),join(tmp,tgz));
    files.push(tgz);
    const src=join(tmp,'launcher');
    await mkdir(src); await cp(join(root,'packaging/launcher/main.go'),join(src,'main.go'));
    await cp(site,join(src,'web'),{recursive:true});
    const goRoot=execFileSync(go,['env','GOROOT'],{encoding:'utf8',env:goEnv}).trim();
    await copyFile(join(goRoot,'LICENSE'),join(src,'web','GO-LICENSE.txt'));
    for (const [os,arch,archName,ext] of [['windows','amd64','x64','.exe'],['linux','amd64','x64',''],['darwin','arm64','arm64','']]) {
      const name='ReleaseDoctor-'+pkg.version+'-'+(os==='darwin'?'macos':os)+'-'+archName+ext;
      console.log('Building '+name);
      execFileSync(go,['build','-trimpath','-buildvcs=false','-ldflags=-s -w -buildid=','-o',join(tmp,name),'main.go'],{cwd:src,env:{...goEnv,GOOS:os,GOARCH:arch},stdio:'inherit'});
      files.push(name);
    }
    const zip='release-doctor-'+pkg.version+'-web.zip';
    execFileSync(go,['run',join(root,'packaging/ziptool/main.go'),site,join(tmp,zip)],{cwd:root,env:goEnv,stdio:'inherit'}); files.push(zip);
    const sums=[];
    for (const name of files.sort()) sums.push(createHash('sha256').update(await readFile(join(tmp,name))).digest('hex')+'  '+name);
    const checks='SHA256SUMS.txt'; await writeFile(join(tmp,checks),sums.join('\n')+'\n'); files.push(checks);
    await buildDir(dist);
    // Never mix a previous release or stale file into the output the workflow uploads.
    const present=await readdir(dist,{withFileTypes:true});
    const extra=present.filter(d=>!d.isFile()||!files.includes(d.name)).map(d=>d.name);
    if(extra.length) throw Error('dist contains unexpected files; use a clean checkout or move them: '+extra.join(', '));
    for (const name of files) await copyFile(join(tmp,name),join(dist,name),constants.COPYFILE_FICLONE);
    console.log('Release files in dist/:\n'+files.join('\n'));
  } finally { await rm(tmp,{recursive:true,force:true}); }
}
