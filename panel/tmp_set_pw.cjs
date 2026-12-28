const { createClient } = require('@supabase/supabase-js');
const fs=require('fs'); const path=require('path');
const env=fs.readFileSync(path.join(__dirname,'.env.local'),'utf8');
const get=k=>{const m=env.match(new RegExp('^\\s*'+k+'\\s*=\\s*(.*)\\s*$','m')); return m?m[1].replace(/\r$/,'').trim():'';};
const s=createClient(get('NEXT_PUBLIC_SUPABASE_URL'), get('SUPABASE_SERVICE_ROLE_KEY'));
(async()=>{
  const userId='1500b221-c8fb-44f0-b9a4-2d36a7bdb9bb'; // digitomic1
  const email='digitomic1@gmail.com';
  const password='QaVideo2026!Pilot';
  const up = await s.auth.admin.updateUserById(userId,{password, email_confirm:true});
  console.log('update err=', up.error?.message||null);
  // ensure profile exists
  const {error:pe}=await s.from('profiles').upsert({id:userId,business_name:'Estudio QA Video',phone:'5493815550000',province:'Tucumán',city:'San Miguel de Tucumán'}, {onConflict:'id'});
  console.log('profile err=', pe?.message||null);
  // set membership active for capture
  const expires=new Date(Date.now()+30*24*3600*1000).toISOString();
  let {error:me}=await s.from('app_memberships').upsert({user_id:userId,email,status:'active',plan_code:'monthly',expires_at:expires,updated_at:new Date().toISOString()}, {onConflict:'user_id'});
  console.log('mem err=', me?.message||null);
  console.log(JSON.stringify({email,password,userId}));
})().catch(e=>{console.error(e.message||e); process.exit(1);});
