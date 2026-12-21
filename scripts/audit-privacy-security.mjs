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
const mojibakeNeedles=['\u00c3\u00b1','\u00c3\u00a1','\u00c3\u00a9','\u00c3\u00ad','\u00c3\u00b3','\u00c3\u00ba','\u00c3\u2018','\u00c2\u00bf','\u00c2\u00a1','\u0075\u004e\u0021\u0053','IniciÇ','Iniciǭ','â€¢','úú'];
const typoNeedles=['conexi?n','Sincronizaci?n','sincronizaci?n','hab?a','guard?','intent?','Volv?','expir?','pod?s','qued?','conect?','est?'];
const typoRegexes=[/\bconexion\b/gi,/\bsesion\b/gi,/\binvalido\b/gi,/\btecnico\b/gi,/\btecnicas\b/gi,/\bautenticacion\b/gi,/\bsincronizacion\b/gi,/\bdistribucion\b/gi,/\bactualizacion\b/gi,/\bconservacion\b/gi,/\bpolitica\b/gi,/\bsupresion\b/gi,/\bobligacion\b/gi,/\brectificacion\b/gi,/\bmaximo\b/gi,/\bminimos\b/gi,/\bPodes\b/g,/\bTenes\b/g,/\bCatalogo\b/g,/\bPolitica\b/g,/\bTerminos\b/g,/\bRepublica\b/g,/\bProteccion\b/g,/\binteres legitimo\b/gi,/\bcamara\b/gi,/\bgalleria\b/gi,/\bgaleria\b/gi,/\bmicrofono\b/gi,/\bdireccion\b/gi,/\btelefono\b/gi,/\bmovil\b/gi];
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
    for(const n of typoNeedles) if(txt.includes(n)) failures.push(`${rel} contains corrupted Spanish text ${n}`);
    for(const re of typoRegexes){ re.lastIndex=0; if(re.test(txt)) failures.push(`${rel} contains unaccented Spanish text ${re.source}`); }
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
const required=[
  {file:'src/db.ts', patterns:['setDbOwner','currentDbOwner','LEGACY_CLAIM_KEY','deleteOwnerPhotos']},
  {file:'src/accountIsolation.ts', patterns:['applyAccountIsolation','setDbOwner','clearJobReminders','purgeTelemetryQueue','resetAppCommandSession']},
  {file:'src/auth.tsx', patterns:['applyAccountIsolation','activeUidRef','generationRef']},
  {file:'src/requests.tsx', patterns:[".eq('owner', owner)"]},
  {file:'src/screens/Booking.tsx', patterns:[".eq('owner', owner)"]},
  {file:'src/publicServicesSync.ts', patterns:['expectedOwner',"filter: `owner=eq.${ownerId}`"]},
  {file:'supabase/isolate_user_data_rls.sql', patterns:['owner = auth.uid()','user_id = auth.uid()','studio_id = auth.uid()']},
];
for(const rule of required){
  if(!exists(rule.file)){ failures.push(`${rule.file} missing`); continue; }
  const txt=read(rule.file);
  for(const p of rule.patterns) if(!txt.includes(p)) failures.push(`${rule.file} missing isolation rule ${p}`);
}
const forbidden=[
  {file:'panel/src/lib/app-data.ts', pattern:'SERVICE_ROLE'},
  {file:'src/db.ts', pattern:"openDatabaseAsync('studio.db')"},
  {file:'src/auth.tsx', pattern:'aesthetic-dev-sim-end-user'},
  {file:'src/requests.tsx', pattern:"rpc('mark_reschedule_notified'"},
];
for(const rule of forbidden){ if(exists(rule.file)){ const txt=read(rule.file); if(txt.includes(rule.pattern)) failures.push(`${rule.file} contains forbidden pattern ${rule.pattern}`);} }
const report={mode,ok:failures.length===0,failures,warnings,checkedAt:new Date().toISOString(),version:manifest.version};
if(mode==='sync') fs.writeFileSync(path.join(root,'LEGAL_SECURITY_AUDIT.json'), JSON.stringify(report,null,2)+'\n','utf8');
if(warnings.length){ console.warn(`compliance:${mode} WARN`); for(const w of warnings) console.warn(`- ${w}`); }
if(failures.length){ console.error(`compliance:${mode} FAIL`); for(const f of failures) console.error(`- ${f}`); process.exit(1); }
console.log(`compliance:${mode} OK`);
