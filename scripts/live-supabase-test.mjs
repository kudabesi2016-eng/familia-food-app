import fs from 'node:fs';

const supa=fs.readFileSync('supabase.js','utf8');
const url=(supa.match(/SUPABASE_URL\s*=\s*["']([^"']+)["']/)||[])[1];
const key=(supa.match(/SUPABASE_KEY\s*=\s*["']([^"']+)["']/)||[])[1];
if(!url||!key) throw new Error('Supabase configuration missing');
if(/service_role|sb_secret_/i.test(key)) throw new Error('A privileged Supabase key must never be used by the public app.');

const tables=['produk','bahan_baku','resep','hpp','penjualan','data_lama','pengeluaran','pengaturan'];
for(const table of tables){
  const res=await fetch(url+'/rest/v1/'+table+'?select=*&limit=1',{
    headers:{apikey:key}
  });
  if(res.status!==401 && res.status!==403){
    const body=(await res.text()).slice(0,300);
    throw new Error('Unauthenticated Supabase read for '+table+' should be denied, got HTTP '+res.status+' '+body);
  }
  await res.text();
  console.log('✅ Unauthenticated read denied: '+table);
}
console.log('✅ Supabase access gate passed for '+tables.length+' private tables.');
