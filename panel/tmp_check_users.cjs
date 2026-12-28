const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');
const envPath = path.join(__dirname, '.env.local');
const env = fs.readFileSync(envPath,'utf8');
const get = (k) => {
  const m = env.match(new RegExp('^\\s*'+k+'\\s*=\\s*(.*)\\s*$','m'));
  return m ? m[1].replace(/\r$/,'').trim() : '';
};
const url = get('NEXT_PUBLIC_SUPABASE_URL');
const key = get('SUPABASE_SERVICE_ROLE_KEY');
const s = createClient(url, key);
(async () => {
  const { data: profiles, error } = await s.from('profiles').select('id,business_name,slug,phone,province,city').limit(10);
  console.log('profiles err=', error?.message || null);
  console.log('profiles=', JSON.stringify(profiles));
  const { data: users, error: e2 } = await s.auth.admin.listUsers({ page: 1, perPage: 20 });
  console.log('users err=', e2?.message || null);
  console.log('users=', JSON.stringify((users?.users||[]).map(x => ({id:x.id,email:x.email,created:x.created_at,confirmed:!!x.email_confirmed_at,last:x.last_sign_in_at,meta:x.user_metadata}))));
  const { data: memberships, error: e3 } = await s.from('app_memberships').select('user_id,email,status,plan_code,expires_at,trial_ends_at,billing_type').limit(10);
  console.log('mem err=', e3?.message || null);
  console.log('mem=', JSON.stringify(memberships));
})().catch(e => { console.error(e.stack||e.message||e); process.exit(1); });
