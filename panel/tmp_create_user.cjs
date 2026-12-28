const { createClient } = require('@supabase/supabase-js');
const fs=require('fs'); const path=require('path');
const env=fs.readFileSync(path.join(__dirname,'.env.local'),'utf8');
const get=k=>{const m=env.match(new RegExp('^\\s*'+k+'\\s*=\\s*(.*)\\s*$','m')); return m?m[1].replace(/\r$/,'').trim():'';};
const s=createClient(get('NEXT_PUBLIC_SUPABASE_URL'), get('SUPABASE_SERVICE_ROLE_KEY'));
(async()=>{
  const email='qa.video@estudiounas.test';
  const password='QaVideo!2026#Pilot';
  const res=await s.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{business_name:'Estudio QA Video',phone:'5493815550000',province:'Tucumán',city:'San Miguel de Tucumán',full_name:'QA Video'}});
  console.log(JSON.stringify({error: res.error, data: res.data?{user: {id:res.data.user?.id,email:res.data.user?.email}}:null}));
})().catch(e=>{console.error(e); process.exit(1);});
