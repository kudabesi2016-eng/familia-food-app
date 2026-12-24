window.__REKAP_JS_LOADED=true;
window.__REKAP_JS_READY=false;

/* =====================================================
   ELEMENT
===================================================== */

const $ = id => document.getElementById(id);

// Biaya Online Lainnya yang sudah dikunci sebagai satu angka:
// modal dropship + gaji packing.
const ONLINE_OTHER_COST_LOCKED = FFCore.ONLINE_OTHER_COST_LOCKED;
const ONLINE_HISTORICAL_END = FFCore.ONLINE_HISTORICAL_END;
const ONLINE_NEW_START = FFCore.ONLINE_NEW_START;
const isOnlineHistoricalMonth = FFCore.isOnlineHistoricalMonth;
const isOnlineNewMonth = FFCore.isOnlineNewMonth;

// RINGKASAN OFFLINE TERKUNCI Jan–Juli 2026.
// Ini adalah angka dasar resmi yang dipakai untuk ringkasan keuangan.
// Detail transaksi/database tidak dihapus atau diubah.
const OFFLINE_LOCKED_SUMMARY = FFCore.OFFLINE_LOCKED_SUMMARY;
const OFFLINE_LOCKED_MONTHLY = FFCore.OFFLINE_LOCKED_MONTHLY;
const offlineLockedMonth = FFCore.offlineLockedMonth;

/* =====================================================
   OFFLINE BARU + DATA LAMA TERKUNCI
   Dasar perhitungan harus sama dengan Dashboard:
   Jan–Ags = snapshot resmi + seluruh transaksi Offline
   Baru yang tersimpan di tabel penjualan.
===================================================== */
function isHistoricalSource(s){
  return ['online_standard_finance','online_standard_product','online_historical_finance','online_historical_product','online_historical_import','seller_center','online_historical_cash'].includes(String(s||''));
}
function offlineSalesRows(){
  return FFCore.dedupeOfflineBatchDuplicates(sales||[]).rows
    .filter(x=>String(x.channel||'')==='Offline');
}
function offlineNewRowsForMonth(m){
  return offlineSalesRows().filter(x=>
    !isHistoricalSource(x.source) &&
    monthOfSaleRow(x)===m &&
    monthOfSaleRow(x)>ONLINE_HISTORICAL_END
  );
}

function offlineNewSummary(m){
  const rows=offlineNewRowsForMonth(m);
  let revenue=0,hpp=0,profit=0,qty=0;
  rows.forEach(x=>{
    const total=Math.round(Number(x.omzet_produk ?? x.total ?? (Number(x.qty||0)*Number(x.harga||0)))||0);
    const modal=Math.round(Number(x.modal_hpp ?? x.hpp ?? 0)||0);
    const labaRaw=x.laba!=null?Number(x.laba):total-modal;
    revenue+=total;
    hpp+=modal;
    profit+=Math.round(Number(labaRaw)||0);
    qty+=Math.round(Number(x.qty)||0);
  });
  return {rows,revenue,hpp,profit,qty};
}

function offlineCombinedLockedSummary(){
  let revenue=OFFLINE_LOCKED_SUMMARY.revenue;
  let hpp=OFFLINE_LOCKED_SUMMARY.hpp;
  let gross=OFFLINE_LOCKED_SUMMARY.grossProfit;
  let outside=OFFLINE_LOCKED_SUMMARY.outsideHpp;
  let result=OFFLINE_LOCKED_SUMMARY.result;
  let qty=0;
  OFFLINE_LOCKED_MONTHLY.forEach(m=>{
    const add=offlineNewSummary(m.m);
    const summary=FFCore.offlineLockedFinance(m.m,add);
    revenue=summary ? revenue + add.revenue : revenue;
    hpp=summary ? hpp + add.hpp : hpp;
    gross=summary ? gross + add.profit : gross;
    result=summary ? result + add.profit : result;
    qty+=add.qty;
  });
  return {revenue,hpp,grossProfit:gross,outsideHpp:outside,result,qty,expense:hpp+outside,net:result};
}


/*
 * Jangan hentikan seluruh Rekap bila ff-core.js terlambat/gagal dimuat.
 * Pakai helper lokal sebagai fallback lalu gunakan FFCore bila tersedia.
 */
const FF = window.FFCore || {
  norm: v => String(v ?? '').trim().toLowerCase().replace(/\s+/g,' '),
  monthOf: v => {
    const m=String(v ?? '').match(/^(\d{4})-(\d{1,2})/);
    return m ? m[1]+'-'+String(Number(m[2])).padStart(2,'0') : '';
  },
  isMonth: v => /^\d{4}-\d{2}$/.test(String(v ?? '')),
  rupiah: n => 'Rp '+Math.round(Number(n)||0).toLocaleString('id-ID'),
  esc: v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  monthsOfData: d => {
    const set=new Set();
    (d?.olds||[]).forEach(x=>{const m=String(x.periode||'').slice(0,7);if(/^\d{4}-\d{2}$/.test(m))set.add(m)});
    (d?.sales||[]).forEach(x=>{const m=String(x.tanggal||'').slice(0,7);if(/^\d{4}-\d{2}$/.test(m))set.add(m)});
    (d?.expenses||[]).forEach(x=>{const m=String(x.periode||'').slice(0,7);if(/^\d{4}-\d{2}$/.test(m))set.add(m)});
    (d?.purchases||[]).forEach(x=>{const m=String(x.tanggal||'').slice(0,7);if(/^\d{4}-\d{2}$/.test(m))set.add(m)});
    (d?.returns||[]).forEach(x=>{const m=String(x.tanggal||'').slice(0,7);if(/^\d{4}-\d{2}$/.test(m))set.add(m)});
    return [...set].sort();
  },
  productSummary: () => []
};
const esc = FF.esc;


/* =====================================================
   DATA
===================================================== */

// Keluarkan satu rekap Januari yang belum terverifikasi dari seluruh hitungan/tampilan Rekap Online.
// Baris database tetap disimpan; pengecualian ini hanya berlaku saat data dibaca oleh halaman Rekap.
function isExcludedUnverifiedJanOnlineSummary(row){
  // Rekap Januari 2026 sudah diverifikasi menggunakan laporan resmi TikTok Shop.
  // Baris ringkasan resmi harus dipakai sebagai sumber keuangan; detail Seller Center
  // tetap dipakai untuk jumlah produk dan HPP, bukan dijumlahkan lagi sebagai omzet.
  return false;
}

let sales = [];
let olds = [];
let expenses = [];
let expenseItems = [];
let products = [];
let hpps = [];
let purchases = [];
let returns = [];
let debtRecords = [];
let debtPayments = [];
let pelangganLinks = [];
let pelanggan = [];
let salesComponents = [];




/* =====================================================
   FETCH SUPABASE
===================================================== */

async function fetchAll(table, select='*'){

  let result = [];
  let start = 0;

  while(true){

    const r = await supabaseClient
      .from(table)
      .select(select)
      .range(start,start + 999);

    if(r.error){
      throw r.error;
    }

    const rows = r.data || [];

    result.push(...rows);

    if(rows.length < 1000){
      break;
    }

    start += 1000;

  }

  return result;

}


/* =====================================================
   FETCH AMAN
   Jangan biarkan satu tabel yang lambat/gagal membuat
   seluruh halaman Rekap berhenti di "Memuat...".
===================================================== */
async function fetchAllSafe(table, select='*', timeoutMs=15000){
  return await Promise.race([
    fetchAll(table,select),
    new Promise((_,reject)=>setTimeout(
      ()=>reject(new Error('Timeout membaca tabel '+table)),
      timeoutMs
    ))
  ]);
}


/* =====================================================
   DATA CORE
===================================================== */

const data = () => ({
  sales,
  olds,
  expenses,
  expenseItems,
  products,
  hpps,
  purchases,
  returns,
  debtRecords,
  debtPayments
});


/* =====================================================
   FORMAT RUPIAH
===================================================== */

const money = n => {

  return FF.rupiah(
    Number(n) || 0
  );

};


/* =====================================================
   LABEL BULAN
===================================================== */

const label = m => {

  return new Date(
    m + '-01T00:00:00'
  ).toLocaleDateString(
    'id-ID',
    {
      month:'long',
      year:'numeric'
    }
  );

};


/* =====================================================
   KEUANGAN ONLINE
   Historis resmi dibaca dari Data Lama Online STANDARD.
===================================================== */

function exactExpenseMonth(row){
  const period=String(row?.periode||'').trim();
  return /^\d{4}-\d{2}$/.test(period)?period:'';
}

function monthOfSaleRow(x){
  return FF.monthOf(x.tanggal||x.paid_time||x.created_time||'') || String(x.periode||'').slice(0,7);
}

function isOfflineLegacyHistoricalRow(x){
  const n=String(x?.jenis||'').trim().toLowerCase()
    .replace(/\s+/g,' ')
    .replace(/\s*\+\s*/g,'+');
  // Daftar ukuran Naget online-only; variasi spasi/penulisan tetap dikenali.
  return !/^naget(?:\s+isi)?\s+(?:20|25\+saus|30|40|50)(?:\s*pcs?)?$/.test(n);
}
function isCashExpense(x){
  // MODUL HUTANG BERDIRI SENDIRI.
  // Catatan pembelian/nominal Hutang dan histori Pembayaran Hutang
  // tidak boleh masuk Rekap, Dashboard, Profit, atau Pengeluaran kas.
  const cara=String(x?.cara_bayar||'Tunai').trim().toLowerCase();
  const kategori=String(x?.kategori||'').trim().toLowerCase();
  if(cara==='hutang')return false;
  if(kategori==='pembayaran hutang')return false;
  return true;
}
function isOnlineExpense(x){
  return String(x?.kategori||'').trim().toLowerCase()==='retur produk online';
}
function offlineExpenseHppAmount(row){
  const nominal=Math.max(0,Math.round(Number(row?.nominal||0)));
  const items=(expenseItems||[]).filter(item=>String(item.pengeluaran_id)===String(row?.id));
  if(items.length){
    const detailTotal=items.reduce((sum,item)=>sum+Math.max(0,Number(item.subtotal||0)),0);
    const bahanTotal=items.filter(item=>String(item.kategori||'').trim().toLowerCase()==='bahan baku')
      .reduce((sum,item)=>sum+Math.max(0,Number(item.subtotal||0)),0);
    if(detailTotal>0)return Math.min(nominal,Math.max(0,Math.round(nominal*bahanTotal/detailTotal)));
  }
  return String(row?.kategori||'').trim().toLowerCase()==='bahan baku'?nominal:0;
}
function offlineFinance(m){
  const oldRows=(olds||[]).filter(x=>String(x.periode||'').slice(0,7)===m && isOfflineLegacyHistoricalRow(x));
  const newRows=offlineNewRowsForMonth(m);
  const expenseRows=(expenses||[]).filter(x=>String(x.periode||'').trim()===m && isCashExpense(x) && !isOnlineExpense(x));
  const oldRev=oldRows.reduce((a,x)=>a+Math.round(Number(x.nominal ?? x.omzet ?? x.total ?? 0)),0);
  const newRev=newRows.reduce((a,x)=>a+Math.round(Number(x.omzet_produk ?? (Number(x.qty||0)*Number(x.harga||0)))),0);
  const rev=oldRev+newRev;
  const expense=expenseRows.reduce((a,x)=>a+Math.round(Number(x.nominal||0)),0);
  const expenseInHpp=expenseRows.reduce((a,x)=>a+offlineExpenseHppAmount(x),0);
  const expenseOutsideHpp=expense-expenseInHpp;
  const net=rev-expense;
  return [rev,expense,net,expenseOutsideHpp,expenseInHpp];
}

function onlineFinance(m){
  const rows=(sales||[]).filter(x=>String(x.channel||'')==='Online' && monthOfSaleRow(x)===m);

  // Data historis yang sudah tersimpan sebagai ringkasan keuangan.
  const hist=rows.filter(x=>String(x.source||'')==='online_standard_finance');
  const histRev=hist.reduce((a,x)=>a+Number(x.omzet_produk||0),0);
  const histFee=hist.reduce((a,x)=>a+Number(x.biaya_platform||0),0);
  const histNet=hist.reduce((a,x)=>a+Number(x.uang_bersih||0),0);

  // Impor Seller Center memuat rincian produk dan bagian pendapatan.
  // Income-only berisi baris pendapatan yang tidak punya pasangan produk.
  // Keduanya dijumlahkan, tetapi baris Seller Center tanpa alokasi pencairan
  // dikecualikan agar pemasukan dan potongan tidak dihitung dua kali.
  const sellerRows=rows.filter(x=>String(x.source||'')==='seller_center' && isOnlineNewMonth(m));
  const sellerFinance=sellerRows.filter(x=>x.uang_bersih!=null);
  const incomeRows=rows.filter(x=>String(x.source||'')==='income_tiktok_pesanan' && isOnlineNewMonth(m));
  const hasImportedFinance=sellerFinance.length>0 || incomeRows.length>0;
  const importedRows=[...sellerFinance,...incomeRows];
  const importedRev=importedRows.reduce((a,x)=>a+Number(x.order_amount ?? x.omzet_produk ?? x.total ?? 0),0);
  const importedFee=importedRows.reduce((a,x)=>a+Number(x.biaya_platform||0),0);
  const importedNet=importedRows.reduce((a,x)=>a+Number(x.uang_bersih||0),0);

  // Sumber pencatatan baru dipakai hanya jika belum ada impor laporan pendapatan.
  const newCash=rows.filter(x=>String(x.source||'')==='online_pencairan' && isOnlineNewMonth(m));
  const manualNew=rows.filter(x=>String(x.source||'')==='manual' && isOnlineNewMonth(m));
  const manualRev=manualNew.reduce((a,x)=>a+Number(x.omzet_produk ?? x.total ?? 0),0);
  const manualFee=manualNew.reduce((a,x)=>a+Number(x.biaya_platform||0),0);
  const manualNet=manualNew.reduce((a,x)=>a+Number(x.uang_bersih ?? x.omzet_produk ?? x.total ?? 0),0);
  const cashNet=newCash.reduce((a,x)=>a+Number(x.uang_bersih ?? x.omzet_produk ?? 0),0);
  const newRev=hasImportedFinance?importedRev:(newCash.length?cashNet:manualRev);
  const newFee=hasImportedFinance?importedFee:(manualNew.length?manualFee:0);
  const newNet=hasImportedFinance?importedNet:(newCash.length?cashNet:manualNet);
  // Retur sudah tercermin pada Total Pendapatan laporan resmi TikTok Shop.
  // Jangan kurangi lagi catatan retur aplikasi dari uang bersih, agar tidak dihitung dua kali.
  const totalRev=histRev+newRev;
  const totalFee=histFee+newFee;
  const totalNet=histNet+newNet;
  return [totalRev,totalFee,totalNet,0,0];
}

/* =====================================================
   HPP / MODAL ONLINE
===================================================== */

function ffNormOnline(v){
  return String(v??'').toLowerCase().trim().replace(/\s+/g,' ');
}
function ffDetectPackSize(row){
  const product=ffNormOnline(row?.product_name), variation=ffNormOnline(row?.variation);
  const n=ffNormOnline([row?.product_name,row?.variation,row?.seller_sku].filter(Boolean).join(' | '));
  const exactSku=String(row?.sku_id??'').trim();
  if(exactSku==='1733751720824702091')return 12;
  if(variation==='default' && /tempura aci naget/.test(product) && /bulat/.test(product) && !/(?:isi|pcs|bungkus)\s*(?:10|12|20|25|30|40|50)/.test(product))return 12;
  let z=n.match(/\b(\d+)\s*bungkus\s*(?:isi|is)\s*(\d+)\s*pcs?\b/);
  if(z){const packs=Number(z[1]),pcs=Number(z[2]),per=pcs/packs;if([10,12,20,25,30,40,50].includes(per))return per;}
  z=n.match(/\bisi\s*(10|12|20|25|30|40|50)\s*pcs?\b/); if(z)return Number(z[1]);
  z=n.match(/\b(10|12|20|25|30|40|50)\s*pcs?\b/); if(z)return Number(z[1]);
  z=n.match(/\bisi\s*(10|12|20|25|30|40|50)\b/); if(z)return Number(z[1]);
  return null;
}
function ffIsFamiliaOnline(row){
  const n=ffNormOnline([row?.product_name,row?.variation].filter(Boolean).join(' | '));
  if(/saus bantal|saos bakso/.test(n))return false;
  return /\btempura aci\b|\bnaget\b/.test(n);
}
function ffMasterNameForSize(size){
  const n=Number(size);
  if(n===25)return 'naget 25+saus';
  if([10,12,20,30,40,50].includes(n))return 'naget '+n;
  return '';
}
function ffOnlineHppUnit(row){
  if(!ffIsFamiliaOnline(row))return null;
  const size=ffDetectPackSize(row);
  const target=ffMasterNameForSize(size);
  if(!target)return null;
  const product=products.find(x=>ffNormOnline(x.nama_produk)===target);
  if(!product)return null;
  const h=hpps.find(x=>String(x.produk_id)===String(product.id));
  if(!h)return null;
  const price=Number(h.harga_online!=null?h.harga_online:(product.harga_online||0));
  const untung=Number(h.untung_online||0);
  if(price>0 && untung>=0 && price-untung>0)return Math.trunc(price-untung);
  if(h.hpp_online!=null&&Number(h.hpp_online)>0)return Math.trunc(Number(h.hpp_online));
  return null;
}

function onlineHpp(m){
  try{
    let total=0;

    // Historis TikTok Jan–Juli 2026: cocokkan jumlah qty 6.399.
    if(isOnlineHistoricalMonth(m)){
      const lockedRows=(sales||[]).filter(x=>
        String(x.channel||'')==='Online' &&
        String(x.source||'')==='seller_center' &&
        monthOfSaleRow(x)===m
      );

      const lockedTotalAllMonths=(sales||[])
        .filter(x=>
          String(x.channel||'')==='Online' &&
          String(x.source||'')==='seller_center' &&
          monthOfSaleRow(x)>='2026-01' &&
          monthOfSaleRow(x)<=ONLINE_HISTORICAL_END
        )
        .reduce((a,x)=>a+Math.trunc(Number(x.qty||0)),0);

      const hasMissingHpp=lockedRows.some(x=>
        Number(x.qty||0)>0 &&
        Number(x.modal_hpp ?? (Number(x.qty||0)*Number(x.hpp||0)))<=0
      );

      if(lockedRows.length && (lockedTotalAllMonths!==FFCore.ONLINE_LOCKED_TOTAL || hasMissingHpp)){
        return {known:false,total:0};
      }

      total+=lockedRows.reduce((a,x)=>{
        if(Number(x.qty||0)<=0)return a;
        const modal=x.modal_hpp!=null
          ? Number(x.modal_hpp)
          : Number(x.qty||0)*Number(x.hpp||0);
        return a+Math.trunc(modal||0);
      },0);
    }

    // Transaksi Online Baru: tambahkan modal produk keluar.
    const newProducts=(sales||[]).filter(x=>
      String(x.channel||'')==='Online' &&
      ['online_batch','seller_center','manual'].includes(String(x.source||'')) &&
      isOnlineNewMonth(monthOfSaleRow(x)) &&
      monthOfSaleRow(x)===m
    );

    for(const x of newProducts){
      const modal=Number(x.modal_hpp ?? (Number(x.qty||0)*Number(x.hpp||0)));
      if(!Number.isFinite(modal) || modal<=0){
        return {known:false,total:0};
      }
      total+=Math.trunc(modal);
    }

    // Fallback lama bila belum ada sumber seller_center maupun transaksi baru.
    const hasCurrent=(
      ((sales||[]).some(x=>String(x.channel||'')==='Online' && String(x.source||'')==='seller_center' && monthOfSaleRow(x)===m)) ||
      newProducts.length>0
    );
    if(!hasCurrent){
      const standardProducts=(sales||[]).filter(x=>
        String(x.channel||'')==='Online' &&
        String(x.source||'')==='online_standard_product' &&
        monthOfSaleRow(x)===m
      );
      if(standardProducts.length){
        const familiaRows=standardProducts.filter(ffIsFamiliaOnline);
        for(const x of familiaRows){
          const unit=ffOnlineHppUnit(x);
          if(unit==null)return {known:false,total:0};
          total+=Math.trunc(Number(x.qty||0))*unit;
        }
      }
      const standard=(sales||[]).filter(x=>
        String(x.channel||'')==='Online' &&
        String(x.source||'')==='online_standard_finance' &&
        monthOfSaleRow(x)===m
      );
      if(standard.length){
        const missing=standard.some(x=>x.modal_hpp==null);
        if(missing)return {known:false,total:0};
      }
    }

    return {known:true,total:Math.trunc(total)};
  }catch(e){
    return {known:false,total:0};
  }
}

function normalizeProductName(v){
  return String(v||'').toLowerCase()
    .replace(/\bisi\b/g,' ')
    .replace(/\bpcs\b/g,' ')
    .replace(/\s+/g,' ')
    .trim();
}
function resolveHppByProductName(name){
  let key=normalizeProductName(name);
    if(/^cireng\s+\d+$/.test(key))key='cireng isi';
  if(key==='cibay 10')key='cibay';
  const p=(products||[]).find(x=>normalizeProductName(x.nama_produk)===key);
  if(!p)return null;
  const h=(hpps||[]).find(x=>String(x.produk_id)===String(p.id));
  const unit=Number(h?.hpp_unit||0);
  return unit>0?unit:null;
}
/* =====================================================
   HPP OFFLINE BERDASARKAN PERIODE
   Jan–Apr 2026 = snapshot HPP lama
   Mei–Ags 2026 = snapshot HPP baru
   Setelah Agustus = master HPP aktif
   Tujuan: perubahan master HPP sekarang tidak mengubah
   histori yang sudah ditutup.
===================================================== */
const FF_OFFLINE_HPP_OLD = {
  /* Snapshot HPP lama Jan–Apr: dari tabel HPP final lama.
     Histori Jan–Apr yang tersimpan hanya memakai produk di bawah ini. */
  'naget 10':3100,
  'naget 12':3720,
  'cireng isi':2900,
  'cireng biasa':2700,
  'cireng crispy':2700,
  'cibay':3000
};

const FF_OFFLINE_HPP_NEW = {
  'naget 10':3593,
  'naget 12':4312,
  'naget 20':7187,
  'naget 25+saus':8984,
  'naget 30':10780,
  'naget 40':14374,
  'naget 50':17968,
  'cireng isi':2900,
  'cireng biasa':2425,
  'cibay':2900
};

function ffNormOfflineName(value){
  return String(value??'').trim().toLowerCase()
    .replace(/\bpcs?\b/g,' ')
    .replace(/\s*\+\s*/g,'+')
    .replace(/\s+/g,' ')
    .trim();
}

function ffOfflineMasterTarget(value){
  const n=ffNormOfflineName(value);

  if(/^naget(?:\s+isi)?\s+10$/.test(n))return 'naget 10';
  if(/^naget(?:\s+isi)?\s+12$/.test(n))return 'naget 12';
  if(/^naget(?:\s+isi)?\s+20$/.test(n))return 'naget 20';
  if(/^naget(?:\s+isi)?\s+25\+saus$/.test(n))return 'naget 25+saus';
  if(/^naget(?:\s+isi)?\s+30$/.test(n))return 'naget 30';
  if(/^naget(?:\s+isi)?\s+40$/.test(n))return 'naget 40';
  if(/^naget(?:\s+isi)?\s+50$/.test(n))return 'naget 50';

  if(n==='cireng isi 10'||n==='cireng isi')return 'cireng isi';
  if(n==='cireng biasa')return 'cireng biasa';
  if(n==='cireng crispy')return 'cireng crispy';
  if(n==='cibay isi 10'||n==='cibay')return 'cibay';

  return null;
}

function ffOfflineHppUnitForMonth(name,m){
  const target=ffOfflineMasterTarget(name);
  if(!target)return null;

  if(m>='2026-01' && m<='2026-04'){
    return FF_OFFLINE_HPP_OLD[target] ?? null;
  }

  if(m>='2026-05' && m<='2026-08'){
    return FF_OFFLINE_HPP_NEW[target] ?? null;
  }

  /* Bulan di luar periode histori: gunakan HPP master aktif. */
  const n=ffNormOfflineName(name);
  const p=(products||[]).find(x=>ffNormOfflineName(x.nama_produk)===target) ||
          (products||[]).find(x=>ffNormOfflineName(x.nama_produk).includes(target));
  if(!p)return null;
  const h=(hpps||[]).find(x=>String(x.produk_id)===String(p.id));
  if(!h)return null;
  if(h.hpp_unit!=null && Number(h.hpp_unit)>0)return Math.round(Number(h.hpp_unit));
  return null;
}

function offlineHpp(m){
  try{
    let total=0,known=true;

    (olds||[]).filter(x=>String(x.periode||'').slice(0,7)===m).forEach(x=>{
      const qty=Math.max(0,Number(x.catatan||0));
      const mappedOffline = FF.isOfflineProduct
        ? FF.isOfflineProduct(x.jenis)
        : !['naget isi 20','naget 20','naget isi 25+ saus','naget isi 25+saus','naget 30','naget isi 30','naget 40','naget isi 40','naget 50','naget isi 50'].includes(normalizeProductName(x.jenis));

      if(!mappedOffline){
        if(qty>0)known=false;
        return;
      }

      const unit=ffOfflineHppUnitForMonth(x.jenis,m);
      if(qty>0&&!unit)known=false;
      if(unit)total+=Math.round(qty*unit);
    });

    offlineNewRowsForMonth(m).forEach(x=>{
      const qty=Math.max(0,Number(x.qty||0));
      const mappedOffline = FF.isOfflineProduct ? FF.isOfflineProduct(x.product_name,x.variation) : true;
      if(!mappedOffline){
        if(qty>0)known=false;
        return;
      }

      const recordedModal=x.modal_hpp!=null
        ? Number(x.modal_hpp)
        : (x.hpp!=null ? qty*Number(x.hpp) : null);
      if(recordedModal!=null && Number.isFinite(recordedModal) && (recordedModal>0 || qty<=0)){
        total+=Math.round(recordedModal);
        return;
      }

      const unit=ffOfflineHppUnitForMonth(x.product_name,m);
      if(qty>0&&!unit)known=false;
      if(unit)total+=Math.round(qty*unit);
    });

    return {
      known,
      total,
      partial:!known && total>0,
      measured:total>0,
      snapshot:m>='2026-01'&&m<='2026-04'?'HPP lama':(m>='2026-05'&&m<='2026-08'?'HPP baru':'Master aktif')
    };
  }catch(e){
    return {known:false,total:0,partial:false,measured:false};
  }
}


function finance(m){
  return $('channel').value==='Offline' ? offlineFinance(m) : onlineFinance(m);
}

function hppForChannel(m){
  return $('channel').value==='Offline' ? offlineHpp(m) : onlineHpp(m);
}

function updateChannelUI(){
  const offline=$('channel').value==='Offline';
  $('pageTitle').textContent=offline?'📊 Rekap Offline':'📊 Rekap Online';
  $('pageSub').textContent=offline?'Rekap penjualan Offline Familia Food per bulan.':'Rekap penjualan Online Shop Familia Food per bulan.';
  $('outLabel').textContent=offline?'Beban di luar HPP':'Biaya & Pengeluaran Online';
  const netLabel=$('netLabel'), profitLabel=$('profitLabel');
  if(netLabel)netLabel.textContent=offline?'Laba Kotor':'Uang Marketplace';
  const detailCard=$('onlineNetDetailCard');
  if(detailCard)detailCard.style.display=offline?'none':'block';
  const revenueHead=$('monthlyRevenueHead');
  if(revenueHead)revenueHead.textContent=offline?'Pemasukan':'Omzet';
  if(profitLabel)profitLabel.textContent=offline?'Hasil Usaha':'Profit';
  $('monthlyTitle').textContent=offline?'Rekap Offline Bulanan':'Rekap Online Bulanan';

  const table=$('monthlyTable');
  if(table){
    table.classList.toggle('offline-mode',offline);
    table.classList.toggle('online-mode',!offline);
  }
  const show=(id,yes)=>{const el=$(id);if(el)el.style.display=yes?'table-cell':'none';};
  show('monthlyOutHead',!offline);
  show('monthlyNetHead',!offline);
  show('monthlyGrossHead',offline);
  show('monthlyOutsideHead',offline);
  show('monthlyResultHead',offline);
  show('monthlyProfitHead',!offline);
  $('noticeChannel').textContent=offline?'🟢 Rekap Offline':'🔵 Rekap Online';
  $('noticeText').innerHTML=offline
    ? 'Pemasukan = snapshot Data Lama Jan–Juli + transaksi baru mulai Agustus.<br>Detail transaksi yang tanggalnya Jan–Juli hanya untuk audit dan tidak dijumlahkan lagi ke snapshot.<br><b>Laba Kotor = Pemasukan − HPP.</b><br><b>Hasil Usaha = Laba Kotor − Beban di luar HPP.</b><br>HPP dan beban operasional ditampilkan terpisah agar tidak dihitung dua kali.<br>Margin Hasil Usaha = Hasil Usaha ÷ Pemasukan × 100%.'
    : 'Pemasukan Online historis berasal dari Data Lama Online STANDARD; penerimaan baru sudah berupa Uang Bersih setelah potongan.<br><b>Profit = Uang Bersih − HPP/Modal.</b><br>Produk keluar dan penerimaan uang adalah sumber berbeda; produk keluar dipakai untuk modal/HPP, bukan dijumlahkan lagi sebagai pemasukan.';
  if(offline){
    const duplicateIds=FFCore.dedupeOfflineBatchDuplicates(sales||[]).duplicateIds;
    if(duplicateIds.length){
      $('noticeText').innerHTML+='<br><b style="color:#9a6700">Audit duplikat:</b> '+duplicateIds.length+' baris identik pada order yang sama dikeluarkan dari hitungan. Data database tetap disimpan. ID: '+duplicateIds.join(', ')+'.';
    }
  }
}

/* =====================================================
   BULAN
===================================================== */

function highlightNegativeRekap(){
  const roots=[
    document.getElementById('monthly'),
    document.getElementById('newOnlineMonthly'),
    document.getElementById('rekapUsahaMonthlyRows'),
    document.getElementById('rekapUsahaCategoryRows'),
    document.getElementById('rekapUsahaClassificationRows'),
    document.getElementById('rekapUsahaTopProductRows'),
    document.getElementById('rekapUsahaTopCustomerRows'),
    document.getElementById('onlineConnectionBody'),
    document.getElementById('offlineFinalSummaryCard'),
    document.getElementById('onlineFinalSummaryCard'),
    document.getElementById('transactionRecapRows')
  ].filter(Boolean);

  roots.forEach(root=>{
    root.querySelectorAll('td, strong, b, .hint').forEach(el=>{
      const t=String(el.textContent||'').trim();
      const negativeMoney=/^Rp\s*-/.test(t) || /(?:^|\s)Rp\s*-\d/.test(t);
      const negativePercent=/-\d+(?:[.,]\d+)?%/.test(t);
      if(negativeMoney || negativePercent){
        el.style.color='#b42318';
      }
    });
  });

  ['profit','margin','onlineFinalProfit','offlineFinalResult','trxNet'].forEach(id=>{
    const el=document.getElementById(id);
    if(!el)return;
    const t=String(el.textContent||'').trim();
    if(/^Rp\s*-/.test(t)||/-\d+(?:[.,]\d+)?%/.test(t))el.style.color='#b42318';
    else el.style.removeProperty('color');
  });
}

function months(){
  const set=new Set();
  (sales||[]).forEach(x=>{
    const m=monthOfSaleRow(x);
    if(/^\d{4}-\d{2}$/.test(m))set.add(m);
  });
  (olds||[]).forEach(x=>{
    const m=String(x.periode||'').slice(0,7);
    if(/^\d{4}-\d{2}$/.test(m))set.add(m);
  });
  (purchases||[]).forEach(x=>{const m=String(x.tanggal||'').slice(0,7);if(/^\d{4}-\d{2}$/.test(m))set.add(m);});
  (returns||[]).forEach(x=>{const m=String(x.tanggal||'').slice(0,7);if(/^\d{4}-\d{2}$/.test(m))set.add(m);});
  try{FF.monthsOfData(data()).forEach(m=>set.add(m));}catch(e){}
  return [...set].sort();
}


function monthsForChannel(channel){
  const set=new Set();
  const mode=String(channel||$('channel')?.value||'Online');
  if(mode==='Online'){
    (sales||[]).forEach(x=>{
      if(String(x.channel||'')!=='Online')return;
      const m=monthOfSaleRow(x);
      if(FF.isMonth(m))set.add(m);
    });
  }else{
    (olds||[]).forEach(x=>{
      const m=String(x.periode||'').slice(0,7);
      if(FF.isMonth(m)&&isOfflineLegacyHistoricalRow(x))set.add(m);
    });
    (sales||[]).forEach(x=>{
      if(String(x.channel||'')!=='Offline')return;
      const m=monthOfSaleRow(x);
      if(FF.isMonth(m)&&!isHistoricalSource(x.source))set.add(m);
    });
    (expenses||[]).forEach(x=>{
      const p=String(x.periode||'').trim();
      if(FF.isMonth(p)&&isCashExpense(x))set.add(p);
    });
    (purchases||[]).forEach(x=>{
      const m=String(x.tanggal||'').slice(0,7);
      if(FF.isMonth(m))set.add(m);
    });
    (returns||[]).forEach(x=>{
      if(String(x.channel||'Offline')!=='Offline')return;
      const m=String(x.tanggal||'').slice(0,7);
      if(FF.isMonth(m))set.add(m);
    });
  }
  return [...set].sort();
}

/* =====================================================
   RENDER KARTU
===================================================== */

function offlineVerifiedHistoricalSummary(m){
  if(String(m)!=='2026-02')return null;
  const productRows=(olds||[]).filter(x=>
    String(x.periode||'').slice(0,7)===m && isOfflineLegacyHistoricalRow(x)
  );
  const revenue=productRows.reduce((sum,x)=>sum+Math.round(Number(x.nominal||0)),0);
  const qty=productRows.reduce((sum,x)=>sum+Math.max(0,Number(x.catatan||0)),0);
  const hppRates={
    'naget isi 10':3100,
    'naget isi 12':3720,
    'cireng isi 10':2900,
    'cireng biasa':2700,
    'cireng crispy':2700,
    'cibay isi 10':3000
  };
  const hpp=productRows.reduce((sum,x)=>{
    const key=String(x.jenis||'').trim().toLowerCase().replace(/\s+/g,' ');
    const rate=hppRates[key];
    return sum+(rate?Math.max(0,Math.round(Number(x.catatan||0)))*rate:0);
  },0);
  const outsideCategories=new Set(['operasional','retur','alat & perlengkapan']);
  const expenseRows=(expenses||[]).filter(x=>
    String(x.periode||'').trim()===m &&
    isCashExpense(x) &&
    outsideCategories.has(String(x.kategori||'').trim().toLowerCase())
  );
  const outsideHpp=expenseRows.reduce((sum,x)=>sum+Math.max(0,Math.round(Number(x.nominal||0))),0);
  const grossProfit=revenue-hpp;
  const result=grossProfit-outsideHpp;
  return {revenue,qty,hpp,grossProfit,outsideHpp,result,productRows:productRows.length,expenseRows:expenseRows.length};
}

function renderCards(){
  const m=$('month').value;
  const offline=$('channel').value==='Offline';
  const marginEl=$('margin');
  const set=(id,value)=>{const el=$(id);if(el)el.textContent=value;};
  const v=finance(m);
  const h=hppForChannel(m);

  if(offline){
    const verified=offlineVerifiedHistoricalSummary(m);
    if(verified){
      set('rev',money(verified.revenue)+' • '+verified.qty.toLocaleString('id-ID')+' bungkus');
      set('out',money(verified.outsideHpp));
      set('net',money(verified.grossProfit));
      set('hpp',money(verified.hpp));
      set('profit',money(verified.result));
      if(marginEl)marginEl.textContent=(verified.revenue?verified.result/verified.revenue*100:0).toFixed(2)+'%';
      return;
    }
    const locked=FFCore.offlineLockedFinance(m,offlineNewSummary(m));
    if(locked){
      set('rev',money(locked.revenue));
      set('out',money(locked.outsideHpp));
      set('net',money(locked.grossProfit));
      set('hpp',money(locked.hpp));
      set('profit',money(locked.result));
      if(marginEl)marginEl.textContent=(locked.revenue?locked.result/locked.revenue*100:0).toFixed(2)+'%';
      return;
    }
    if(!v){
      set('rev','Rp 0');set('out','Rp 0');set('net','—');set('hpp','—');set('profit','—');
      if(marginEl)marginEl.textContent='—';
      return;
    }
    const hppKnown=!!(h&&h.known);
    const gross=hppKnown?Number(v[0])-Number(h.total):null;
    const outside=Number(v[3]||0);
    const result=gross!==null?gross-outside:null;
    set('rev',money(v[0]));
    set('out',money(outside));
    set('net',gross===null?'—':money(gross));
    set('hpp',hppKnown?money(h.total):'—');
    set('profit',result===null?'—':money(result));
    if(marginEl)marginEl.textContent=(result!==null&&Number(v[0])?(result/Number(v[0])*100).toFixed(2)+'%':'—');
    return;
  }

  if(!v){
    set('rev','Rp 0');set('out','Rp 0');set('net','Rp 0');set('hpp','—');set('profit','—');
    if(marginEl)marginEl.textContent='—';
    return;
  }
  set('rev',money(v[0]));set('out',money(v[1]));set('net',money(v[2]));
  if(!offline){
    const gross=(h&&h.known)?Number(v[2])-Number(h.total):null;
    const outside=(expenses||[]).filter(x=>String(x.periode||'').trim()===m && isCashExpense(x) && isOnlineExpense(x))
      .reduce((a,x)=>a+Math.round(Number(x.nominal||0)),0);
    const finalNet=gross===null?null:gross-outside;
    const grossEl=$('onlineGrossProfit'), outsideEl=$('onlineOutsideHpp'), finalEl=$('onlineFinalNet');
    if(grossEl)grossEl.textContent=gross===null?'—':money(gross);
    if(outsideEl)outsideEl.textContent=money(outside);
    if(finalEl)finalEl.textContent=finalNet===null?'—':money(finalNet);
  }
  if(h&&h.known){
    const profit=Number(v[2])-Number(h.total);
    set('hpp',money(h.total));set('profit',money(profit));
    if(marginEl)marginEl.textContent=(Number(v[2])?(profit/Number(v[2])*100).toFixed(2)+'%':'0.00%');
  }else{
    set('hpp','—');set('profit','—');
    if(marginEl)marginEl.textContent='—';
  }
}

/* =====================================================
   RENDER TABEL
===================================================== */

// Profit transaksi baru = Uang Bersih yang diterima - modal/HPP produk keluar.
function renderNewOnlineMonthly(){
  const tb=document.getElementById('newOnlineMonthly'); if(!tb)return;
  const ms=months();
  if(!ms.length){tb.innerHTML='<tr><td colspan="8" class="empty">Belum ada data.</td></tr>';return;}
  tb.innerHTML=ms.map(m=>{
    const productRows=(sales||[]).filter(x=>String(x.channel||'')==='Online' && String(x.source||'')==='online_batch' && monthOfSaleRow(x)===m && isOnlineNewMonth(m));
    const cashRows=(sales||[]).filter(x=>String(x.channel||'')==='Online' && String(x.source||'')==='online_pencairan' && monthOfSaleRow(x)===m && isOnlineNewMonth(m));
    const qty=productRows.reduce((a,x)=>a+Math.round(Number(x.qty||0)),0);
    let familia=0,dropship=0;
    productRows.forEach(x=>{const v=Math.round(Number(x.modal_hpp??x.hpp??0)); if(String(x.variation||'').toLowerCase()==='dropship')dropship+=v; else familia+=v;});
    const cash=cashRows.reduce((a,x)=>a+Math.round(Number(x.uang_bersih??x.omzet_produk??0)),0);
    const profit=cash-(familia+dropship);
    const margin=cash?profit/cash*100:0;
    return `<tr><td><b>${label(m)}</b></td><td>${qty.toLocaleString('id-ID')}</td><td>${money(familia)}</td><td><b>${money(cash)}</b></td><td><b style="color:${profit<0?'#b42318':''}">${money(profit)}</b></td><td>${productRows.filter(x=>String(x.variation||'').toLowerCase()==='dropship').reduce((a,x)=>a+Math.round(Number(x.qty||0)),0).toLocaleString('id-ID')} bungkus</td><td>${money(dropship)}</td><td>${margin.toFixed(2)}%</td></tr>`;
  }).join('');
}

window.viewOnlineMonth=function(m){
  const card=$('onlineConnectionCard');
  const body=$('onlineConnectionBody');
  const title=$('onlineConnectionTitle');
  const note=$('onlineConnectionNote');
  if(!card||!body)return;

  const month=/^\d{4}-\d{2}$/.test(String(m||''))?String(m):$('month').value;
  const monthLabel=label(month);
  const modeBadge=$('onlineConnectionMode');
  if(modeBadge)modeBadge.textContent=$('channel').value==='Offline'?'🟢 Offline':'🔵 Online';
  card.style.display='block';
  card.scrollIntoView({behavior:'smooth',block:'start'});

  if($('channel').value==='Offline'){
    const locked=offlineLockedMonth(month);
    const add=offlineNewSummary(month);
    const detailSales=offlineSalesRows().filter(x=>
      !isHistoricalSource(x.source) && monthOfSaleRow(x)===month
    );
    const oldRows=(olds||[]).filter(x=>
      String(x.periode||'').slice(0,7)===month && isOfflineLegacyHistoricalRow(x)
    );
    const oldRevenue=oldRows.reduce((a,x)=>a+Math.round(Number(x.nominal||0)),0);
    const summary=locked?FFCore.offlineLockedFinance(month,add):null;
    const sourceRevenue=oldRevenue+add.revenue;
    const lockedDifference=summary?Math.round(summary.revenue-sourceRevenue):0;
    const fallback=finance(month);
    const h=offlineHpp(month);
    const revenue=summary?summary.revenue:(fallback?Number(fallback[0]):oldRevenue+add.revenue);
    const hpp=summary?summary.hpp:(h&&h.measured?h.total:null);
    const gross=summary?summary.grossProfit:(hpp!==null?revenue-hpp:null);
    const outside=summary?summary.outsideHpp:(fallback?Number(fallback[3]||0):0);
    const result=summary?summary.result:(gross!==null?gross-outside:null);

    if(title)title.textContent='📋 Detail Rekap Offline • '+monthLabel;
    if(note)note.innerHTML=locked
      ?'Ringkasan utama menggunakan snapshot Offline yang dikunci sampai Juli. Detail transaksi manual bertanggal Jan–Juli tetap ditampilkan untuk audit, tetapi tidak ditambahkan lagi ke snapshot.'
      :'Ringkasan dihitung dari data yang tersedia di database untuk bulan ini.';
    const details=[];
    oldRows.forEach(x=>{
      const qty=Math.max(0,Number(x.catatan||0));
      const unit=ffOfflineHppUnitForMonth(x.jenis,month);
      details.push({
        date:month,source:'Data Lama Offline',product:x.jenis||'-',detail:x.keterangan||'-',
        qty,revenue:Math.round(Number(x.nominal||0)),
        hpp:unit===null?null:Math.round(qty*unit)
      });
    });
    detailSales.forEach(x=>{
      const qty=Math.max(0,Number(x.qty||0));
      const rawRevenue=x.omzet_produk??x.total??(qty*Number(x.harga||0));
      const rawHpp=x.modal_hpp??(qty*Number(x.hpp||0));
      const isBackfilled=!!locked;
      details.push({
        date:String(x.tanggal||month),
        source:isBackfilled?'Detail Historis • tidak dihitung ulang':'Transaksi Offline Baru',
        product:x.product_name||x.variation||'-',detail:x.order_id||'-',qty,
        revenue:Math.round(Number(rawRevenue)||0),
        hpp:rawHpp==null?null:Math.round(Number(rawHpp)||0)
      });
    });
    details.sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.source).localeCompare(String(b.source)));

    body.innerHTML='<div class="cards" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:12px">'+
      '<div class="stat"><small>Pemasukan</small><strong>'+money(revenue)+'</strong></div>'+
      '<div class="stat"><small>Modal / HPP</small><strong>'+(hpp===null?'—':money(hpp))+'</strong></div>'+
      '<div class="stat"><small>Laba Kotor</small><strong>'+(gross===null?'—':money(gross))+'</strong><div class="hint">Beban di luar HPP '+money(outside)+'</div></div>'+
      '<div class="stat profit"><small>Hasil Usaha</small><strong>'+(result===null?'—':money(result))+'</strong><div class="hint">Margin '+(revenue?((result||0)/revenue*100).toFixed(2):'—')+'%</div></div>'+
      '</div>'+
      '<div class="hint" style="margin:8px 0 10px">Sumber database: '+oldRows.length.toLocaleString('id-ID')+' baris Data Lama ('+money(oldRevenue)+') dan '+detailSales.length.toLocaleString('id-ID')+' baris detail transaksi ('+detailSales.reduce((a,x)=>a+Math.max(0,Number(x.qty||0)),0).toLocaleString('id-ID')+' bungkus). '+(locked?'Detail historis tidak dijumlahkan lagi ke snapshot.':'Transaksi baru dijumlahkan ke Rekap.')+'</div>'+
      (lockedDifference!==0?'<div class="notice" style="margin:10px 0;background:#fff8e1;border-color:#f2d185;color:#7a4b00"><b>Perlu audit:</b> total pemasukan snapshot berbeda '+money(lockedDifference)+' dari jumlah baris sumber yang terlihat ('+money(sourceRevenue)+'). Snapshot resmi belum diubah.</div>':'')+
      '<div class="tablewrap"><table style="min-width:900px"><thead><tr><th>Tanggal/Periode</th><th>Sumber</th><th>Produk</th><th>Keterangan</th><th>Qty Bungkus</th><th>Pemasukan</th><th>HPP/Modal</th></tr></thead><tbody>'+
      (details.length?details.map(x=>'<tr><td>'+esc(x.date)+'</td><td>'+esc(x.source)+'</td><td>'+esc(x.product)+'</td><td>'+esc(x.detail)+'</td><td>'+x.qty.toLocaleString('id-ID')+'</td><td>'+money(x.revenue)+'</td><td>'+(x.hpp===null?'—':money(x.hpp))+'</td></tr>').join(''):'<tr><td colspan="7" class="empty">Tidak ada rincian database untuk bulan ini.</td></tr>')+
      '</tbody></table></div>';
    return;
  }

  const rawRows=(sales||[]).filter(x=>String(x.channel||'')==='Online'&&monthOfSaleRow(x)===month);
  const rows=rawRows
    .sort((a,b)=>String(a.tanggal||'').localeCompare(String(b.tanggal||''))||String(a.source||'').localeCompare(String(b.source||'')));
  const repeatedSourceRows=rows.filter(x=>String(x.source||'')==='income_tiktok_pesanan'&&/\|duplicate-\d+$/.test(String(x.import_key||''))).length;
  const financeValues=onlineFinance(month);
  const h=hppForChannel(month);
  const hppKnown=!!(h&&h.known);
  const modal=hppKnown?Number(h.total):null;
  const requiresPayoutMatch=isOnlineNewMonth(month);
  const unmatchedPayoutCount=requiresPayoutMatch?rows.filter(x=>String(x.source||'')==='seller_center'&&x.uang_bersih==null).length:0;
  const unmatchedSellerOrderIds=new Set(requiresPayoutMatch?rows.filter(x=>String(x.source||'')==='seller_center'&&x.uang_bersih==null&&String(x.order_id||'').trim()).map(x=>String(x.order_id).trim()):[]);
  const incomeMonthsByOrder=new Map();
  (sales||[]).filter(x=>String(x.channel||'')==='Online'&&String(x.source||'')==='income_tiktok_pesanan'&&String(x.order_id||'').trim()).forEach(x=>{
    const id=String(x.order_id).trim(),incomeMonth=monthOfSaleRow(x);
    if(!incomeMonthsByOrder.has(id))incomeMonthsByOrder.set(id,new Set());
    if(incomeMonth)incomeMonthsByOrder.get(id).add(incomeMonth);
  });
  const unmatchedOrdersWithIncomeId=[...unmatchedSellerOrderIds].filter(id=>incomeMonthsByOrder.has(id)).length;
  const unmatchedOrdersSameMonth=[...unmatchedSellerOrderIds].filter(id=>incomeMonthsByOrder.get(id)?.has(month)).length;
  const unmatchedOrdersOtherMonth=[...unmatchedSellerOrderIds].filter(id=>[...(incomeMonthsByOrder.get(id)||[])].some(m=>m!==month)).length;
  const unmatchedProductRowsSameMonth=rows.filter(x=>String(x.source||'')==='seller_center'&&x.uang_bersih==null&&String(x.order_id||'').trim()&&incomeMonthsByOrder.get(String(x.order_id).trim())?.has(month)).length;
  const unmatchedProductRowsOtherMonth=rows.filter(x=>{const id=String(x.order_id||'').trim();return String(x.source||'')==='seller_center'&&x.uang_bersih==null&&id&&!incomeMonthsByOrder.get(id)?.has(month)&&[...(incomeMonthsByOrder.get(id)||[])].some(foundMonth=>foundMonth!==month);}).length;
  const unmatchedProductRowsNotFound=rows.filter(x=>{const id=String(x.order_id||'').trim();return String(x.source||'')==='seller_center'&&x.uang_bersih==null&&id&&!incomeMonthsByOrder.has(id);}).length;
  const profit=modal!==null&&unmatchedPayoutCount===0?Number(financeValues[2])-modal:null;
  const margin=profit!==null&&Number(financeValues[2])?profit/Number(financeValues[2])*100:null;
  const productSources=new Set(['seller_center','online_standard_product','online_batch','manual']);
  const detailRows=rows.map(x=>{
    const source=String(x.source||'');
    const productRow=productSources.has(source);
    const hasFinance=source==='online_standard_finance'||
      (['seller_center','income_tiktok_pesanan'].includes(source)&&x.uang_bersih!=null)||
      source==='online_pencairan'||source==='manual';
    let revenue=null,fee=null,net=null;
    if(source==='online_standard_finance'){revenue=Number(x.omzet_produk||0);fee=Number(x.biaya_platform||0);net=Number(x.uang_bersih||0);}
    else if(['seller_center','income_tiktok_pesanan'].includes(source)&&x.uang_bersih!=null){revenue=Number(x.order_amount??x.omzet_produk??x.total??0);fee=Number(x.biaya_platform||0);net=Number(x.uang_bersih||0);}
    else if(source==='seller_center'){revenue=Number(x.order_amount??x.omzet_produk??x.total??0);}
    else if(source==='online_pencairan'){net=Number(x.uang_bersih??x.omzet_produk??x.total??0);}
    else if(source==='manual'){revenue=Number(x.omzet_produk??x.total??0);fee=Number(x.biaya_platform||0);net=Number(x.uang_bersih??x.omzet_produk??x.total??0);}
    const qty=productRow?Math.max(0,Math.round(Number(x.qty||0))):0;
    const rawHpp=productRow?(x.modal_hpp??(x.hpp!=null?qty*Number(x.hpp):null)):null;
    const hpp=rawHpp==null?null:Number(rawHpp);
    const rowProfit=net!==null&&hpp!==null?net-hpp:null;
    const incomeKind=String(x.variation||'').toLowerCase();
    const incomeSourceLabel=source==='income_tiktok_pesanan'
      ?(/pengembalian dana|refund/.test(incomeKind)?'Pengeluaran Online • Pengembalian dana':/iklan|gmv/.test(incomeKind)?'Pengeluaran Online • Iklan':/pencairan|penyelesaian pembayaran di muka/.test(incomeKind)?'Penerimaan Online • Pencairan':'Laporan Pendapatan • tanpa detail produk')
      :null;
    const sourceLabel=source==='seller_center'&&x.uang_bersih==null
      ?'Impor Seller Center • belum cocok ke pencairan'
      :(incomeSourceLabel||({online_standard_finance:'Data Lama • Keuangan',seller_center:'Impor Seller Center',online_standard_product:'Data Lama • Produk Keluar',online_batch:'Transaksi Baru • Produk Keluar',online_pencairan:'Transaksi Baru • Penerimaan Uang',manual:'Transaksi Online Manual'})[source]||source||'Transaksi');
    const productBase=[x.product_name,x.variation].filter(Boolean).join(' • ')||(source==='income_tiktok_pesanan'?'Pendapatan TikTok tanpa rincian produk':source==='online_standard_finance'?'Ringkasan keuangan online':'-');
    const unreconciled=source==='seller_center'&&x.uang_bersih==null;
    const orderId=String(x.order_id||'').trim();
    const matchedMonths=unreconciled&&orderId?[...(incomeMonthsByOrder.get(orderId)||[])].filter(m=>m!==month).sort():[];
    const componentRows=(salesComponents||[]).filter(z=>Number(z.penjualan_id)===Number(x.id)).sort((a,b)=>Number(a.urutan||0)-Number(b.urutan||0));
    const componentLabel=componentRows.length?'Komponen: '+componentRows.map(z=>String(z.nama_komponen||'')+' '+Number(z.qty||0)+' '+String(z.satuan||'')+' × '+money(z.harga_modal)+' = '+money(z.subtotal)).join(' + '):'';
    const product=[productBase,componentLabel,orderId?'Order '+orderId:'',matchedMonths.length?'Laporan pendapatan '+matchedMonths.map(label).join(', '):''].filter(Boolean).join(' • ');
    return {date:String(x.tanggal||month),source:sourceLabel,product,qty,revenue,fee,net,hpp,rowProfit,hasFinance,unreconciled};
  });
  const onlineReturnExpenses=(expenses||[]).filter(x=>String(x.periode||'').trim()===month&&isCashExpense(x)&&isOnlineExpense(x));
  detailRows.push(...onlineReturnExpenses.map(x=>{
    const amount=Math.max(0,Math.round(Number(x.nominal||0)));
    return {date:String(x.tanggal||month),source:'Pengeluaran Online • Retur Produk',product:String(x.keterangan||x.kategori||'Retur penjualan'),qty:0,revenue:null,fee:null,net:-amount,hpp:null,rowProfit:null,hasFinance:true,unreconciled:false};
  }));
  detailRows.sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.source).localeCompare(String(b.source)));
  const financeRows=detailRows.filter(x=>x.hasFinance);
  const detailGross=financeRows.reduce((a,x)=>a+(x.revenue??0),0);
  const detailFee=financeRows.reduce((a,x)=>a+(x.fee??0),0);
  const detailNet=financeRows.reduce((a,x)=>a+(x.net??0),0);
  const detailHpp=detailRows.reduce((a,x)=>a+(x.hpp??0),0);
  if(title)title.textContent='📋 Detail Rekap Online • '+label(month);
  if(note)note.innerHTML='Rincian menggabungkan laporan pendapatan dan baris produk. Nilai keuangan baris tanpa pasangan produk tetap terlihat; HPP/profit per baris hanya tersedia bila datanya ada. Pengembalian dana dan iklan yang bernilai bersih negatif ditandai sebagai pengeluaran Online dan sudah mengurangi uang bersih; jangan dikurangi lagi sebagai pengeluaran manual. Ringkasan mengikuti total Rekap bulanan.'+(repeatedSourceRows?'<br><b>Perlu verifikasi sumber:</b> '+repeatedSourceRows.toLocaleString('id-ID')+' baris dengan penanda nilai identik tetap dihitung sesuai isi file laporan.':'')+(unmatchedPayoutCount?'<br><b>Perlu dicocokkan:</b> '+unmatchedPayoutCount.toLocaleString('id-ID')+' baris produk dari '+unmatchedSellerOrderIds.size.toLocaleString('id-ID')+' pesanan belum memiliki alokasi pencairan pada baris ini. Nomor pesanan yang ditemukan pada laporan pendapatan yang diimpor: '+unmatchedOrdersWithIncomeId.toLocaleString('id-ID')+'; pada bulan transaksi: '+unmatchedOrdersSameMonth.toLocaleString('id-ID')+'; di bulan lain: '+unmatchedOrdersOtherMonth.toLocaleString('id-ID')+'; belum ditemukan pada laporan yang diimpor: '+Math.max(0,unmatchedSellerOrderIds.size-unmatchedOrdersWithIncomeId).toLocaleString('id-ID')+'. Baris bertanda * menampilkan omzet Seller Center tanpa menambahkan ulang ke total keuangan.':'');
  body.innerHTML='<div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));margin-bottom:12px">'+
    '<div class="stat"><small>Pemasukan</small><strong>'+money(financeValues[0])+'</strong></div>'+
    '<div class="stat"><small>Potongan Online Shop</small><strong>'+money(financeValues[1])+'</strong></div>'+
    '<div class="stat"><small>Uang Bersih yang Diterima</small><strong>'+money(financeValues[2])+'</strong></div>'+
    '<div class="stat"><small>Modal / HPP</small><strong>'+(modal===null?'—':money(modal))+'</strong></div>'+
    '<div class="stat profit"><small>Profit</small><strong>'+(profit===null?'—':money(profit))+'</strong><div class="hint">Margin '+(margin===null?'—':margin.toFixed(2)+'%')+'</div></div>'+
    '</div>'+
    '<div class="hint" style="margin:8px 0 10px">Rincian memuat '+detailRows.length.toLocaleString('id-ID')+' baris • Pemasukan '+money(detailGross)+' • Potongan '+money(detailFee)+' • Uang bersih '+money(detailNet)+' • HPP pada baris produk '+money(detailHpp)+'. Profit pada kartu dihitung dari total uang bersih dikurangi total HPP.</div>'+
    '<div class="tablewrap"><table style="min-width:1320px"><thead><tr><th>Tanggal</th><th>Sumber</th><th>Produk/Keterangan</th><th>Qty Bungkus</th><th>Pemasukan</th><th>Potongan Online Shop</th><th>Uang Bersih</th><th>Modal / HPP</th><th>Profit</th></tr></thead><tbody>'+
    (detailRows.length?detailRows.map(x=>'<tr><td>'+esc(x.date)+'</td><td>'+esc(x.source)+'</td><td>'+esc(x.product)+'</td><td>'+(x.qty?x.qty.toLocaleString('id-ID'):'—')+'</td><td>'+(x.revenue===null?'—':money(x.revenue)+(x.unreconciled?'*':''))+'</td><td>'+(x.fee===null?'—':money(x.fee))+'</td><td>'+(x.net===null?'—':money(x.net))+'</td><td>'+(x.hpp===null?'—':money(x.hpp))+'</td><td>'+(x.rowProfit===null?'—':money(x.rowProfit))+'</td></tr>').join(''):'<tr><td colspan="9" class="empty">Tidak ada data Online tersimpan untuk bulan ini.</td></tr>')+
    '<tr style="background:#eef7f1;font-weight:700"><td colspan="4">Total baris rincian</td><td>'+money(detailGross)+'</td><td>'+money(detailFee)+'</td><td>'+money(detailNet)+'</td><td>'+money(detailHpp)+'</td><td>Profit bulanan: '+(profit===null?'—':money(profit))+'</td></tr>'+
    '</tbody></table></div>'
};



function renderOnlineConnection(selectedMonth){
  const body=$('onlineConnectionBody');
  const note=$('onlineConnectionNote');
  if(!body||!note)return;

  const m=selectedMonth||$('month').value;
  const modeOnline=$('channel').value==='Online';
  const modeBadge=document.getElementById('onlineConnectionMode');
  if(modeBadge)modeBadge.textContent=modeOnline?'🔵 Online':'🟢 Offline';

  if(!modeOnline){
    const opsBuy=(purchases||[]).filter(x=>String(x.status||'Aktif').toLowerCase()==='aktif' && String(x.tanggal||'').slice(0,7)===m).reduce((a,x)=>a+Number(x.total||0),0);
    const opsRet=(returns||[]).filter(x=>String(x.tanggal||'').slice(0,7)===m && String(x.channel||'')==='Offline').reduce((a,x)=>a+Number(x.nominal||0),0);
    const opsExp=(expenses||[]).filter(x=>exactExpenseMonth(x)===m && isCashExpense(x)).reduce((a,x)=>a+Number(x.nominal||0),0);
    note.innerHTML='Bulan <b>'+esc(label(m))+'</b>. Ringkasan Offline tetap memakai rumus penjualan Familia Food. Informasi Operasional ditampilkan terpisah.';
    body.innerHTML='<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px">'+
      '<div class="stat"><small>🛒 Pembelian Bahan Baku</small><strong>'+money(opsBuy)+'</strong></div>'+
      '<div class="stat"><small>💸 Pengeluaran</small><strong>'+money(opsExp)+'</strong></div>'+
      '<div class="stat"><small>↩️ Retur Offline</small><strong>'+money(opsRet)+'</strong></div>'+
      '</div>';
    return;
  }

  if(!m){
    note.textContent='Belum ada bulan yang dipilih.';
    body.innerHTML='';
    return;
  }

  const rows=(sales||[]).filter(x=>String(x.channel||'')==='Online' && monthOfSaleRow(x)===m);
  const histFinance=rows.filter(x=>String(x.source||'')==='online_standard_finance');
  const newProducts=rows.filter(x=>['online_batch','seller_center'].includes(String(x.source||'')) && isOnlineNewMonth(m));
  const newFinanceRows=rows.filter(x=>{
    const source=String(x.source||'');
    if(!isOnlineNewMonth(m))return false;
    if(source==='seller_center')return x.uang_bersih!=null;
    return ['income_tiktok_pesanan','online_pencairan'].includes(source);
  });

  const histRev=histFinance.reduce((a,x)=>a+Number(x.omzet_produk||0),0);
  const histFee=histFinance.reduce((a,x)=>a+Number(x.biaya_platform||0),0);
  const histNet=histFinance.reduce((a,x)=>a+Number(x.uang_bersih||0),0);

  const newQty=newProducts.reduce((a,x)=>a+Math.round(Number(x.qty||0)),0);
  const newModal=newProducts.reduce((a,x)=>a+Math.round(Number(x.modal_hpp??x.hpp??0)),0);
  const newCashAmount=newFinanceRows.reduce((a,x)=>a+Number(x.uang_bersih??x.omzet_produk??x.total??0),0);
  const opsBuy=(purchases||[]).filter(x=>String(x.tanggal||'').slice(0,7)===m).reduce((a,x)=>a+Number(x.total||0),0);
  const opsRet=(returns||[]).filter(x=>String(x.tanggal||'').slice(0,7)===m && String(x.channel||'')==='Online').reduce((a,x)=>a+Number(x.nominal||0),0);
  const opsExp=(expenses||[]).filter(x=>exactExpenseMonth(x)===m).reduce((a,x)=>a+Number(x.nominal||0),0);

  const totalHpp=hppForChannel(m);
  const oldHppKnown=totalHpp.known;
  const oldHpp=oldHppKnown?Math.max(0,totalHpp.total-newModal):null;

  note.innerHTML='Bulan <b>'+esc(label(m))+'</b>. Data Lama ditampilkan sebagai ringkasan. Rincian transaksi baru memuat produk, potongan, pencairan, dan penyesuaian Online.';

  let list='<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px">';
  list+='<div class="stat"><small>🛒 Pembelian Bahan Baku</small><strong>'+money(opsBuy)+'</strong></div>';
  list+='<div class="stat"><small>💸 Pengeluaran</small><strong>'+money(opsExp)+'</strong></div>';
  list+='<div class="stat"><small>↩️ Retur Online</small><strong>'+money(opsRet)+'</strong></div>';
  list+='</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px">';

  list+='<div class="stat"><small>📁 Data Lama Online</small><strong>'+histFinance.length.toLocaleString('id-ID')+' baris</strong><div class="hint" style="margin-top:8px">Pemasukan '+money(histRev)+'<br>Potongan '+money(histFee)+'<br>Uang Bersih '+money(histNet)+'<br>Modal '+(oldHppKnown?money(oldHpp):'—')+'</div></div>';

  list+='<div class="stat profit"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div><small>🆕 Transaksi Online Baru</small><strong>'+newProducts.length.toLocaleString('id-ID')+' baris • '+newQty.toLocaleString('id-ID')+' bungkus</strong></div><button class="btn light" type="button" id="viewNewOnlineDetail">👁 Lihat Data</button></div><div class="hint" style="margin-top:8px">Modal Produk Keluar '+money(newModal)+'<br>Penerimaan Uang '+money(newCashAmount)+'</div></div>';
  list+='</div>';

  list+='<div id="newOnlineDetail" style="display:none;margin-top:12px"><div class="tablewrap"><table style="min-width:850px"><thead><tr><th>Tanggal</th><th>Jenis</th><th>Produk</th><th>Qty Bungkus</th><th>Modal / Bungkus</th><th>Total Modal</th></tr></thead><tbody>';

  if(newProducts.length){
    list+=newProducts.map(x=>{
      const qty=Math.max(1,Math.round(Number(x.qty)||0));
      const total=Math.round(Number(x.modal_hpp??x.hpp??0));
      const unit=qty?Math.round(total/qty):0;
      return '<tr><td>'+esc(x.tanggal||'-')+'</td><td>'+esc(x.variation||'Naget')+'</td><td>'+esc(x.product_name||'-')+'</td><td>'+qty.toLocaleString('id-ID')+'</td><td>'+money(unit)+'</td><td>'+money(total)+'</td></tr>';
    }).join('');
  }else{
    list+='<tr><td colspan="6" class="empty">Belum ada transaksi Online Baru pada '+esc(label(m))+'.</td></tr>';
  }

  list+='</tbody></table></div>'+
    '<h4 style="margin:14px 0 8px">Pemasukan, potongan, dan penyesuaian Online</h4>'+
    '<div class="tablewrap"><table style="min-width:980px"><thead><tr><th>Tanggal</th><th>Sumber</th><th>Keterangan / Order</th><th>Pemasukan</th><th>Potongan Online Shop</th><th>Uang Bersih</th></tr></thead><tbody>'+
    (newFinanceRows.length?newFinanceRows.map(x=>{
      const source=String(x.source||'');
      const gross=Number(x.order_amount??x.omzet_produk??x.total??0);
      const fee=Number(x.biaya_platform||0);
      const net=Number(x.uang_bersih??x.omzet_produk??x.total??0);
      const detail=[x.variation,x.product_name,x.order_id?'Order '+x.order_id:''].filter(Boolean).join(' • ')||'Penyesuaian pencairan';
      const sourceLabel=source==='seller_center'?'Seller Center':source==='income_tiktok_pesanan'?'Laporan Pendapatan':'Penerimaan Uang';
      return '<tr><td>'+esc(x.tanggal||'-')+'</td><td>'+sourceLabel+'</td><td>'+esc(detail)+'</td><td>'+money(gross)+'</td><td>'+money(fee)+'</td><td>'+money(net)+'</td></tr>';
    }).join(''):'<tr><td colspan="6" class="empty">Belum ada rincian penerimaan Online pada bulan ini.</td></tr>')+
    '</tbody></table></div></div>';
  body.innerHTML=list;

  const detailBtn=document.getElementById('viewNewOnlineDetail');
  const detailBox=document.getElementById('newOnlineDetail');

  if(detailBtn&&detailBox){
    detailBtn.onclick=()=>{
      const open=detailBox.style.display!=='none';
      detailBox.style.display=open?'none':'block';
      detailBtn.textContent=open?'👁 Lihat Data':'▲ Tutup Data';
    };
  }
}

function ffTopRangeOffline(period){
  const m=String(period||'').slice(0,7);
  return /^2026-0[1-8]$/.test(m);
}
function ffTopProductName(v){
  let n=String(v??'').trim().toLowerCase().replace(/\s+/g,' ');
  let m=n.match(/^naget\s*(?:isi\s*)?(10|12|20|25|30|40|50)\s*pcs?$/);
  if(m)return 'Naget '+m[1];
  m=n.match(/^naget\s*(?:isi\s*)?(25)\s*\+\s*saus$/);
  if(m)return 'Naget '+m[1]+'+saus';
  if(n==='naget')return 'Naget';
  if(n.startsWith('cireng isi'))return 'Cireng isi';
  if(n.startsWith('cireng biasa'))return 'Cireng biasa';
  if(n.startsWith('cibay'))return 'Cibay';
  return n.replace(/\b\w/g,m=>m.toUpperCase());
}
function ffTopCustomerName(v){
  const n=String(v??'').trim().replace(/\s+/g,' ');
  return n ? n.replace(/\b\w/g,m=>m.toUpperCase()) : 'Tanpa Nama';
}
function renderTopProdukKonsumen(){
  const productBody=$('rekapUsahaTopProductRows');
  const customerBody=$('rekapUsahaTopCustomerRows');
  if(!productBody||!customerBody)return;

  const productsMap=new Map();
  (olds||[]).forEach((x,i)=>{
    if(!ffTopRangeOffline(x.periode)||!isOfflineLegacyHistoricalRow(x))return;
    const name=ffTopProductName(x.jenis);
    if(!name)return;
    const qty=Math.max(0,Math.round(Number(x.catatan)||0));
    const revenue=Math.max(0,Math.round(Number(x.nominal)||0));
    const cur=productsMap.get(name)||{name,qty:0,revenue:0};
    cur.qty+=qty; cur.revenue+=revenue; productsMap.set(name,cur);
  });
  offlineSalesRows().forEach(x=>{
    if(monthOfSaleRow(x)<=ONLINE_HISTORICAL_END)return;
    const name=ffTopProductName(x.product_name||x.variation);
    if(!name)return;
    const qty=Math.max(0,Math.round(Number(x.qty)||0));
    const revenue=Math.max(0,Math.round(Number(x.omzet_produk ?? x.total ?? 0)||0));
    const cur=productsMap.get(name)||{name,qty:0,revenue:0};
    cur.qty+=qty; cur.revenue+=revenue; productsMap.set(name,cur);
  });

  const topProducts=[...productsMap.values()]
    .sort((a,b)=>b.qty-a.qty||b.revenue-a.revenue||a.name.localeCompare(b.name))
    .slice(0,10);
  productBody.innerHTML=topProducts.length
    ? topProducts.map((x,i)=>'<tr><td><b>'+(i+1)+'</b></td><td>'+esc(x.name)+'</td><td>'+x.qty.toLocaleString('id-ID')+'</td><td><b>'+money(x.revenue)+'</b></td></tr>').join('')
    : '<tr><td colspan="4" class="empty">Belum ada data produk.</td></tr>';

  const namesBySale=new Map();
  (pelangganLinks||[]).forEach(x=>{
    const pid=String(x.penjualan_id);
    const customer=(pelanggan||[]).find(c=>String(c.id)===String(x.pelanggan_id));
    if(customer?.nama)namesBySale.set(pid,customer.nama);
  });

  const customersMap=new Map();
  (olds||[]).forEach(x=>{
    if(!ffTopRangeOffline(x.periode)||!isOfflineLegacyHistoricalRow(x))return;
    const name=ffTopCustomerName(x.keterangan);
    if(name==='Tanpa Nama')return;
    const qty=Math.max(0,Math.round(Number(x.catatan)||0));
    const revenue=Math.max(0,Math.round(Number(x.nominal)||0));
    const cur=customersMap.get(name)||{name,qty:0,revenue:0,orders:0};
    cur.qty+=qty; cur.revenue+=revenue; cur.orders+=1; customersMap.set(name,cur);
  });
  offlineSalesRows().forEach(x=>{
    if(monthOfSaleRow(x)<=ONLINE_HISTORICAL_END)return;
    const name=ffTopCustomerName(namesBySale.get(String(x.id))||'Tanpa Nama');
    if(name==='Tanpa Nama')return;
    const qty=Math.max(0,Math.round(Number(x.qty)||0));
    const revenue=Math.max(0,Math.round(Number(x.omzet_produk ?? x.total ?? 0)||0));
    const cur=customersMap.get(name)||{name,qty:0,revenue:0,orders:0};
    cur.qty+=qty; cur.revenue+=revenue; cur.orders+=1; customersMap.set(name,cur);
  });

  const topCustomers=[...customersMap.values()]
    .sort((a,b)=>b.revenue-a.revenue||b.qty-a.qty||a.name.localeCompare(b.name))
    .slice(0,10);
  customerBody.innerHTML=topCustomers.length
    ? topCustomers.map((x,i)=>'<tr><td><b>'+(i+1)+'</b></td><td>'+esc(x.name)+'</td><td>'+x.orders.toLocaleString('id-ID')+'</td><td>'+x.qty.toLocaleString('id-ID')+'</td><td><b>'+money(x.revenue)+'</b></td></tr>').join('')
    : '<tr><td colspan="5" class="empty">Belum ada data konsumen.</td></tr>';
}

function renderRekapUsaha(){
  const card=$('rekapUsahaCard');
  const monthlyBody=$('rekapUsahaMonthlyRows');
  const catBody=$('rekapUsahaCategoryRows');
  const classBody=$('rekapUsahaClassificationRows');
  if(!card||!monthlyBody||!catBody||!classBody)return;

  const rows=OFFLINE_LOCKED_MONTHLY;
  const combined=offlineCombinedLockedSummary();
  const aug=offlineNewSummary('2026-08');
  monthlyBody.innerHTML=rows.map(r=>{
    const add=offlineNewSummary(r.m);
    const summary=FFCore.offlineLockedFinance(r.m,add);
    const revenue=summary.revenue;
    const hpp=summary.hpp;
    const gross=summary.grossProfit;
    const outside=summary.outsideHpp;
    const result=summary.result;
    const margin=revenue ? (result/revenue*100) : 0;
    return '<tr>'+
      '<td><b>'+label(r.m)+'</b></td>'+
      '<td>'+money(revenue)+'</td>'+
      '<td>'+money(hpp)+'</td>'+
      '<td>'+money(gross)+'</td>'+
      '<td>'+money(outside)+'</td>'+
      '<td><b>'+money(result)+'</b><div class="hint" style="margin-top:4px">Margin '+margin.toFixed(2)+'%</div></td>'+
    '</tr>';
  }).join('')+
  '<tr style="background:#fff9e8">'+
    '<td><b>Agustus 2026 • input baru</b></td>'+
    '<td>'+money(aug.revenue)+'</td>'+
    '<td>'+money(aug.hpp)+'</td>'+
    '<td>'+money(aug.profit)+'<div class="hint">Laba kotor sementara</div></td>'+
    '<td><span class="hint">Belum direkonsiliasi</span></td>'+
    '<td><b>Belum final</b><div class="hint">Beban Agustus belum diklasifikasikan untuk hasil usaha.</div></td>'+
  '</tr>'+
  '<tr style="border-top:3px solid #0b7a45;background:#f0fbf5">'+
    '<td><b>TOTAL SNAPSHOT JAN–JULI 2026</b></td>'+
    '<td><b>'+money(combined.revenue)+'</b></td>'+
    '<td><b>'+money(combined.hpp)+'</b></td>'+
    '<td><b>'+money(combined.grossProfit)+'</b></td>'+
    '<td><b>'+money(combined.outsideHpp)+'</b></td>'+
    '<td><b>'+money(combined.result)+'</b></td>'+
  '</tr>';

  const wanted=['Bahan Baku','Gaji','Operasional','Lain-lain','Retur','Alat/Perlengkapan','Lainnya','Multi Kategori'];
  const catMap={};
  expenses.filter(isCashExpense).forEach(x=>{
    const p=String(x.periode||'').trim();
    // Hanya periode bulanan murni YYYY-MM. Abaikan data agregat
    // seperti "2026-01 s/d 2026-08" agar tidak double count.
    if(!/^2026-0[1-8]$/.test(p))return;
    const k=String(x.kategori||'').trim()||'Tanpa Kategori';
    catMap[k]=(catMap[k]||0)+Math.round(Number(x.nominal||0));
  });
  // Lain-lain mengandung dua kelompok: beban usaha dan arus Hutang & Piutang.
  // Keterangan yang sudah dikunci sebagai Hutang & Piutang dipisahkan.
  const debtLikeLabels=new Set(['setoran bank','mekar','bri','hutang','arisan']);
  const lainAll=(expenses||[]).filter(x=>{
    const p=String(x.periode||'').trim();
    return /^2026-0[1-8]$/.test(p) && isCashExpense(x) && String(x.kategori||'').trim()==='Lain-lain';
  });
  const debtLikeLain=lainAll.reduce((a,x)=>{
    const k=String(x.keterangan||'').trim().toLowerCase();
    return a+(debtLikeLabels.has(k)?Math.round(Number(x.nominal||0)):0);
  },0);
  const lainBeban=(catMap['Lain-lain']||0)-debtLikeLain;
  const pembayaranHutang=catMap['Pembayaran Hutang']||0;
  const hutangPiutangTotal=debtLikeLain+pembayaranHutang;

  const catRows=wanted.map(k=>{
    if(k==='Lain-lain')return {k,total:lainBeban};
    return {k,total:catMap[k]||0};
  }).filter(x=>x.total>0);
  catBody.innerHTML=catRows.map(x=>'<tr><td>'+esc(x.k)+'</td><td><b>'+money(x.total)+'</b></td></tr>').join('')+
    '<tr style="border-top:2px solid #ddd"><td><b>Hutang & Piutang (terpisah)</b></td><td><b>'+money(hutangPiutangTotal)+'</b></td></tr>';

  const cls=[
    ['Operasional di luar HPP',15327025],
    ['Lain-lain yang merupakan beban',7501000],
    ['Retur',6531300],
    ['Alat/Perlengkapan',3628000],
    ['Lainnya',30000],
    ['Multi Kategori di luar HPP',1992000]
  ];
  const clsTotal=cls.reduce((sum,x)=>sum+Number(x[1]||0),0);
  const clsDifference=clsTotal-OFFLINE_LOCKED_SUMMARY.outsideHpp;
  classBody.innerHTML=cls.map(x=>'<tr><td>'+esc(x[0])+'</td><td><b>'+money(x[1])+'</b></td></tr>').join('')+
    '<tr style="border-top:2px solid #ddd"><td><b>Jumlah klasifikasi yang ditampilkan</b></td><td><b>'+money(clsTotal)+'</b></td></tr>'+
    '<tr style="background:#fff9e8"><td><b>Selisih belum direkonsiliasi</b></td><td><b>'+money(clsDifference)+'</b></td></tr>'+
    '<tr style="border-top:2px solid #0b7a45;background:#f0fbf5"><td><b>Total beban terkunci • snapshot Jan–Juli</b></td><td><b>'+money(OFFLINE_LOCKED_SUMMARY.outsideHpp)+'</b></td></tr>';
  renderTopProdukKonsumen();
}

function renderOfflineFinalSummary(){
  const card=$('offlineFinalSummaryCard');
  if(!card)return;
  const isOffline=$('channel').value==='Offline';
  card.style.display=isOffline?'block':'none';
  if(!isOffline)return;

  const combined=offlineCombinedLockedSummary();
  const totalExpense=combined.hpp+combined.outsideHpp;
  $('offlineFinalRevenue').textContent=money(combined.revenue);
  $('offlineFinalHpp').textContent=money(combined.hpp);
  $('offlineFinalGross').textContent=money(combined.grossProfit);
  $('offlineFinalOutside').textContent=money(combined.outsideHpp);
  $('offlineFinalResult').textContent=money(combined.result);
  $('offlineFinalExpense').textContent=money(totalExpense);
}

function renderOnlineFinalSummary(){
  const card=$('onlineFinalSummaryCard');
  if(!card)return;
  const isOnline=$('channel').value==='Online';
  card.style.display=isOnline?'block':'none';
  if(!isOnline)return;

  const onlineRows=(sales||[]).filter(x=>String(x.channel||'')==='Online');

  const net=onlineRows
    .filter(x=>String(x.source||'')==='online_standard_finance' && isOnlineHistoricalMonth(monthOfSaleRow(x)))
    .reduce((a,x)=>a+Math.round(Number(x.uang_bersih||0)),0)
    + onlineRows
    .filter(x=>String(x.source||'')==='online_pencairan' && isOnlineNewMonth(monthOfSaleRow(x)))
    .reduce((a,x)=>a+Math.round(Number(x.uang_bersih ?? x.omzet_produk ?? 0)),0);

  const hpp=onlineRows
    .filter(x=>String(x.source||'')==='seller_center' || String(x.source||'')==='online_batch')
    .reduce((a,x)=>a+Math.round(Number(x.modal_hpp ?? x.hpp ?? 0)),0);

  const other=ONLINE_OTHER_COST_LOCKED;
  const profit=net-hpp-other;
  const margin=net?profit/net*100:0;

  $('onlineFinalNet').textContent=money(net);
  $('onlineFinalHpp').textContent=money(hpp);
  $('onlineFinalOther').textContent=money(other);
  $('onlineFinalProfit').textContent=money(profit);
  $('onlineFinalMargin').textContent='Margin '+margin.toFixed(2)+'%';

  const p=$('onlineFinalProfit');
  if(p)p.style.color=profit<0?'#b42318':'';
}
function renderMonthly(){
  const ms=monthsForChannel($('channel').value);
  const offline=$('channel').value==='Offline';
  const tbody=$('monthly');
  const wrap=$('monthlyTable')?.closest('.tablewrap');

  if(!ms.length){
    tbody.innerHTML='<tr><td colspan="10" class="empty">Belum ada data '+esc($('channel').value)+'.</td></tr>';
    if(wrap)wrap.scrollLeft=0;
    return;
  }

  tbody.innerHTML=ms.map(m=>{
    if(offline){
      const verified=offlineVerifiedHistoricalSummary(m);
      if(verified){
        return '<tr class="verified-source-only">'+
          '<td><b>'+esc(label(m))+'</b></td>'+
          '<td>'+money(verified.revenue)+'<div class="hint">'+verified.qty.toLocaleString('id-ID')+' bungkus produk keluar</div></td>'+
          '<td class="offline-hidden-col" aria-hidden="true"></td>'+
          '<td class="offline-hidden-col" aria-hidden="true"></td>'+
          '<td>—</td><td>—</td>'+
          '<td>'+money(verified.hpp)+'</td>'+
          '<td><b>'+money(verified.grossProfit)+'</b></td>'+
          '<td>'+money(verified.outsideHpp)+'<div class="hint">'+verified.expenseRows.toLocaleString('id-ID')+' catatan pengeluaran</div></td>'+
          '<td><b>'+money(verified.result)+'</b></td>'+
          '<td class="offline-hidden-col" aria-hidden="true"></td>'+
          '<td><button class="mini viewbtn" type="button" data-view-month="'+esc(m)+'">👁 Lihat Data</button></td>'+
        '</tr>';
      }
      const locked=offlineLockedMonth(m);
      if(locked){
        const summary=FFCore.offlineLockedFinance(m,offlineNewSummary(m));
        return '<tr>'+
          '<td><b>'+esc(label(m))+'</b></td>'+
          '<td>'+money(summary.revenue)+'</td>'+
          '<td class="offline-hidden-col" aria-hidden="true"></td>'+
          '<td class="offline-hidden-col" aria-hidden="true"></td>'+
          '<td>'+money(summary.hpp)+'</td>'+
          '<td><b>'+money(summary.grossProfit)+'</b><div class="hint" style="margin-top:4px">Margin laba kotor '+(summary.revenue?summary.grossProfit/summary.revenue*100:0).toFixed(2)+'%</div></td>'+
          '<td>'+money(summary.outsideHpp)+'</td>'+
          '<td><b>'+money(summary.result)+'</b><div class="hint" style="margin-top:4px">Margin hasil usaha '+(summary.revenue?summary.result/summary.revenue*100:0).toFixed(2)+'%</div></td>'+
          '<td class="offline-hidden-col" aria-hidden="true"></td>'+
          '<td><button class="mini viewbtn" type="button" data-view-month="'+esc(m)+'">👁 Lihat Data</button></td>'+
        '</tr>';
      }
    }

    const v=finance(m);
    if(!v)return '';
    const h=hppForChannel(m);

    if(offline){
      const hppKnown=!!(h&&h.known&&h.measured);
      const modal=hppKnown?Number(h.total):null;
      const gross=modal!==null?Number(v[0])-modal:null;
      const outside=Number(v[3]||0);
      const result=gross!==null?gross-outside:null;
      return '<tr>'+
        '<td><b>'+esc(label(m))+'</b></td>'+
        '<td>'+money(v[0])+'</td>'+
        '<td class="offline-hidden-col" aria-hidden="true"></td>'+
        '<td class="offline-hidden-col" aria-hidden="true"></td>'+
        '<td>'+(modal!==null?money(modal):'—')+'</td>'+
        '<td>'+(gross!==null?'<b>'+money(gross)+'</b>':'—')+'</td>'+
        '<td>'+money(outside)+'</td>'+
        '<td>'+(result!==null?'<b>'+money(result)+'</b>':'—')+'</td>'+
        '<td class="offline-hidden-col" aria-hidden="true"></td>'+
        '<td><button class="mini viewbtn" type="button" data-view-month="'+esc(m)+'">👁 Lihat Data</button></td>'+
      '</tr>';
    }

    const known=!!(h&&h.known);
    const unmatchedSellerRows=isOnlineNewMonth(m)?(sales||[]).filter(x=>String(x.channel||'')==='Online'&&String(x.source||'')==='seller_center'&&monthOfSaleRow(x)===m&&x.uang_bersih==null):[];
    const unmatchedPayoutCount=unmatchedSellerRows.length;
    const unmatchedOrderIds=new Set(unmatchedSellerRows.map(x=>String(x.order_id||'').trim()).filter(Boolean));
    const incomeMonthsByOrder=new Map();
    (sales||[]).filter(x=>String(x.channel||'')==='Online'&&String(x.source||'')==='income_tiktok_pesanan'&&String(x.order_id||'').trim()).forEach(x=>{
      const id=String(x.order_id).trim(),incomeMonth=monthOfSaleRow(x);
      if(!incomeMonthsByOrder.has(id))incomeMonthsByOrder.set(id,new Set());
      if(incomeMonth)incomeMonthsByOrder.get(id).add(incomeMonth);
    });
    const ordersReportedOtherMonth=[...unmatchedOrderIds].filter(id=>[...(incomeMonthsByOrder.get(id)||[])].some(incomeMonth=>incomeMonth!==m)).length;
    const ordersNotFound=[...unmatchedOrderIds].filter(id=>!incomeMonthsByOrder.has(id)).length;
    const productRowsOtherMonth=unmatchedSellerRows.filter(x=>{const id=String(x.order_id||'').trim();return id&&!incomeMonthsByOrder.get(id)?.has(m)&&[...(incomeMonthsByOrder.get(id)||[])].some(incomeMonth=>incomeMonth!==m);}).length;
    const productRowsNotFound=unmatchedSellerRows.filter(x=>!incomeMonthsByOrder.has(String(x.order_id||'').trim())).length;
    const productRowsSameMonth=unmatchedSellerRows.filter(x=>incomeMonthsByOrder.get(String(x.order_id||'').trim())?.has(m)).length;
    const profit=known&&unmatchedPayoutCount===0?Number(v[2])-Number(h.total):null;
    const margin=profit!==null&&Number(v[2])!==0?profit/Number(v[2])*100:0;
    const profitHint=unmatchedPayoutCount
      ?'Profit belum final • '+unmatchedPayoutCount.toLocaleString('id-ID')+' baris produk belum dialokasikan: '+productRowsSameMonth.toLocaleString('id-ID')+' baris ('+[...unmatchedOrderIds].filter(id=>incomeMonthsByOrder.get(id)?.has(m)).length.toLocaleString('id-ID')+' pesanan) ada di laporan bulan yang sama; '+productRowsOtherMonth.toLocaleString('id-ID')+' baris ('+ordersReportedOtherMonth.toLocaleString('id-ID')+' pesanan) ada di laporan bulan lain; '+productRowsNotFound.toLocaleString('id-ID')+' baris ('+ordersNotFound.toLocaleString('id-ID')+' pesanan) belum ditemukan'
      :(profit!==null?'Margin '+margin.toFixed(2)+'%':'HPP belum tersedia');
    return '<tr>'+
      '<td><b>'+esc(label(m))+'</b></td>'+
      '<td>'+money(v[0])+'</td>'+
      '<td>'+money(v[1])+'</td>'+
      '<td><b>'+money(v[2])+'</b></td>'+
      '<td>'+(known?money(h.total):'—')+'</td>'+
      '<td class="online-hidden-col" aria-hidden="true"></td>'+
      '<td class="online-hidden-col" aria-hidden="true"></td>'+
      '<td class="online-hidden-col" aria-hidden="true"></td>'+
      '<td><b>'+(profit!==null?money(profit):'—')+'</b><div class="hint" style="margin-top:4px">'+profitHint+'</div></td>'+
      '<td><button class="mini viewbtn" type="button" data-view-month="'+esc(m)+'">👁 Lihat Data</button></td>'+
    '</tr>';
  }).join('')+(offline ?
    '<tr class="monthly-total-row">'+
      '<td><b>TOTAL JAN–AGS 2026</b></td>'+
      '<td><b>'+money(offlineCombinedLockedSummary().revenue)+'</b></td>'+
      '<td class="offline-hidden-col" aria-hidden="true"></td>'+
      '<td class="offline-hidden-col" aria-hidden="true"></td>'+
      '<td><b>'+money(offlineCombinedLockedSummary().hpp)+'</b></td>'+
      '<td><b>'+money(offlineCombinedLockedSummary().grossProfit)+'</b></td>'+
      '<td><b>'+money(offlineCombinedLockedSummary().outsideHpp)+'</b></td>'+
      '<td><b>'+money(offlineCombinedLockedSummary().result)+'</b></td>'+
      '<td class="offline-hidden-col" aria-hidden="true"></td>'+
      '<td>—</td>'+
    '</tr>' : '');
  if(wrap)wrap.scrollLeft=0;
}

/* =====================================================
   PILIH BULAN
===================================================== */

function renderMonthOptions(){
  const ms=monthsForChannel($('channel').value);
  const monthEl=$('month');
  if(!monthEl)return;
  const current=monthEl.value;
  monthEl.innerHTML=ms.map(m=>'<option value="'+m+'">'+esc(label(m))+'</option>').join('');
  if(current&&ms.includes(current))monthEl.value=current;
  else monthEl.value=ms[ms.length-1]||'';
}


/* =====================================================
   RENDER
===================================================== */
/* =====================================================
   RENDER
===================================================== */

function debtMonthStats(m){
  const monthStart=m+'-01';
  const nextMonth=new Date(Number(m.slice(0,4)),Number(m.slice(5,7)),1);
  const next=nextMonth.getFullYear()+'-'+String(nextMonth.getMonth()+1).padStart(2,'0')+'-01';
  const created=(debtRecords||[]).filter(x=>String(x.tanggal||'')>=monthStart && String(x.tanggal||'')<next);
  const paymentsInMonth=(debtPayments||[]).filter(x=>String(x.tanggal||'')>=monthStart && String(x.tanggal||'')<next);
  let hnew=0,pnew=0,hpaid=0,ppaid=0,hbal=0,pbal=0;
  created.forEach(x=>{if(x.jenis==='Hutang')hnew+=Number(x.nominal_awal||0);else if(x.jenis==='Piutang')pnew+=Number(x.nominal_awal||0);});
  paymentsInMonth.forEach(p=>{
    const rec=(debtRecords||[]).find(x=>Number(x.id)===Number(p.hutang_piutang_id));
    if(rec?.jenis==='Hutang')hpaid+=Number(p.nominal||0);
    if(rec?.jenis==='Piutang')ppaid+=Number(p.nominal||0);
  });
  const activeToMonth=(debtRecords||[]).filter(x=>String(x.tanggal||'')<next);
  activeToMonth.forEach(x=>{
    const paid=(debtPayments||[]).filter(p=>Number(p.hutang_piutang_id)===Number(x.id) && String(p.tanggal||'')<next)
      .reduce((a,p)=>a+Number(p.nominal||0),0);
    const sisa=Math.max(0,Number(x.nominal_awal||0)-paid);
    if(x.jenis==='Hutang')hbal+=sisa;
    if(x.jenis==='Piutang')pbal+=sisa;
  });
  return {hnew,pnew,hpaid,ppaid,hbal,pbal};
}
function renderDebtConnection(m){
  const card=$('debtConnectionCard'); if(!card)return;
  const s=debtMonthStats(m);
  $('debtConnectionTitle').textContent=label(m);
  $('debtNew').textContent=money(s.hnew);
  $('debtPaid').textContent=money(s.hpaid);
  $('debtBalance').textContent=money(s.hbal);
  $('receivableNew').textContent=money(s.pnew);
  $('receivablePaid').textContent=money(s.ppaid);
  $('receivableBalance').textContent=money(s.pbal);
}

function render(){

  updateChannelUI();
  renderCards();

  renderMonthly();
  renderNewOnlineMonthly();
  renderOfflineFinalSummary();
  renderRekapUsaha();
  renderOnlineFinalSummary();
  renderTransactionRecap();
  highlightNegativeRekap();

}


/* =====================================================
   REKAP SEMUA TRANSAKSI
===================================================== */

function trxSourceLabel(x, kind){
  const s=String(x?.source||'').trim();
  const map={
    manual:'Transaksi Baru',
    online_pencairan:'Penerimaan Uang Online',
    online_standard_finance:'Data Lama Online • Keuangan',
    seller_center:'Data Lama Online • Produk Keluar',
    online_batch:'Transaksi Online Baru • Produk Keluar',
    online_standard_product:'Data Lama Online • Produk Keluar'
  };
  if(map[s])return map[s];
  if(kind==='expense')return 'Pengeluaran Utama';
  if(kind==='old')return 'Data Lama Offline';
  return s||'Transaksi';
}

function renderHistoricalExpenseAggregate(){
  const card=document.getElementById('historicalExpenseAggregateCard');
  const countEl=document.getElementById('historicalExpenseCount');
  const totalEl=document.getElementById('historicalExpenseTotal');
  const body=document.getElementById('historicalExpenseRows');
  if(!card||!countEl||!totalEl||!body)return;

  const rows=(expenses||[]).filter(x=>{
    const p=String(x.periode||'').trim();
    return /^20\d{2}-\d{2}\s+s\/d\s+20\d{2}-\d{2}$/i.test(p) &&
      isCashExpense(x) &&
      Number(x.nominal||0)>0;
  }).sort((a,b)=>Number(b.nominal||0)-Number(a.nominal||0));

  const total=rows.reduce((a,x)=>a+Number(x.nominal||0),0);
  countEl.textContent=rows.length.toLocaleString('id-ID');
  totalEl.textContent=money(total);

  body.innerHTML=rows.length ? rows.map(x=>
    '<tr>'+
      '<td>'+FF.esc(x.periode||'-')+'</td>'+
      '<td>'+FF.esc(x.kategori||'-')+'</td>'+
      '<td>'+FF.esc(x.keterangan||'-')+'</td>'+
      '<td>'+FF.esc(x.cara_bayar||'Tunai')+'</td>'+
      '<td><b>'+money(x.nominal)+'</b></td>'+
    '</tr>'
  ).join('') : '<tr><td colspan="5" class="empty">Tidak ada data periode gabungan.</td></tr>';
}

function buildTransactionRecapRows(){
  const rows=[];

  (olds||[]).forEach((x,i)=>{
    const m=String(x.periode||'').slice(0,7);
    if(!FF.isMonth(m) || !isOfflineLegacyHistoricalRow(x))return;
    const qty=Math.round(Number(x.catatan||0));
    const nominal=Math.round(Number(x.nominal ?? x.omzet ?? x.total ?? 0));
    if(nominal<=0 && qty<=0)return;
    rows.push({
      key:'old-'+(x.id??i),period:m,date:m,channel:'Offline',type:'Pemasukan',
      source:'Data Lama Offline',
      detail:[x.jenis,x.keterangan].filter(Boolean).join(' • ')||'Data lama offline',
      qty,nominal
    });
  });

  // Transaksi Offline baru: beberapa produk yang dibeli customer disimpan
  // sebagai beberapa baris penjualan dengan order_id yang sama.
  // Rekap menyatukannya menjadi SATU transaksi agar tidak double count.
  const groupedOffline=new Map();
  FFCore.dedupeOfflineBatchDuplicates(sales||[]).rows.forEach((x,i)=>{
    const m=monthOfSaleRow(x);
    if(!FF.isMonth(m))return;
    const src=String(x.source||'').trim();
    const channel=String(x.channel||'Offline')==='Online'?'Online':'Offline';
    const isHpp=['seller_center','online_batch','online_standard_product'].includes(src);
    const isOnlineFinance=['online_standard_finance','online_pencairan'].includes(src);
    const grossAmount=Number(x.omzet_produk ?? x.order_amount ?? x.total ?? 0);
    const feeAmountRaw=Number(x.biaya_platform||0);
    const netAmount=Number(x.uang_bersih||0);
    // Tampilkan penyesuaian pencairan/iklan yang hanya mengubah kas,
    // walau pemasukan bruto dan potongan pada baris tersebut nol.
    const isSettlementOnly=channel==='Online' &&
      ['income_tiktok_pesanan','online_pencairan'].includes(src) &&
      grossAmount===0 && feeAmountRaw===0 && netAmount!==0;
    const type=isHpp?'Modal/HPP':(isSettlementOnly&&netAmount<0?'Pengeluaran':'Pemasukan');
    let nominal=0;
    if(isHpp){
      const raw=(x.modal_hpp!=null?x.modal_hpp:(x.hpp!=null?x.hpp:(Number(x.qty||0)*Number(x.hpp||0))));
      nominal=Math.round(Number(raw)||0);
    }else if(isSettlementOnly){
      nominal=Math.round(Math.abs(netAmount));
    }else if(isOnlineFinance){
      // Rekap transaksi memisahkan pemasukan bruto dan potongan platform.
      nominal=Math.round(Number(x.omzet_produk ?? x.order_amount ?? x.total ?? x.uang_bersih ?? 0));
    }else{
      nominal=Math.round(Number(x.omzet_produk ?? x.total ?? (Number(x.qty||0)*Number(x.harga||0) ?? 0)));
    }
    const qty=Math.round(Number(x.qty||0));
    if(nominal<=0 && qty<=0)return;

    if(channel==='Offline' && src==='manual' && m>='2026-01' && m<=ONLINE_HISTORICAL_END){
      // Backfilled transaction dates in the locked historical period are audit detail only.
      return;
    }

    if(channel==='Offline' && src==='manual' && String(x.order_id||'').trim()){
      const oid=String(x.order_id).trim();
      if(!groupedOffline.has(oid)){
        groupedOffline.set(oid,{
          key:'offline-order-'+oid,period:m,date:String(x.tanggal||m),
          channel:'Offline',type:'Pemasukan',source:'Transaksi Offline Baru',
          details:[],qty:0,nominal:0
        });
      }
      const g=groupedOffline.get(oid);
      g.qty+=qty;
      g.nominal+=nominal;
      const product=String(x.product_name||x.variation||'Produk').trim();
      if(product&&!g.details.includes(product))g.details.push(product);
      return;
    }

    const product=String(x.product_name||'').trim();
    const variation=String(x.variation||'').trim();
    let detail=product||variation||src||'Transaksi';
    if(product&&variation&&variation!=='Uang Bersih')detail+=' • '+variation;

    rows.push({
      key:'sale-'+(x.id??i),period:m,date:String(x.tanggal||m),
      channel,type,source:trxSourceLabel(x,'sale'),detail,qty,nominal
    });

    // Biaya platform adalah transaksi Pengeluaran tersendiri supaya filter
    // Online • Pengeluaran menampilkan potongan marketplace per baris.
    const financeSource=['online_standard_finance','seller_center','income_tiktok_pesanan','manual'].includes(src);
    const feeAmount=financeSource?Math.round(Number(x.biaya_platform||0)):0;
    if(channel==='Online' && feeAmount!==0){
      rows.push({
        key:'online-fee-'+(x.id??i),period:m,date:String(x.tanggal||m),channel:'Online',
        type:feeAmount>0?'Pengeluaran':'Pemasukan',
        source:feeAmount>0?'Potongan Online Shop':'Koreksi Potongan Online Shop',
        detail:[product||variation||'Transaksi Online',x.order_id?'Order '+x.order_id:''].filter(Boolean).join(' • '),
        qty:0,nominal:Math.abs(feeAmount)
      });
    }

    // Seller Center menyimpan produk/HPP dan alokasi keuangan pada baris yang
    // sama. Buat baris pemasukan bruto terpisah agar kedua sisi bisa diaudit.
    if(channel==='Online' && src==='seller_center' && x.uang_bersih!=null){
      const gross=Math.round(Number(x.order_amount??x.omzet_produk??x.total??0));
      if(gross!==0)rows.push({
        key:'online-revenue-'+(x.id??i),period:m,date:String(x.tanggal||m),channel:'Online',
        type:gross>0?'Pemasukan':'Pengeluaran',
        source:'Pemasukan Online • Seller Center',
        detail:[product||variation||'Transaksi Online',x.order_id?'Order '+x.order_id:''].filter(Boolean).join(' • '),
        qty:0,nominal:Math.abs(gross)
      });
    }
  });

  groupedOffline.forEach(g=>{
    rows.push({
      key:g.key,period:g.period,date:g.date,channel:g.channel,type:g.type,
      source:g.source,
      detail:(g.details.length?g.details.slice(0,5).join(' + '):'Transaksi Offline')+
        (g.details.length>5?' + '+(g.details.length-5)+' produk lain':''),
      qty:g.qty,nominal:Math.round(g.nominal)
    });
  });

  const itemMap=new Map();
  (expenseItems||[]).forEach(it=>{
    const key=String(it.pengeluaran_id);
    if(!itemMap.has(key))itemMap.set(key,[]);
    itemMap.get(key).push(it);
  });

  (expenses||[]).forEach((x,i)=>{
    const m=exactExpenseMonth(x);
    if(!FF.isMonth(m) || !isCashExpense(x))return;
    const nominal=Math.round(Number(x.nominal||0));
    if(nominal<=0)return;
    const items=itemMap.get(String(x.id))||[];
    const itemSummary=items.length
      ? ' • '+items.slice(0,4).map(it=>String(it.nama_item||'Item')).join(', ')+(items.length>4?' …':'')
      : '';
    const online=isOnlineExpense(x);
    rows.push({
      key:'exp-'+(x.id??i),period:m,date:String(x.tanggal||x.periode||m),
      channel:online?'Online':'Offline',type:'Pengeluaran',
      source:online?'Pengeluaran Online':'Pengeluaran Utama',
      detail:[x.kategori,x.keterangan].filter(Boolean).join(' • ')+itemSummary||'Pengeluaran',
      qty:0,nominal
    });
  });

  return rows;
}
function renderTransactionRecap(){
  const monthEl=document.getElementById('trxMonth');
  const channelEl=document.getElementById('trxChannel');
  const typeEl=document.getElementById('trxType');
  const body=document.getElementById('transactionRecapRows');
  if(!monthEl||!channelEl||!typeEl||!body)return;

  const ms=months().sort().reverse();
  const selected=monthEl.value;
  monthEl.innerHTML='<option value="Semua">Semua Bulan</option>'+ms.map(m=>'<option value="'+m+'">'+FF.esc(label(m))+'</option>').join('');
  if(selected && (selected==='Semua'||ms.includes(selected)))monthEl.value=selected;
  else monthEl.value=ms[0]||'Semua';

  const month=monthEl.value;
  const channel=channelEl.value;
  const type=typeEl.value;
  const rows=buildTransactionRecapRows()
    .filter(x=>(month==='Semua'||x.period===month)&&(channel==='Semua'||x.channel===channel)&&(type==='Semua'||x.type===type))
    .sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(a.channel).localeCompare(String(b.channel))||String(a.type).localeCompare(String(b.type))||String(a.detail).localeCompare(String(b.detail)));

  const income=rows.filter(x=>x.type==='Pemasukan').reduce((a,x)=>a+x.nominal,0);
  const expense=rows.filter(x=>x.type==='Pengeluaran').reduce((a,x)=>a+x.nominal,0);
  const hpp=rows.filter(x=>x.type==='Modal/HPP').reduce((a,x)=>a+x.nominal,0);
  const net=income-expense;

  const set=(id,v)=>{const el=document.getElementById(id);if(el)el.textContent=money(v);};
  set('trxIncome',income);set('trxExpense',expense);set('trxHpp',hpp);set('trxNet',net);

  const badge=document.getElementById('transactionRecapCount');
  if(badge)badge.textContent=rows.length.toLocaleString('id-ID')+' transaksi';

  if(!rows.length){
    body.innerHTML='<tr><td colspan="7" class="empty">Tidak ada transaksi sesuai filter.</td></tr>';
    return;
  }

  body.innerHTML=rows.map(x=>{
    const isNeg=x.type==='Pengeluaran';
    const isHpp=x.type==='Modal/HPP';
    const c=isNeg?'#b42318':(isHpp?'#7a5c00':'#087443');
    return '<tr>'+
      '<td><b>'+FF.esc(x.date||x.period)+'</b><div class="hint">'+FF.esc(label(x.period))+'</div></td>'+
      '<td>'+FF.esc(x.channel)+'</td>'+
      '<td><b style="color:'+c+'">'+FF.esc(x.type)+'</b></td>'+
      '<td>'+FF.esc(x.source)+'</td>'+
      '<td>'+FF.esc(x.detail)+'</td>'+
      '<td>'+((Number(x.qty)||0)>0?Number(x.qty).toLocaleString('id-ID'):'—')+'</td>'+
      '<td><b style="color:'+c+'">'+money(x.nominal)+'</b></td>'+
      '</tr>';
  }).join('');
}

function bindOfflineJanuaryDetailButtons(){
  const productBtn=$('viewRekapProdukJanuary');
  const expenseBtn=$('viewPengeluaranJanuary');
  const productCard=$('rekapProdukJanuaryDetail');
  const expenseCard=$('rekapPengeluaranJanuaryDetail');

  if(productBtn&&productCard)productBtn.onclick=()=>{
    const open=productCard.style.display!=='none';
    if(open){
      productCard.style.display='none';
      productBtn.textContent='👁 Lihat Rekap Produk Januari';
      return;
    }
    const rows=(olds||[]).filter(x=>
      String(x.periode||'').slice(0,7)==='2026-01' &&
      isOfflineLegacyHistoricalRow(x)
    );
    const total=rows.reduce((a,x)=>a+Math.round(Number(x.nominal||0)),0);
    $('janProductDetailTotal').textContent=money(total);
    $('janProductDetailRows').innerHTML=rows.length?rows.map(x=>{
      const qty=Math.max(0,Number(x.catatan||0));
      const unit=ffOfflineHppUnitForMonth(x.jenis,'2026-01');
      return '<tr><td>'+esc(x.jenis||'-')+'</td><td>'+esc(x.keterangan||'-')+'</td><td>'+qty.toLocaleString('id-ID')+'</td><td><b>'+money(x.nominal)+'</b></td><td>'+(unit===null?'—':money(qty*unit))+'</td></tr>';
    }).join(''):'<tr><td colspan="5" class="empty">Belum ada rincian produk Januari.</td></tr>';
    productCard.style.display='block';
    productBtn.textContent='▲ Tutup Rekap Produk Januari';
    productCard.scrollIntoView({behavior:'smooth',block:'start'});
  };

  if(expenseBtn&&expenseCard)expenseBtn.onclick=()=>{
    const open=expenseCard.style.display!=='none';
    if(open){
      expenseCard.style.display='none';
      expenseBtn.textContent='👁 Lihat Pengeluaran Januari';
      return;
    }
    const rows=(expenses||[]).filter(x=>
      String(x.periode||'').trim()==='2026-01' && isCashExpense(x)
    ).sort((a,b)=>
      String(a.tanggal||'').localeCompare(String(b.tanggal||'')) ||
      String(a.kategori||'').localeCompare(String(b.kategori||''))
    );
    const total=rows.reduce((a,x)=>a+Math.round(Number(x.nominal||0)),0);
    $('janExpenseDetailTotal').textContent=money(total);
    $('janExpenseDetailRows').innerHTML=rows.length?rows.map(x=>
      '<tr><td>'+esc(x.tanggal||x.periode||'-')+'</td><td>'+esc(x.kategori||'-')+'</td><td>'+esc(x.keterangan||'-')+'</td><td>'+esc(x.cara_bayar||'Tunai')+'</td><td><b>'+money(x.nominal)+'</b></td></tr>'
    ).join(''):'<tr><td colspan="5" class="empty">Belum ada pengeluaran kas Januari.</td></tr>';
    expenseCard.style.display='block';
    expenseBtn.textContent='▲ Tutup Pengeluaran Januari';
    expenseCard.scrollIntoView({behavior:'smooth',block:'start'});
  };
}

function bindMonthlyViewButtons(){
  if(window.__REKAP_MONTH_VIEW_BOUND)return;
  window.__REKAP_MONTH_VIEW_BOUND=true;
  const closeBtn=document.getElementById('closeOnlineConnection');
  if(closeBtn)closeBtn.onclick=()=>{const card=document.getElementById('onlineConnectionCard');if(card)card.style.display='none';};
  document.addEventListener('click',function(e){
    const btn=e.target?.closest?.('[data-view-month]');
    if(!btn)return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const m=String(btn.getAttribute('data-view-month')||'').trim();
    if(!m)return;
    if(typeof window.viewOnlineMonth==='function'){
      window.viewOnlineMonth(m);
    }else{
      console.error('viewOnlineMonth belum tersedia');
    }
  },true);
}

function bindTransactionRecap(){
  const monthEl=document.getElementById('trxMonth');
  const channelEl=document.getElementById('trxChannel');
  const typeEl=document.getElementById('trxType');
  const reload=document.getElementById('trxReload');
  if(monthEl)monthEl.onchange=renderTransactionRecap;
  if(channelEl)channelEl.onchange=renderTransactionRecap;
  if(typeEl)typeEl.onchange=renderTransactionRecap;
  if(reload)reload.onclick=async()=>{await init();renderTransactionRecap();};
}


/* =====================================================
   EXPORT REKAP BISNIS
===================================================== */

const REKAP_EXPORT_TABLES = [
  ['monthlyTable','Rekap Bulanan'],
  ['rekapUsahaMonthlyTable','Hasil Usaha Bulanan'],
  ['rekapUsahaCategoryTable','Pengeluaran Kategori'],
  ['rekapUsahaClassificationTable','Klasifikasi Beban'],
  ['rekapUsahaTopProductTable','Top Produk'],
  ['rekapUsahaTopCustomerTable','Top Konsumen'],
  ['transactionRecapTable','Semua Transaksi'],
  ['historicalExpenseTable','Pengeluaran Historis']
];

function exportStamp(){
  const d=new Date();
  const pad=n=>String(n).padStart(2,'0');
  return d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'_'+pad(d.getHours())+pad(d.getMinutes());
}

function exportSafeName(v){
  return String(v||'Rekap_Bisnis').replace(/[^a-zA-Z0-9_-]+/g,'_').replace(/^_+|_+$/g,'')||'Rekap_Bisnis';
}

function exportCurrentFilter(){
  const channel=String(document.getElementById('channel')?.value||'Online');
  const month=String(document.getElementById('month')?.value||'Semua');
  return {channel,month};
}

function exportSummaryRows(){
  const filter=exportCurrentFilter();
  const pick=id=>String(document.getElementById(id)?.textContent||'').trim();
  return [
    ['Laporan','Rekap Bisnis Familia Food'],
    ['Channel',filter.channel],
    ['Periode',filter.month==='Semua'?'Semua Bulan':label(filter.month)],
    ['Pemasukan',pick('rev')],
    ['Potongan / Beban',pick('out')],
    ['Uang Bersih',pick('net')],
    ['Modal / HPP',pick('hpp')],
    ['Profit',pick('profit')],
    ['Margin',pick('margin')],
    ['Dibuat',new Date().toLocaleString('id-ID')]
  ];
}

function exportTableName(raw){
  return String(raw||'Sheet').replace(/[\\/?*\[\]:]/g,' ').slice(0,31).trim()||'Sheet';
}

function bindExportButtons(){
  if(window.__REKAP_EXPORT_BOUND)return;
  window.__REKAP_EXPORT_BOUND=true;

  const excel=document.getElementById('exportExcel');
  const pdf=document.getElementById('exportPdf');

  if(excel)excel.addEventListener('click',exportRekapExcel);
  if(pdf)pdf.addEventListener('click',exportRekapPdf);
}

function exportRekapExcel(){
  try{
    if(!window.XLSX){
      throw new Error('Library Excel belum termuat. Pastikan perangkat terhubung ke internet lalu muat ulang halaman.');
    }

    const filter=exportCurrentFilter();
    const wb=XLSX.utils.book_new();

    const summary=XLSX.utils.aoa_to_sheet(exportSummaryRows());
    summary['!cols']=[{wch:26},{wch:32}];
    XLSX.utils.book_append_sheet(wb,summary,'Ringkasan');

    const used=new Set(['Ringkasan']);
    REKAP_EXPORT_TABLES.forEach(([id,title])=>{
      const table=document.getElementById(id);
      if(!table)return;
      const rows=table.querySelectorAll('thead tr,tbody tr');
      if(!rows.length)return;
      const ws=XLSX.utils.table_to_sheet(table,{raw:false});
      const base=exportTableName(title);
      let name=base, n=2;
      while(used.has(name)){name=exportTableName(base+' '+n++);}
      used.add(name);
      XLSX.utils.book_append_sheet(wb,ws,name);
    });

    const file='Rekap_Bisnis_Familia_Food_'+exportSafeName(filter.channel)+'_'+exportStamp()+'.xlsx';
    XLSX.writeFile(wb,file);
  }catch(e){
    console.error('Export Excel gagal:',e);
    alert('Export Excel gagal: '+(e?.message||String(e)));
  }
}

function exportPdfTables(doc){
  let y=38;
  const pageWidth=doc.internal.pageSize.getWidth();

  REKAP_EXPORT_TABLES.forEach(([id,title])=>{
    const table=document.getElementById(id);
    if(!table)return;
    const bodyRows=table.querySelectorAll('tbody tr');
    if(!bodyRows.length)return;

    if(y>188){
      doc.addPage();
      y=18;
    }
    doc.setFontSize(11);
    doc.setFont(undefined,'bold');
    doc.text(title,14,y);
    y+=5;

    doc.autoTable({
      html:table,
      startY:y,
      margin:{left:10,right:10},
      theme:'grid',
      styles:{fontSize:7,cellPadding:2,overflow:'linebreak'},
      headStyles:{fillColor:[8,116,67],textColor:255,fontStyle:'bold'},
      bodyStyles:{textColor:[38,53,45]},
      alternateRowStyles:{fillColor:[247,251,248]},
      tableWidth:'auto'
    });

    y=(doc.lastAutoTable?.finalY||y+10)+9;
    if(y>190){
      doc.addPage();
      y=18;
    }
  });
}

function exportRekapPdf(){
  try{
    const jspdf=window.jspdf;
    if(!jspdf?.jsPDF){
      throw new Error('Library PDF belum termuat. Pastikan perangkat terhubung ke internet lalu muat ulang halaman.');
    }
    if(typeof jspdf.jsPDF.API?.autoTable!=='function'){
      throw new Error('Modul tabel PDF belum termuat. Muat ulang halaman lalu coba lagi.');
    }

    const filter=exportCurrentFilter();
    const doc=new jspdf.jsPDF({orientation:'landscape',unit:'mm',format:'a4'});

    doc.setFontSize(18);
    doc.setFont(undefined,'bold');
    doc.text('Rekap Bisnis Familia Food',14,16);
    doc.setFontSize(10);
    doc.setFont(undefined,'normal');
    doc.text('Channel: '+filter.channel+' • Periode: '+(filter.month==='Semua'?'Semua Bulan':label(filter.month)),14,23);
    doc.text('Dibuat: '+new Date().toLocaleString('id-ID'),14,29);

    const summaryBody=exportSummaryRows().slice(3,9);
    doc.autoTable({
      startY:34,
      head:[['Ringkasan','Nilai']],
      body:summaryBody,
      margin:{left:14,right:14},
      theme:'grid',
      styles:{fontSize:8,cellPadding:2},
      headStyles:{fillColor:[8,116,67],textColor:255,fontStyle:'bold'},
      columnStyles:{0:{cellWidth:48},1:{cellWidth:75}}
    });

    exportPdfTables(doc);

    const file='Rekap_Bisnis_Familia_Food_'+exportSafeName(filter.channel)+'_'+exportStamp()+'.pdf';
    doc.save(file);
  }catch(e){
    console.error('Export PDF gagal:',e);
    alert('Export PDF gagal: '+(e?.message||String(e)));
  }
}

/* =====================================================
   EVENT + STARTUP
===================================================== */

function showRuntimeError(e){
  console.error('Rekap runtime error:',e);
  const msg = e?.message || String(e || 'Kesalahan tidak diketahui');
  const box=document.getElementById('onlineConnectionBody');
  if(box){
    box.innerHTML='<div class="notice" style="background:#fff4f2;border-color:#f3c2bc;color:#9f1239"><b>Rekap gagal dijalankan.</b><br>'+FF.esc(msg)+'</div>';
  }
  const tb=document.getElementById('monthly');
  if(tb){
    tb.innerHTML='<tr><td colspan="6" class="empty error"><b>Gagal menjalankan Rekap:</b><br>'+FF.esc(msg)+'</td></tr>';
  }
}

async function bootRekap(){
  try{
    const monthEl = $('month');
    const channelEl = $('channel');
    const reloadEl = $('reload');

    if(monthEl) monthEl.onchange = render;
    if(channelEl) channelEl.onchange = ()=>{
      renderMonthOptions();
      render();
    };
    if(reloadEl) reloadEl.onclick = init;

    await init();
  }catch(e){
    showRuntimeError(e);
  }
}

window.addEventListener('error',e=>{
  if(e?.error) showRuntimeError(e.error);
});

window.addEventListener('unhandledrejection',e=>{
  showRuntimeError(e?.reason || 'Promise gagal');
});


/* =====================================================
   INIT
===================================================== */

async function loadTableList(jobs){
  const results = await Promise.all(
    jobs.map(async ([table,key]) => {
      try{
        return {key, rows:await fetchAllSafe(table)};
      }catch(e){
        console.error('Gagal membaca '+table,e);
        return {key, rows:[], error:e?.message||String(e)};
      }
    })
  );

  for(const r of results){
    if(r.key==='sales') sales=r.rows.filter(x=>!isExcludedUnverifiedJanOnlineSummary(x));
    if(r.key==='olds') olds=r.rows;
    if(r.key==='expenses') expenses=r.rows;
    if(r.key==='expenseItems') expenseItems=r.rows;
    if(r.key==='products') products=r.rows;
    if(r.key==='hpps') hpps=r.rows;
    if(r.key==='purchases') purchases=r.rows;
    if(r.key==='returns') returns=r.rows;
    if(r.key==='debtRecords') debtRecords=r.rows;
    if(r.key==='debtPayments') debtPayments=r.rows;
    if(r.key==='pelangganLinks') pelangganLinks=r.rows;
    if(r.key==='pelanggan') pelanggan=r.rows;
    if(r.key==='components') salesComponents=r.rows;
  }
  return results;
}

let initSerial=0;

async function init(){

  const serial=++initSerial;
  $('monthly').innerHTML = `
    <tr>
      <td colspan="6" class="empty">Memuat data Rekap...</td>
    </tr>
  `;

  // DATA INTI: tampilkan Rekap secepat mungkin.
  // Tabel tambahan tidak boleh menahan dropdown bulan/reports.
  const coreJobs = [
    ['penjualan', 'sales'],
    ['data_lama', 'olds'],
    ['pengeluaran', 'expenses'],
    ['produk', 'products'],
    ['hpp', 'hpps']
  ];

  const coreResults = await loadTableList(coreJobs);

  if(serial!==initSerial)return;

  if(!['Offline','Online'].includes($('channel').value)){
    $('channel').value='Online';
  }

  renderMonthOptions();
  bindMonthlyViewButtons();
  bindOfflineJanuaryDetailButtons();
  bindTransactionRecap();
  bindExportButtons();
  render();
  renderHistoricalExpenseAggregate();

  const coreFailed=coreResults.filter(x=>x.error);
  if(coreFailed.length){
    $('noticeText').innerHTML += '<br><b style="color:#b42318">Catatan:</b> beberapa data inti belum terbaca: '+coreFailed.map(x=>FF.esc(x.key)).join(', ')+'.';
  }

  // DATA TAMBAHAN: dimuat setelah tampilan utama sudah hidup.
  const extraJobs = [
    ['pengeluaran_item', 'expenseItems'],
    ['ff_pembelian', 'purchases'],
    ['ff_retur_penjualan', 'returns'],
    ['ff_penjualan_pelanggan', 'pelangganLinks'],
    ['ff_pelanggan', 'pelanggan'],
    ['penjualan_komponen', 'components']
  ];
  const extraResults = await loadTableList(extraJobs);

  if(serial!==initSerial)return;

  // Extras may introduce a month that was not present in sales/data_lama.
  renderMonthOptions();
  bindOfflineJanuaryDetailButtons();
  render();
  renderHistoricalExpenseAggregate();

  const failed=[...coreResults,...extraResults].filter(x=>x.error);
  if(failed.length){
    const note='Data belum terbaca: '+failed.map(x=>FF.esc(x.key)).join(', ')+'.';
    $('noticeText').innerHTML += '<br><b style="color:#b42318">Catatan:</b> '+note+' Klik <b>↻ Muat Ulang</b> untuk mencoba lagi.';
  }
}


/* =====================================================
   START
===================================================== */

function startRekap(){
  window.__REKAP_JS_READY=true;
  bootRekap();
}

if(document.readyState==='loading'){
  document.addEventListener('DOMContentLoaded',startRekap,{once:true});
}else{
  startRekap();
}
