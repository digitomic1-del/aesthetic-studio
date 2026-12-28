const { createClient } = require('@supabase/supabase-js');
const fs=require('fs'); const path=require('path');
const env=fs.readFileSync(path.join(__dirname,'.env.local'),'utf8');
const get=k=>{const m=env.match(new RegExp('^\\s*'+k+'\\s*=\\s*(.*)\\s*$','m')); return m?m[1].replace(/\r$/,'').trim():'';};
const s=createClient(get('NEXT_PUBLIC_SUPABASE_URL'), get('SUPABASE_SERVICE_ROLE_KEY'));
(async()=>{
  const userId='1500b221-c8fb-44f0-b9a4-2d36a7bdb9bb';
  const email='digitomic1@gmail.com';
  // check existing
  const {data:existing, error:e0}=await s.from('app_memberships').select('*').eq('user_id',userId).maybeSingle();
  console.log('existing err=', e0?.message||null);
  console.log('existing=', JSON.stringify(existing));
  if(existing){
    const {data,error}=await s.from('app_memberships').update({status:'active', plan_code:'monthly', expires_at:new Date(Date.now()+30*24*3600*1000).toISOString(), email}).eq('user_id',userId).select().maybeSingle();
    console.log('update err=', error?.message||null);
    console.log('updated=', JSON.stringify(data));
  } else {
    const {data,error}=await s.from('app_memberships').insert({user_id:userId,email,status:'active',plan_code:'monthly',expires_at:new Date(Date.now()+30*24*3600*1000).toISOString()}).select().maybeSingle();
    console.log('insert err=', error?.message||null);
    console.log('inserted=', JSON.stringify(data));
  }
})().catch(e=>{console.error(e.message||e); process.exit(1);});
