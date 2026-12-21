import fs from "fs";
import path from "path";
const root=process.cwd();
const manifest=JSON.parse(fs.readFileSync(path.join(root,'PRIVACY_MANIFEST.json'),'utf8').replace(/^\uFEFF/,''));
const mode=process.argv.includes('--check')?'check':'sync';
function read(rel){ return fs.readFileSync(path.join(root,rel),'utf8').replace(/^\uFEFF/,''); }
function exists(rel){ return fs.existsSync(path.join(root,rel)); }
function writeIfChanged(rel, content){ const abs=path.join(root,rel); const prev=exists(rel)?fs.readFileSync(abs,'utf8'):''; if(prev!==content){ if(mode==='check') return false; fs.mkdirSync(path.dirname(abs),{recursive:true}); fs.writeFileSync(abs,content,'utf8'); } return true; }
const failures=[]; const warnings=[];
const textExts=new Set(['.ts','.tsx','.js','.mjs','.cjs','.json','.sql','.html','.md','.txt','.yml','.yaml','.ps1','.py','.css']);
const skipDirs=new Set(['.git','node_modules','.next','dist','build','web-build','.expo','.backup_pre_blindaje']);
const mojibakeNeedles=['\u00c3\u00b1','\u00c3\u00a1','\u00c3\u00a9','\u00c3\u00ad','\u00c3\u00b3','\u00c3\u00ba','\u00c3\u2018','\u00c2\u00bf','\u00c2\u00a1','\u0075\u004e\u0021\u0053'];
const selfRel='scripts/audit-privacy-security.mjs';
function walk(dir){
  for(const ent of fs.readdirSync(dir,{withFileTypes:true})){
    if(skipDirs.has(ent.name)) continue;
    const abs=path.join(dir,ent.name);
    if(ent.isDirectory()){ walk(abs); continue; }
    if(!textExts.has(path.extname(ent.name).toLowerCase())) continue;
    const buf=fs.readFileSync(abs);
    const txt=buf.toString('utf8');
    const rel=path.relative(root,abs).replaceAll('\\','/');
    if(rel===selfRel) continue;
    if(txt.includes('\uFFFD')) failures.push(`${rel} contains Unicode replacement char U+FFFD`);
    for(const n of mojibakeNeedles) if(txt.includes(n)) failures.push(`${rel} contains mojibake sequence ${n}`);
  }
}
walk(root);
for(const k of ["version","effectiveDate","lastReviewed","controller","dataMap","thirdParties","nativePermissions","retention","rightsContactEmail","aaip"]) if(!(k in manifest)) failures.push(`manifest missing ${k}`);
if(String(manifest.controller?.address||'').includes('[Completar')) warnings.push('controller.address pendiente de dato legal real (no inventado)');
if(!manifest.controller?.email || !String(manifest.controller.email).includes('@')) failures.push('controller.email missing');
const webManifest=JSON.stringify(manifest,null,2)+'\n';
if(!writeIfChanged('web/PRIVACY_MANIFEST.json', webManifest)) failures.push('web/PRIVACY_MANIFEST.json out of sync');
for(const name of ['web/privacidad.html','web/terminos.html']){ if(!exists(name)){ failures.push(`${name} missing`); continue;} const txt=read(name); for(const req of ['legal-version','legal-date','legal.js','digitomic1@gmail.com']) if(!txt.includes(req)) failures.push(`${name} missing ${req}`); }
const appBase=JSON.parse(read('app.base.json'));
const perms=new Set((appBase.expo?.android?.permissions||[]).map(String));
for(const p of ['android.permission.CAMERA','android.permission.ACCESS_FINE_LOCATION']) if(!perms.has(p)) failures.push(`app.base.json missing permission ${p}`);
if(perms.has('android.permission.RECORD_AUDIO')) warnings.push('app.base.json includes RECORD_AUDIO; production config must remove it');
const forbidden=[{file:'panel/src/lib/app-data.ts', pattern:'SERVICE_ROLE'}];
for(const rule of forbidden){ if(exists(rule.file)){ const txt=read(rule.file); if(txt.includes(rule.pattern)) failures.push(`${rule.file} contains forbidden pattern ${rule.pattern}`);} }
const report={mode,ok:failures.length===0,failures,warnings,checkedAt:new Date().toISOString(),version:manifest.version};
if(mode==='sync') fs.writeFileSync(path.join(root,'LEGAL_SECURITY_AUDIT.json'), JSON.stringify(report,null,2)+'\n','utf8');
if(warnings.length){ console.warn(`compliance:${mode} WARN`); for(const w of warnings) console.warn(`- ${w}`); }
if(failures.length){ console.error(`compliance:${mode} FAIL`); for(const f of failures) console.error(`- ${f}`); process.exit(1); }
console.log(`compliance:${mode} OK`);
