import {ALL_PREFIXES, AppConfig, BarProfile, DEFAULT_BAR_PROFILES} from '../types/recon';

const PREFIX_REGEX = new RegExp(`Tije(\\d{4})(\\d{2})(\\d{2})\\d{2}(${ALL_PREFIXES.join('|')})`, 'i');
const FALLBACK_PREF_REGEX = new RegExp(`(${ALL_PREFIXES.join('|')})`, 'i');
const REPORT_TZ_OFFSET_HOURS = 7;

const BULAN_ID: Record<string, number> = {
  jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4,
  mei: 5, may: 5, jun: 6, juni: 6, jul: 7, juli: 7, agu: 8, agt: 8, agustus: 8,
  aug: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, oct: 10,
  nov: 11, november: 11, des: 12, desember: 12, dec: 12,
};

export function fmtRp(n: number | undefined | null): string {
  return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
}

export function fmtRpBar(n: number | undefined | null): string {
  return 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID') + ',-';
}

export function fmtNum(n: number | undefined | null): string {
  return Math.round(Number(n) || 0).toLocaleString('id-ID');
}

export function getMdrRate(sof: string, appConfig: AppConfig): number {
  const key = String(sof || '').toUpperCase().trim();
  if (appConfig.mdrRates[key] !== undefined) return Number(appConfig.mdrRates[key]) || 0;
  const custom = appConfig.customSofs.find(c => c.name === key);
  return custom ? Number(custom.mdrRate) || 0 : 0;
}

export function getBarProfile(sof: string, appConfig: AppConfig): BarProfile {
  const key = String(sof || '').toUpperCase().trim();
  if (appConfig.barProfiles[key]) return appConfig.barProfiles[key];
  if (DEFAULT_BAR_PROFILES[key]) return DEFAULT_BAR_PROFILES[key];
  return {
    companyName: `PT Partner ${key}`,
    brandLabel: `CHANNEL PEMBAYARAN “${key}”`,
    pksTj: 'HK.05.00/____/PT.TJ/____/2026',
    pksPartner: '-',
    partnerSignerName: 'Nama Pejabat Partner',
    partnerSignerTitle: 'Jabatan Partner',
    tjSignerName: 'Muhammad Pandito Pratama',
    tjSignerTitle: 'Kepala Divisi Penjualan',
  };
}

export function calcMdr(gross: number, sof: string, appConfig: AppConfig): number {
  const rate = getMdrRate(sof, appConfig);
  return Math.round(gross * (rate / 100));
}

export function terbilangAngka(nInput: number): string {
  const n = Math.floor(Math.abs(Number(nInput) || 0));
  if (n === 0) return 'nol';
  const satuan = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  function konversi(x: number): string {
    if (x < 12) return satuan[x];
    if (x < 20) return konversi(x - 10) + ' belas';
    if (x < 100) return konversi(Math.floor(x / 10)) + ' puluh' + (x % 10 !== 0 ? ' ' + konversi(x % 10) : '');
    if (x < 200) return 'seratus' + (x - 100 !== 0 ? ' ' + konversi(x - 100) : '');
    if (x < 1000) return konversi(Math.floor(x / 100)) + ' ratus' + (x % 100 !== 0 ? ' ' + konversi(x % 100) : '');
    if (x < 2000) return 'seribu' + (x - 1000 !== 0 ? ' ' + konversi(x - 1000) : '');
    if (x < 1000000) return konversi(Math.floor(x / 1000)) + ' ribu' + (x % 1000 !== 0 ? ' ' + konversi(x % 1000) : '');
    if (x < 1000000000) return konversi(Math.floor(x / 1000000)) + ' juta' + (x % 1000000 !== 0 ? ' ' + konversi(x % 1000000) : '');
    if (x < 1000000000000) return konversi(Math.floor(x / 1000000000)) + ' milyar' + (x % 1000000000 !== 0 ? ' ' + konversi(x % 1000000000) : '');
    return konversi(Math.floor(x / 1000000000000)) + ' triliun' + (x % 1000000000000 !== 0 ? ' ' + konversi(x % 1000000000000) : '');
  }
  return konversi(n).replace(/\s+/g, ' ').trim();
}

export function capitalizeWords(str: string): string {
  return str.replace(/\b\w/g, l => l.toUpperCase());
}

export function formatTanggalBarTerbilang(isoDateStr: string): string {
  const dt = isoDateStr ? new Date(isoDateStr + 'T00:00:00') : new Date();
  const hariArr = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const bulanArr = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  const hari = hariArr[dt.getDay()];
  const tgl = dt.getDate();
  const bln = bulanArr[dt.getMonth()];
  const thn = dt.getFullYear();
  const dd = String(tgl).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const tglKata = capitalizeWords(terbilangAngka(tgl));
  const thnKata = capitalizeWords(terbilangAngka(thn));
  return `Pada hari ini ${hari} tanggal ${tglKata} Bulan ${bln} tahun ${thnKata} (${dd}-${mm}-${thn})`;
}

export function cleanNumber(val: unknown): number {
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  if (val === null || val === undefined) return 0;
  let s = String(val).trim();
  if (!s) return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/Rp\.?|IDR/gi, '').replace(/\s/g, '');
  if (/^-/.test(s) || /-$/.test(s)) neg = true;
  s = s.replace(/[^0-9.,]/g, '');
  if (!s) return 0;

  const dots = (s.match(/\./g) || []).length;
  const commas = (s.match(/,/g) || []).length;
  let decSep = '';
  if (dots && commas) {
    decSep = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
  } else if (commas) {
    if (commas === 1) decSep = /^\d{1,3},\d{3}$/.test(s) && !/^0,/.test(s) ? '' : ',';
  } else if (dots) {
    if (dots === 1) decSep = /^\d{1,3}\.\d{3}$/.test(s) && !/^0\./.test(s) ? '' : '.';
  }
  let intPart = s;
  let decPart = '';
  if (decSep) {
    const idx = s.lastIndexOf(decSep);
    intPart = s.slice(0, idx);
    decPart = s.slice(idx + 1);
  }
  intPart = intPart.replace(/[.,]/g, '');
  decPart = decPart.replace(/[.,]/g, '');
  const n = parseFloat((intPart || '0') + (decPart ? '.' + decPart : ''));
  if (!isFinite(n)) return 0;
  return neg ? -n : n;
}

export function extractInvInfo(inv: string): {invDate: string; prefix: string} {
  const s = String(inv || '').trim();
  const m = s.match(PREFIX_REGEX);
  if (m) {
    return {invDate: `${m[1]}-${m[2]}-${m[3]}`, prefix: m[4].toUpperCase()};
  }
  const fb = s.match(FALLBACK_PREF_REGEX);
  return {invDate: '', prefix: fb ? fb[1].toUpperCase() : ''};
}

function toIsoYMD(y: number | string, m: number | string, d: number | string): string {
  const yn = Number(y);
  const mn = Number(m);
  const dn = Number(d);
  if (!(yn >= 1990 && yn <= 2100) || !(mn >= 1 && mn <= 12) || !(dn >= 1 && dn <= 31)) return '';
  const dt = new Date(Date.UTC(yn, mn - 1, dn));
  if (dt.getUTCFullYear() !== yn || dt.getUTCMonth() !== mn - 1 || dt.getUTCDate() !== dn) return '';
  return `${yn}-${String(mn).padStart(2, '0')}-${String(dn).padStart(2, '0')}`;
}

export function parseDateStr(raw: unknown, fallbackDate = ''): string {
  const fb = fallbackDate || '';
  if (raw === null || raw === undefined || raw === '') return fb;

  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return fb;
    return toIsoYMD(raw.getFullYear(), raw.getMonth() + 1, raw.getDate()) || fb;
  }

  const s = String(raw).trim();
  if (!s) return fb;

  if (typeof raw === 'number' || /^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n >= 20000 && n <= 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
      return toIsoYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()) || fb;
    }
    const c8 = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (c8) return toIsoYMD(c8[1], c8[2], c8[3]) || fb;
    return fb;
  }

  const isoTz = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|UTC|[+-]\d{2}:?\d{2})$/i);
  if (isoTz) {
    let off = isoTz[3].toUpperCase();
    if (off === 'UTC') off = 'Z';
    if (off !== 'Z' && off.indexOf(':') === -1) off = off.slice(0, 3) + ':' + off.slice(3);
    const ms = Date.parse(`${isoTz[1]}T${isoTz[2]}${off}`);
    if (!isNaN(ms)) {
      const w = new Date(ms + REPORT_TZ_OFFSET_HOURS * 3600000);
      return toIsoYMD(w.getUTCFullYear(), w.getUTCMonth() + 1, w.getUTCDate()) || fb;
    }
  }

  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return toIsoYMD(m[1], m[2], m[3]) || fb;

  m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/);
  if (m) return toIsoYMD(m[3], m[2], m[1]) || fb;

  m = s.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})/);
  if (m) return toIsoYMD(m[1], m[2], m[3]) || fb;

  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]+)\.?[\s-,]+(\d{4})/);
  if (m && BULAN_ID[m[2].toLowerCase()]) return toIsoYMD(m[3], BULAN_ID[m[2].toLowerCase()], m[1]) || fb;

  m = s.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && BULAN_ID[m[1].toLowerCase()]) return toIsoYMD(m[3], BULAN_ID[m[1].toLowerCase()], m[2]) || fb;

  const dt = new Date(s);
  if (!isNaN(dt.getTime())) return toIsoYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()) || fb;
  return fb;
}

export function getDatesBetween(startStr: string, endStr: string): string[] {
  const out: string[] = [];
  const cur = new Date(startStr + 'T00:00:00');
  const end = new Date(endStr + 'T00:00:00');
  if (isNaN(cur.getTime()) || isNaN(end.getTime())) return out;
  while (cur <= end) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

export function escHtml(v: unknown): string {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
