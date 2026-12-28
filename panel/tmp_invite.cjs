const { createClient } = require('@supabase/supabase-js');
const fs=require('fs'); const path=require('path');
const env=fs.readFileSync(path.join(__dirname,'.env.local'),'utf8');
const get=k=>{const m=env.match(new RegExp('^\\s*'+k+'\\s*=\\s*(.*)\\s*$','m')); return m?m[1].replace(/\r$/,'').trim():'';};
const s=createClient(get('NEXT_PUBLIC_SUPABASE_URL'), get('SUPABASE_SERVICE_ROLE_KEY'));
(async()=>{
  // see auth schema trigger issue by trying invite
  const email='qa.capture.'+Date.now()+'@example.com';
  const r = await s.auth.admin.inviteUserByEmail(email, {data:{business_name:'Estudio QA Video',full_name:'QA Video'}});
  console.log(JSON.stringify({err:r.error, id:r.data?.user?.id, email:r.data?.user?.email}));
})().catch(e=>{console.error(e.message||e); process.exit(1);});
