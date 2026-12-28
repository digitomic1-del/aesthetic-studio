const { createClient } = require('@supabase/supabase-js');
const fs=require('fs'); const path=require('path');
const env=fs.readFileSync(path.join(__dirname,'.env.local'),'utf8');
const get=k=>{const m=env.match(new RegExp('^\\s*'+k+'\\s*=\\s*(.*)\\s*$','m')); return m?m[1].replace(/\r$/,'').trim():'';};
const url=get('NEXT_PUBLIC_SUPABASE_URL'); const anon=get('NEXT_PUBLIC_SUPABASE_ANON_KEY');
const s=createClient(url, anon);
(async()=>{
  const {data,error}=await s.auth.signInWithPassword({email:'digitomic1@gmail.com',password:'QaVideo2026!Pilot'});
  console.log('err=', error?.message||null);
  console.log('hasSession=', !!data?.session, 'user=', data?.user?.id);
})().catch(e=>{console.error(e.message||e); process.exit(1);});
