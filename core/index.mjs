// Shared by the browser and CLI. No network, filesystem access, or artifact execution.
const MAX_ITEMS = 16384;
const MAX_FEEDS = 128;
const MAX_YAML = 262144;
const SHA256 = /^[a-f0-9]{64}$/i;
const SHA512 = /^[A-Za-z0-9+/]{85}[AQgw]==$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\w.-]+))?(?:\+([\w.-]+))?$/;
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const isRecord = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const validHash = (regex,s) => typeof s === 'string' && s === s.trim() && regex.test(s);
export const isManifestName = name => typeof name === 'string' && /\.ya?ml$/i.test(name);

function semver(s) {
  if (typeof s !== 'string' || s.length > 255 || s !== s.trim()) return false;
  const m=SEMVER.exec(s);
  if (!m) return false;
  for (const part of [m[4],m[5]]) {
    if (part && !part.split('.').every(id => /^[A-Za-z0-9-]+$/.test(id))) return false;
  }
  return !m[4] || !m[4].split('.').some(id => /^0\d+$/.test(id));
}

function safeName(s) {
  if (typeof s !== 'string' || !s || s.length>255 || s!==s.trim() ||
      /[\\/<>:"|?*#\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(s) ||
      /[. ]$/.test(s) || /%[a-f\d]{2}/i.test(s) ||
      /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(s)) return false;
  return s!=='.' && s!=='..' && !/[\ud800-\udfff]/u.test(s);
}

function referencedName(raw) {
  if (typeof raw!=='string' || !raw || raw.length>2048 ||
      /[?#\\/:]/.test(raw)) return null;
  try {
    const decoded=decodeURIComponent(raw);
    return safeName(decoded) ? decoded : null;
  } catch { return null; }
}

function versionedMismatch(name,version) {
  const match=/(?:^|[\s._-])v?(\d+\.\d+\.\d+)(?!\d)/i.exec(name);
  if (!match) return false; // An explicitly expected, unversioned name is valid.
  const i=match.index+match[0].length-match[1].length;
  const rest=name.slice(i);
  if (!rest.startsWith(version) || (rest.length>version.length && !/[\s._-]/.test(rest[version.length]))) return true;
  // A numeric continuation is part of the version, not an archive suffix.
  // Example: 1.2.3-rc.1.7.zip is not 1.2.3-rc.1.
  if (/^\.\d+(?:[._+-]|$)/.test(rest.slice(version.length))) return true;
  // Distinguish common platform suffixes (-arm64, -setup) from prerelease/build suffixes.
  if (!version.includes('-') && /^-(?:alpha|beta|pre|preview|rc|dev|nightly|snapshot)(?:[.\d_-]|$)/i.test(rest.slice(version.length))) return true;
  return false;
}

const TOP = new Set(['version','files','path','sha512','size','releaseName','releaseNotes','releaseDate','stagingPercentage','minimumSystemVersion']);
const ENTRY = new Set(['url','sha512','size','blockMapSize','isAdminRightsRequired']);
function parseFeed(text) {
  if (typeof text!=='string' || text.length>MAX_YAML) throw Error('Feed must be text no larger than 256 Ki characters.');
  const src=text.replace(/^\uFEFF/,'').replaceAll('\r\n','\n');
  const lines=src.split('\n');
  if (lines.length>8192) throw Error('Feed exceeds the 8,192 line limit.');
  let line=0, started=false, ended=false, inFiles=false, listIndent=null, item;
  const feed=Object.create(null);
  const fail = message => { throw Error('Line '+line+': '+message); };
  function scalar(value) {
    if (!value) fail('Expected a scalar value.');
    if (value.startsWith("'") || value.startsWith('"')) {
      const single=value[0]==="'";
      const m=single ? /^'((?:[^']|'')*)'(?:\s+#.*)?$/.exec(value) :
        /^("(?:[^"\\]|\\.)*")(?:\s+#.*)?$/.exec(value);
      if (!m) fail('Invalid quoted scalar.');
      if (single) return m[1].replaceAll("''","'");
      try { return JSON.parse(m[1]); } catch { fail('Use JSON-style escapes within double quotes.'); }
    }
    const v=value.replace(/\s+#.*$/,'').trimEnd();
    if (!v || /^[!&*{}\[\]|>@`#%,]|^(?:[-?:])(?:\s|$)/.test(v) || /:(?:\s|$)/.test(v)) {
      fail('Unsupported scalar syntax; use a flat, quoted string instead.');
    }
    return v;
  }
  function pair(body,dst,keys,top=false) {
    const m=/^([a-zA-Z][a-zA-Z0-9]*):(?: +(.*))?$/.exec(body);
    if (!m || !keys.has(m[1])) fail('Unsupported key or mapping syntax.');
    const [,k,raw='']=m;
    if (own(dst,k)) fail('Duplicate field "'+k+'".');
    if (top && k==='files') {
      if (raw && !raw.startsWith('#')) fail('files must be a block list, not a flow collection.');
      dst.files=[]; return;
    }
    const value=scalar(raw), quoted=raw.startsWith("'") || raw.startsWith('"');
    if (quoted && ['size','blockMapSize','isAdminRightsRequired','stagingPercentage'].includes(k))
      fail(k+' must not be a quoted string.');
    if (!quoted && (k==='url' || k==='path') &&
        (/^(?:~|null|true|false|yes|no|on|off|[-+]?(?:[0-9][0-9_.e+-]*|0[box][0-9a-f_]+|\.inf|\.nan))$/i.test(value) ||
         /^\d{4}-\d{1,2}-\d{1,2}(?:$|[Tt ]\d)/.test(value)))
      fail('Quote a filename that YAML could interpret as a non-string.');
    dst[k]=value;
  }
  for (let idx=0;idx<lines.length;idx++) {
    line=idx+1;
    const s=lines[idx].trimEnd();
    if (lines[idx].length>8192 || /[\t\r\x00-\x08\x0b\x0c\x0e-\x1f\u0085\u2028\u2029]/.test(lines[idx])) fail('Unsupported control character, tab, or overlong line.');
    if (!s || /^ *#/.test(s)) continue;
    if (ended) fail('Multiple YAML documents are not supported.');
    if (s==='---') { if (started) fail('Multiple YAML documents are not supported.'); started=true; continue; }
    started=true;
    if (s==='...') { ended=true; continue; }
    const indent=/^ */.exec(s)[0].length, body=s.slice(indent);
    if (inFiles && body.startsWith('- ')) {
      if ((indent!==0 && indent!==2) || (listIndent!==null && listIndent!==indent)) fail('Use consistent 0- or 2-space list indentation.');
      if (feed.files.length>=MAX_ITEMS) fail('Too many file entries.');
      listIndent=indent; item=Object.create(null); feed.files.push(item);
      pair(body.slice(2),item,ENTRY); continue;
    }
    if (indent===0) {
      pair(body,feed,TOP,true);
      inFiles=/^files:/.test(body); item=null; listIndent=null; continue;
    }
    if (!inFiles || !item || indent!==listIndent+2) fail('Unsupported indentation or nested structure.');
    pair(body,item,ENTRY);
  }
  return feed;
}

function integer(s, allowZero=false) {
  if (typeof s!=='string' || !/^(?:0|[1-9]\d*)$/.test(s)) return null;
  const n=Number(s);
  return Number.isSafeInteger(n) && (allowZero ? n>=0 : n>0) ? n : null;
}

/** Validate an in-memory flat release folder. Digests must be computed by the caller from actual bytes. */
export async function validateRelease(input) {
  const issues=[];
  const issue=(code,file,message) => issues.push({severity:'error',code,file:typeof file==='string'?file.slice(0,512):'',message});
  const opt=isRecord(input)?input:{};
  if (!isRecord(input)) issue('INPUT_INVALID','','Input must be an object.');
  const version=typeof opt.version==='string'?opt.version.slice(0,256):'';
  const validVersion=semver(opt.version);
  if (!validVersion) issue('VERSION_INVALID','','Supply a plain SemVer release version, e.g. 2.1.0 or 2.1.0-beta.1 (no v prefix).');
  const array=(name,limit,optional=false)=>{
    const x=opt[name];
    if (optional && x===undefined) return [];
    if (!Array.isArray(x)) { issue('INPUT_INVALID','',name+' must be an array.'); return []; }
    if (x.length>limit) issue('INPUT_INVALID','',name+' exceeds the '+limit+' item limit.');
    return x.slice(0,limit);
  };
  const inventory=array('files',MAX_ITEMS), expected=array('expected',MAX_ITEMS), manifests=array('manifests',MAX_FEEDS,true);
  if (!inventory.length) issue('NO_FILES','','No release files were supplied.');
  if (!expected.length) issue('NO_EXPECTATIONS','','Supply the exact filenames expected in this release, independently of the files selected.');
  const actual=new Map(), folded=new Map(), wanted=new Set(), wantedFold=new Set(), feeds=new Set(), files=[];
  const fold=s=>s.normalize('NFC').toLowerCase();
  for (const name of expected) {
    if (!safeName(name)) { issue('NAME_UNSAFE',name,'Expected filename must be a portable, literal basename.'); continue; }
    if (wantedFold.has(fold(name))) issue('EXPECTED_DUPLICATE',name,'Expected filenames collide after normalizing Unicode and case.');
    wantedFold.add(fold(name)); wanted.add(name);
  }
  for (const entry of inventory) {
    if (!isRecord(entry)) { issue('INPUT_INVALID','','A file inventory entry is not an object.'); continue; }
    const {name,size,sha256,sha512}=entry;
    // Only documented scalar metadata is returned, never content or other caller fields.
    const record={name:typeof name==='string'?name.slice(0,512):'',size:Number.isSafeInteger(size)?size:null,
      sha256:typeof sha256==='string'?sha256.slice(0,128).toLowerCase():'',sha512:typeof sha512==='string'?sha512.slice(0,128):''};
    files.push(record);
    if (!safeName(name)) { issue('NAME_UNSAFE',name,'Artifact filename must be a portable, literal basename; paths, URL escapes and reserved characters are not allowed.'); continue; }
    const fn=fold(name);
    if (folded.has(fn)) issue('DUPLICATE_NAME',name,'Duplicate basename or case/Unicode collision with '+folded.get(fn)+'.');
    else folded.set(fn,name);
    if (!actual.has(name)) actual.set(name,record);
    if (!wanted.has(name)) issue('UNEXPECTED_FILE',name,'File is not in the exact expected inventory.');
    if (!Number.isSafeInteger(size) || size<0) issue('SIZE_INVALID',name,'Byte size must be a nonnegative safe integer.');
    else if (size===0) issue('FILE_EMPTY',name,'Release file is empty.');
    if (!validHash(SHA256,sha256)) issue('DIGEST_INVALID',name,'Expected a 64-character hexadecimal SHA-256 digest.');
    if (!validHash(SHA512,sha512)) issue('DIGEST_INVALID',name,'Expected a canonical base64-encoded 64-byte SHA-512 digest.');
    if (validVersion && versionedMismatch(name,version)) issue('FILENAME_VERSION_MISMATCH',name,'Version embedded in filename does not match release '+version+'.');
  }
  for (const name of wanted) if (!actual.has(name)) issue('EXPECTED_MISSING',name,'Expected release file is missing (case-sensitive).');
  for (const manifest of manifests) {
    if (!isRecord(manifest) || !safeName(manifest.name) || !isManifestName(manifest.name)) {
      issue('INPUT_INVALID',manifest?.name,'Feed input needs a safe .yml or .yaml basename.'); continue;
    }
    const {name,content}=manifest;
    if (feeds.has(name)) { issue('MANIFEST_DUPLICATE',name,'More than one text source supplied for this feed.'); continue; }
    feeds.add(name);
    if (!actual.has(name)) issue('MANIFEST_ORPHAN',name,'Feed text has no matching release file.');
    let parsed;
    try { parsed=parseFeed(content); }
    catch(err) { issue('MANIFEST_SYNTAX',name,err.message); continue; }
    if (!semver(parsed.version) || parsed.version!==version) issue('MANIFEST_VERSION',name,'Feed version must exactly match release '+version+'.');
    if (own(parsed,'stagingPercentage')) {
      const pct=integer(parsed.stagingPercentage,true);
      if (pct===null || pct>100) issue('MANIFEST_ENTRY',name,'stagingPercentage must be an integer from 0 to 100.');
    }
    const entries=Array.isArray(parsed.files)?parsed.files:[];
    if (!entries.length) issue('MANIFEST_FILES',name,'Feed needs a nonempty files list.');
    const listed=new Map();
    let macZip=false;
    for (let i=0;i<entries.length;i++) {
      const e=entries[i], label='files['+i+']', target=referencedName(e.url);
      if (!own(e,'url')) issue('MANIFEST_ENTRY',name,label+' needs a url.');
      else if (!target) issue('URL_UNSAFE',name,label+'.url must reference one local basename (no scheme, traversal, slash, query or fragment).');
      const n=integer(e.size);
      if (n===null) issue('MANIFEST_ENTRY',name,label+'.size must be a positive integer byte count.');
      if (!validHash(SHA512,e.sha512)) issue('MANIFEST_ENTRY',name,label+'.sha512 must be canonical base64 for SHA-512.');
      if (own(e,'blockMapSize') && integer(e.blockMapSize,true)===null) issue('MANIFEST_ENTRY',name,label+'.blockMapSize must be a nonnegative integer.');
      if (own(e,'isAdminRightsRequired') && !['true','false'].includes(e.isAdminRightsRequired)) issue('MANIFEST_ENTRY',name,label+'.isAdminRightsRequired must be true or false.');
      if (!target) continue;
      if (listed.has(target)) issue('TARGET_DUPLICATE',name,'Duplicate feed target: '+target+'.');
      else listed.set(target,e);
      if (/\.zip$/i.test(target)) macZip=true;
      const file=actual.get(target);
      if (!file) { issue('TARGET_MISSING',name,'Feed references missing file: '+target+'.'); continue; }
      if (isManifestName(target)) issue('MANIFEST_ENTRY',name,'Feed cannot target another manifest: '+target+'.');
      if (n!==null && n!==file.size) issue('SIZE_MISMATCH',name,'Feed size for '+target+' does not match the actual '+file.size+' bytes.');
      if (validHash(SHA512,e.sha512) && e.sha512!==file.sha512) issue('SHA512_MISMATCH',name,'Feed SHA-512 does not match the bytes of '+target+'.');
    }
    if (/(?:^|-)mac(?:-(?:arm64|x64|universal))?\.ya?ml$/i.test(name) && !macZip)
      issue('MAC_ZIP_MISSING',name,'macOS updater feed must list a ZIP artifact, not only a DMG.');
    if (own(parsed,'path') || own(parsed,'sha512') || own(parsed,'size')) {
      const target=referencedName(parsed.path);
      if (own(parsed,'path') && !target) issue('URL_UNSAFE',name,'Legacy path is not a local basename.');
      if (!target || !validHash(SHA512,parsed.sha512) || !listed.has(target) || listed.get(target).sha512!==parsed.sha512 ||
          (own(parsed,'size') && (integer(parsed.size)===null || parsed.size!==listed.get(target)?.size)))
        issue('LEGACY_MISMATCH',name,'Legacy path, sha512 and optional size must describe the same artifact as a files entry.');
    }
  }
  for (const name of actual.keys()) if (isManifestName(name) && !feeds.has(name)) issue('MANIFEST_MISSING',name,'YAML asset present, but its text was not supplied for validation.');
  files.sort((a,b)=>cmp(a.name,b.name));
  issues.sort((a,b)=>cmp(a.file,b.file)||cmp(a.code,b.code)||cmp(a.message,b.message));
  return {ok:issues.length===0,version,issues,files,summary:{errors:issues.length,warnings:0,checkedFiles:inventory.length}};
}
