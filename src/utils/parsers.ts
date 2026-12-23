import * as XLSX from 'xlsx';
import {
  ALL_PREFIXES,
  AppConfig,
  CustomSofDef,
  FileScanLog,
  ImportReport,
  RawRekKoran,
  RawTransaction,
  SUBSIDI_PREFIXES,
  TjSupportRecord,
} from '../types/recon';
import {cleanNumber, extractInvInfo, parseDateStr} from './formatters';

const IMPORT_DETAIL_CAP = 5000;

export function createEmptyImportReport(): ImportReport {
  return {
    skipCounts: new Map(),
    skipDetails: [],
    dups: [],
    dupSame: 0,
    dupDiff: 0,
    assumedGroups: new Map(),
    assumed: [],
    assumedCount: 0,
    tjSupportCount: 0,
    tjSupportBreakdown: {},
  };
}

function logSkip(
  report: ImportReport,
  file: string,
  reason: string,
  info: {invoice?: string; sof?: string; amount?: number}
) {
  const amount = Number(info.amount) || 0;
  const k = `${file}||${reason}`;
  const cur = report.skipCounts.get(k) || {File: file, Alasan: reason, Jumlah_Baris: 0, Nominal: 0};
  cur.Jumlah_Baris += 1;
  cur.Nominal += amount;
  report.skipCounts.set(k, cur);
  if (report.skipDetails.length < IMPORT_DETAIL_CAP) {
    report.skipDetails.push({
      File: file,
      Alasan: reason,
      Invoice: info.invoice || '',
      SOF: info.sof || '',
      Nominal: amount,
    });
  }
}

function logAssumedPrefix(
  report: ImportReport,
  file: string,
  invoice: string,
  sof: string,
  amount: number,
  assumedAs: string
) {
  report.assumedCount += 1;
  const k = `${file}||${assumedAs}`;
  const cur = report.assumedGroups.get(k) || {
    File: file,
    Diasumsikan_Sebagai: assumedAs,
    Jumlah_Baris: 0,
    Nominal: 0,
  };
  cur.Jumlah_Baris += 1;
  cur.Nominal += Number(amount) || 0;
  report.assumedGroups.set(k, cur);
  if (report.assumed.length < IMPORT_DETAIL_CAP) {
    report.assumed.push({
      File: file,
      Invoice: invoice,
      SOF: sof,
      Nominal: Number(amount) || 0,
      Diasumsikan_Sebagai: assumedAs,
    });
  }
}

function pickPrefix(
  report: ImportReport,
  info: {invDate: string; prefix: string},
  colPref: string,
  fallback: string,
  ctx: {file: string; invoice: string; sof: string; amount: number}
): string {
  let prefix = colPref || info.prefix;
  if (!prefix) {
    prefix = fallback;
    logAssumedPrefix(
      report,
      ctx.file,
      ctx.invoice,
      ctx.sof,
      ctx.amount,
      `${fallback} (prefix tidak ditemukan di nomor invoice)`
    );
  } else if (!(ALL_PREFIXES as readonly string[]).includes(prefix)) {
    logAssumedPrefix(
      report,
      ctx.file,
      ctx.invoice,
      ctx.sof,
      ctx.amount,
      `${prefix} (di luar daftar prefix, dihitung Non-Subsidi)`
    );
  }
  return prefix;
}

function addTxToMap(txMap: Map<string, RawTransaction>, report: ImportReport, p: RawTransaction) {
  const k = `${p.source_type}|${p.sof}|${p.invoice_no}|${p.status}`;
  const prev = txMap.get(k);
  if (prev) {
    const same = Math.abs((prev.gross_amount || 0) - (p.gross_amount || 0)) < 0.01;
    if (same) report.dupSame += 1;
    else report.dupDiff += 1;
    if (report.dups.length < IMPORT_DETAIL_CAP) {
      report.dups.push({
        Jenis: same
          ? 'Duplikat identik (baris kedua diabaikan)'
          : 'Nominal berbeda (baris terakhir dipakai, CEK MANUAL)',
        Sumber: p.source_type,
        SOF: p.sof,
        Invoice: p.invoice_no,
        Status: p.status,
        Nominal_Sebelumnya: prev.gross_amount,
        Nominal_Baru: p.gross_amount,
        File_Sebelumnya: prev.raw_file,
        File_Baru: p.raw_file,
      });
    }
    if (same) return;
  }
  txMap.set(k, p);
}

function filterAllowedSof(
  list: RawTransaction[],
  allowed: Set<string>,
  file: string,
  report: ImportReport
): RawTransaction[] {
  return list.filter(p => {
    if (allowed.has(p.sof)) return true;
    logSkip(report, file, `SOF "${p.sof}" tidak terdaftar (bukan GOPAY/BLU/KREDIVO/SOF custom)`, {
      invoice: p.invoice_no,
      sof: p.sof,
      amount: p.gross_amount,
    });
    return false;
  });
}

export function parseDelimitedText(text: string, forcedSep: string | null = null): Record<string, string>[] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const lines = cleanText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter(l => l.trim() !== '');
  if (!lines.length) return [];

  let startIdx = 0;
  let sep = forcedSep;
  if (lines[0].toLowerCase().startsWith('sep=') && lines[0].length <= 8) {
    sep = lines[0].split('=')[1].trim();
    startIdx = 1;
  }
  if (!sep) {
    const h = lines[startIdx] || '';
    const cComma = (h.match(/,/g) || []).length;
    const cSemi = (h.match(/;/g) || []).length;
    const cPipe = (h.match(/\|/g) || []).length;
    const cTab = (h.match(/\t/g) || []).length;
    sep = ',';
    if (cPipe > cComma && cPipe >= cSemi) sep = '|';
    else if (cSemi > cComma) sep = ';';
    else if (cTab > cComma) sep = '\t';
  }

  function splitLine(line: string): string[] {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  const headers = splitLine(lines[startIdx]).map(h =>
    h.replace(/^\uFEFF/, '').replace(/^"|"$/g, '').trim()
  );
  const rows: Record<string, string>[] = [];
  for (let i = startIdx + 1; i < lines.length; i++) {
    const vals = splitLine(lines[i]);
    if (vals.length === 1 && vals[0] === '') continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] !== undefined ? vals[idx] : '';
    });
    rows.push(obj);
  }
  return rows;
}

function getColCI(row: Record<string, unknown>, candidates: string[]): unknown {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const target = cand.toLowerCase().trim();
    const found = keys.find(
      k =>
        k
          .replace(/^\uFEFF/, '')
          .toLowerCase()
          .trim() === target
    );
    if (found !== undefined) return row[found];
  }
  return undefined;
}

function normalizeSof(raw: unknown): string {
  const s = String(raw ?? '')
    .replace(/^['"]+|['"]+$/g, '')
    .toUpperCase()
    .trim();
  if (!s) return '';
  if (s === 'GO-PAY' || s === 'GO PAY' || s === 'GOPAY') return 'GOPAY';
  if (s === 'BLU BY BCA DIGITAL' || s === 'BCA DIGITAL' || s === 'BLU BCA') return 'BLU';
  return s;
}

function splitColAliases(spec: string | undefined): string[] {
  const raw = String(spec || '').trim();
  if (!raw) return [];
  const out = new Set<string>([raw]);
  for (const part of raw.split(/[,/|]/)) {
    const t = part.trim();
    if (t) out.add(t);
  }
  return Array.from(out);
}

function matchCustomSofForFile(
  customSofs: CustomSofDef[],
  lowFileName: string,
  headersLower: string[],
  extType: 'csv' | 'xlsx' | 'txt'
): CustomSofDef | undefined {
  const headerSet = new Set(headersLower);
  const candidates = customSofs.filter(c =>
    extType === 'xlsx'
      ? c.ext === 'xlsx'
      : c.ext === extType
  );
  if (!candidates.length) return undefined;

  const hasHeader = (c: CustomSofDef) => {
    const invAliases = splitColAliases(c.colInv).map(a => a.toLowerCase());
    return invAliases.some(a => headerSet.has(a));
  };
  const hasPattern = (c: CustomSofDef) => {
    const pat = String(c.filePattern || '').toLowerCase().trim();
    if (!pat) return false;
    return pat
      .split(/[,;|]/)
      .map(p => p.trim())
      .filter(Boolean)
      .some(p => lowFileName.includes(p));
  };

  // 1. Best match: filename pattern AND invoice column header both match
  const exactBoth = candidates.find(c => hasPattern(c) && hasHeader(c));
  if (exactBoth) return exactBoth;

  // 2. Strong match: invoice column header matches (and pattern is empty)
  const headerMatchNoPat = candidates.find(c => !String(c.filePattern || '').trim() && hasHeader(c));
  if (headerMatchNoPat) return headerMatchNoPat;

  // 3. Fallback: explicit filename pattern matches (even if header spelling differs, so logs explain why)
  const patternOnly = candidates.find(c => hasPattern(c));
  if (patternOnly) return patternOnly;

  return undefined;
}

function normalizeInv(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function isSubsidiPrefix(prefix: string): 'SUBSIDI' | 'NON_SUBSIDI' {
  return (SUBSIDI_PREFIXES as readonly string[]).includes(prefix) ? 'SUBSIDI' : 'NON_SUBSIDI';
}

function upsertSupportEntry(
  supportMap: Map<string, TjSupportRecord>,
  mapKey: string,
  entry: TjSupportRecord
) {
  const prev = supportMap.get(mapKey);
  if (!prev || (prev.status !== 'pending' && entry.status === 'pending')) {
    supportMap.set(mapKey, entry);
  }
}

function parseMetabaseRows(
  rows: Record<string, unknown>[],
  filename: string,
  report: ImportReport,
  allowedSofSet: Set<string>,
  supportMap: Map<string, TjSupportRecord>
): {paidRows: RawTransaction[]; supportAdded: number} {
  const out: RawTransaction[] = [];
  let supportAdded = 0;

  for (const r of rows) {
    const statRaw = String(
      getColCI(r, ['payment_status', 'payment status', 'status_pembayaran', 'status pembayaran']) || ''
    ).trim();
    const stat = statRaw.toLowerCase();
    const sof = normalizeSof(
      getColCI(r, ['payment_method', 'payment method', 'metode_pembayaran', 'metode pembayaran'])
    );
    const inv = normalizeInv(
      getColCI(r, ['invoice_number', 'invoice number', 'nomor_invoice', 'nomor invoice'])
    );
    const gross = cleanNumber(getColCI(r, ['total_nominal']));
    if (!inv) {
      logSkip(report, filename, 'Nomor invoice kosong', {invoice: inv, sof, amount: gross});
      continue;
    }

    const info = extractInvInfo(inv);
    const txDate = parseDateStr(getColCI(r, ['waktu_pemesanan']), info.invDate);

    if (stat && stat !== 'paid') {
      if (!sof || allowedSofSet.has(sof)) {
        const invUpper = inv.toUpperCase();
        const entry: TjSupportRecord = {
          sof: sof || '-',
          invoice_no: inv,
          status: stat,
          gross_amount: gross,
          tx_date: txDate,
          raw_file: filename,
        };
        if (sof) {
          upsertSupportEntry(supportMap, `${sof}|${invUpper}`, entry);
        }
        upsertSupportEntry(supportMap, `INV|${invUpper}`, entry);
        report.tjSupportCount += 1;
        report.tjSupportBreakdown[stat] = (report.tjSupportBreakdown[stat] || 0) + 1;
        supportAdded += 1;
      }
      continue;
    }

    if (!sof) {
      logSkip(report, filename, 'Metode pembayaran (SOF) kosong', {invoice: inv, sof, amount: gross});
      continue;
    }

    const colPref = String(getColCI(r, ['prefix']) || '').toUpperCase().trim();
    const prefix = pickPrefix(report, info, colPref, 'REG', {file: filename, invoice: inv, sof, amount: gross});
    out.push({
      source_type: 'APP',
      sof,
      kategori: isSubsidiPrefix(prefix),
      prefix,
      tx_date: txDate,
      invoice_no: inv,
      gross_amount: gross,
      status: 'paid',
      raw_file: filename,
    });
  }
  return {paidRows: out, supportAdded};
}

function parseGopayRows(
  rows: Record<string, unknown>[],
  filename: string,
  report: ImportReport
): RawTransaction[] {
  const out: RawTransaction[] = [];
  if (!rows.length) return out;
  const colsLower = Object.keys(rows[0]).map(c => c.toLowerCase().trim());

  if (colsLower.includes('nomor pesanan')) {
    for (const r of rows) {
      const inv = normalizeInv(getColCI(r, ['nomor pesanan']));
      const gross = cleanNumber(getColCI(r, ['penjualan']));
      const ref = String(getColCI(r, ['refund']) || '').toLowerCase().trim();
      if (ref === 'true') {
        logSkip(report, filename, 'Baris refund (Refund = true)', {invoice: inv, sof: 'GOPAY', amount: gross});
        continue;
      }
      if (!inv) {
        logSkip(report, filename, 'Nomor pesanan kosong', {invoice: inv, sof: 'GOPAY', amount: gross});
        continue;
      }
      const info = extractInvInfo(inv);
      const prefix = pickPrefix(report, info, '', 'REG', {file: filename, invoice: inv, sof: 'GOPAY', amount: gross});
      const txDate = parseDateStr(getColCI(r, ['waktu transaksi']), info.invDate);
      out.push({
        source_type: 'PARTNER',
        sof: 'GOPAY',
        kategori: isSubsidiPrefix(prefix),
        prefix,
        tx_date: txDate,
        invoice_no: inv,
        gross_amount: gross,
        status: 'settlement',
        raw_file: filename,
      });
    }
  } else if (colsLower.includes('order id')) {
    for (const r of rows) {
      const inv = normalizeInv(getColCI(r, ['order id']));
      const gross = cleanNumber(getColCI(r, ['amount']));
      const chRaw = String(getColCI(r, ['channel']) || '').trim();
      const ch = chRaw.toUpperCase();
      if (ch && !ch.includes('GOPAY') && !ch.includes('GO-PAY')) {
        logSkip(report, filename, `Channel bukan GoPay (${chRaw})`, {invoice: inv, sof: 'GOPAY', amount: gross});
        continue;
      }
      const statRaw = String(getColCI(r, ['transaction status']) || '').trim();
      const stat = statRaw.toLowerCase();
      if (stat && stat !== 'settlement') {
        logSkip(report, filename, `Transaction status bukan settlement (${statRaw})`, {
          invoice: inv,
          sof: 'GOPAY',
          amount: gross,
        });
        continue;
      }
      const ttypeRaw = String(getColCI(r, ['transaction type']) || '').trim();
      const ttype = ttypeRaw.toLowerCase();
      if (ttype && ttype !== 'payment') {
        logSkip(report, filename, `Transaction type bukan payment (${ttypeRaw})`, {
          invoice: inv,
          sof: 'GOPAY',
          amount: gross,
        });
        continue;
      }
      if (!inv.toLowerCase().startsWith('tije')) {
        logSkip(report, filename, 'Order ID bukan format Tije* (bukan transaksi TJ)', {
          invoice: inv,
          sof: 'GOPAY',
          amount: gross,
        });
        continue;
      }
      const info = extractInvInfo(inv);
      const prefix = pickPrefix(report, info, '', 'RTS', {file: filename, invoice: inv, sof: 'GOPAY', amount: gross});
      const txDate = parseDateStr(getColCI(r, ['date & time', 'transaction time']), info.invDate);
      out.push({
        source_type: 'PARTNER',
        sof: 'GOPAY',
        kategori: isSubsidiPrefix(prefix),
        prefix,
        tx_date: txDate,
        invoice_no: inv,
        gross_amount: gross,
        status: 'settlement',
        raw_file: filename,
      });
    }
  }
  return out;
}

function parseBluRows(
  rows: Record<string, unknown>[],
  filename: string,
  report: ImportReport
): RawTransaction[] {
  const out: RawTransaction[] = [];
  const is002 = filename.includes('_002_');
  for (const r of rows) {
    const inv = normalizeInv(getColCI(r, ['partner reference no']) ?? Object.values(r)[1]);
    if (!inv || inv.toLowerCase().startsWith('total')) {
      logSkip(report, filename, 'Baris kosong / baris total', {invoice: inv, sof: 'BLU', amount: 0});
      continue;
    }
    const gross = cleanNumber(getColCI(r, ['transaction amount']) ?? Object.values(r)[2]);
    const info = extractInvInfo(inv);
    const prefix = pickPrefix(report, info, '', is002 ? 'RTS' : 'REG', {
      file: filename,
      invoice: inv,
      sof: 'BLU',
      amount: gross,
    });
    const txDate = parseDateStr(getColCI(r, ['transaction date']), info.invDate);
    const kategori = is002 ? 'NON_SUBSIDI' : isSubsidiPrefix(prefix);
    out.push({
      source_type: 'PARTNER',
      sof: 'BLU',
      kategori,
      prefix,
      tx_date: txDate,
      invoice_no: inv,
      gross_amount: gross,
      status: 'settlement',
      raw_file: filename,
    });
  }
  return out;
}

function parseKredivoRows(
  rows: Record<string, unknown>[],
  filename: string,
  report: ImportReport
): RawTransaction[] {
  const out: RawTransaction[] = [];
  for (const r of rows) {
    const inv = normalizeInv(getColCI(r, ['order id']));
    if (!inv || inv.toLowerCase() === 'nan') {
      logSkip(report, filename, 'Order ID kosong / NaN', {invoice: inv, sof: 'KREDIVO', amount: 0});
      continue;
    }
    const gross = cleanNumber(getColCI(r, ['amount']));
    const rawStat = String(getColCI(r, ['status']) || 'Settled').toLowerCase().trim();
    const normStat = rawStat === 'settled' ? 'settlement' : rawStat;
    const info = extractInvInfo(inv);
    const prefix = pickPrefix(report, info, '', 'REG', {
      file: filename,
      invoice: inv,
      sof: 'KREDIVO',
      amount: gross,
    });
    const txDate = parseDateStr(getColCI(r, ['transaction date', 'settlement date']), info.invDate);
    const merch = String(getColCI(r, ['external merchant id']) || '').toUpperCase();
    const store = String(getColCI(r, ['store name']) || '').toUpperCase();
    const isNonSub = merch.includes('NONSUB') || store.includes('NON SUBSIDI');
    const isSub = merch.includes('SUB') && !isNonSub;
    const defKat = isSubsidiPrefix(prefix);
    const kategori: 'SUBSIDI' | 'NON_SUBSIDI' = isNonSub ? 'NON_SUBSIDI' : isSub ? 'SUBSIDI' : defKat;
    out.push({
      source_type: 'PARTNER',
      sof: 'KREDIVO',
      kategori,
      prefix,
      tx_date: txDate,
      invoice_no: inv,
      gross_amount: gross,
      status: normStat,
      raw_file: filename,
    });
  }
  return out;
}

function parseCustomSofRows(
  rows: Record<string, unknown>[],
  filename: string,
  customDef: CustomSofDef,
  report: ImportReport
): RawTransaction[] {
  const out: RawTransaction[] = [];
  const sofName = normalizeSof(customDef.name);
  const invAliases = splitColAliases(customDef.colInv);
  const amtAliases = splitColAliases(customDef.colAmt);
  const dateAliases = splitColAliases(customDef.colDate);

  let statCol = customDef.colStat || '';
  let statVals: string[] = [];
  if (statCol.includes('=')) {
    const eqIdx = statCol.indexOf('=');
    const valPart = statCol.slice(eqIdx + 1).trim();
    statCol = statCol.slice(0, eqIdx).trim();
    statVals = valPart
      .split(/[,/|]/)
      .map(v => v.trim().toLowerCase())
      .filter(Boolean);
  }
  const statColAliases = splitColAliases(statCol);

  for (const r of rows) {
    const inv = normalizeInv(getColCI(r, invAliases));
    const gross = cleanNumber(getColCI(r, amtAliases));
    if (!inv) {
      logSkip(report, filename, `Nomor invoice kosong (kolom "${customDef.colInv}")`, {
        invoice: inv,
        sof: sofName,
        amount: gross,
      });
      continue;
    }
    let status = 'settlement';
    if (statColAliases.length) {
      const actualStat = String(getColCI(r, statColAliases) || '').toLowerCase().trim();
      if (statVals.length && actualStat && !statVals.includes(actualStat)) {
        status = actualStat;
      }
    }
    const info = extractInvInfo(inv);
    const prefix = pickPrefix(report, info, '', 'REG', {
      file: filename,
      invoice: inv,
      sof: sofName,
      amount: gross,
    });
    const txDate = dateAliases.length
      ? parseDateStr(getColCI(r, dateAliases), info.invDate)
      : info.invDate;
    out.push({
      source_type: 'PARTNER',
      sof: sofName,
      kategori: isSubsidiPrefix(prefix),
      prefix,
      tx_date: txDate,
      invoice_no: inv,
      gross_amount: gross,
      status,
      raw_file: filename,
    });
  }
  return out;
}

function tryParseRekKoranRows(
  rows: Record<string, unknown>[],
  filename: string,
  customSofNames: string[] = []
): RawRekKoran[] {
  const out: RawRekKoran[] = [];
  if (!rows.length) return out;
  for (const r of rows) {
    const keys = Object.keys(r);
    const dtKey = keys.find(k => /tanggal|date|posting|tgl/i.test(k));
    const crKey = keys.find(k => /kredit|credit|masuk|nominal|amount/i.test(k));
    const descKey = keys.find(k => /uraian|keterangan|remark|berita|deskripsi|description/i.test(k));
    if (!dtKey || !crKey) continue;
    const txDate = parseDateStr(r[dtKey], '');
    const amt = cleanNumber(r[crKey]);
    if (!txDate || amt <= 0) continue;
    const desc = String(descKey ? r[descKey] : '').trim();
    const u = desc.toUpperCase();
    const kat: 'SUBSIDI' | 'NON_SUBSIDI' = /NON SUB|NON-SUB|NONSUB|ROYAL|WISATA|ORF|RTS|ODJ/.test(u)
      ? 'NON_SUBSIDI'
      : 'SUBSIDI';
    let sof = 'ALL';
    if (/GOPAY|GO-PAY|DOMPET ANAK/.test(u)) sof = 'GOPAY';
    else if (/BLU|BCA DIGITAL/.test(u)) sof = 'BLU';
    else if (/KREDIVO|FINACCEL/.test(u)) sof = 'KREDIVO';
    else {
      const matchedName = customSofNames.find(name => name && u.includes(name));
      if (matchedName) sof = matchedName;
    }
    out.push({tx_date: txDate, sof, kategori: kat, nominal: amt, uraian: desc, source_file: filename});
  }
  return out;
}

export async function scanTransactionFiles(
  files: File[],
  appConfig: AppConfig
): Promise<{
  transactions: RawTransaction[];
  tjSupportMap: Map<string, TjSupportRecord>;
  rekKoran: RawRekKoran[];
  logs: FileScanLog[];
  report: ImportReport;
  elapsedSec: string;
}> {
  const t0 = performance.now();
  const report = createEmptyImportReport();
  const txMap = new Map<string, RawTransaction>();
  const tjSupportMap = new Map<string, TjSupportRecord>();
  const rkList: RawRekKoran[] = [];
  const logs: FileScanLog[] = [];

  const customSofNames = appConfig.customSofs.map(c => normalizeSof(c.name)).filter(Boolean);
  const allowedSofSet = new Set(['GOPAY', 'BLU', 'KREDIVO', ...customSofNames]);

  for (const file of files) {
    if (file.name.startsWith('~$')) continue;
    const low = file.name.toLowerCase();
    if (!low.endsWith('.csv') && !low.endsWith('.txt') && !low.endsWith('.xlsx') && !low.endsWith('.xls')) continue;

    try {
      if (low.endsWith('.txt')) {
        const text = await file.text();
        const rows = parseDelimitedText(text);
        const headersLower = rows.length
          ? Object.keys(rows[0]).map(h => h.replace(/^\uFEFF/, '').toLowerCase().trim())
          : [];
        const matchedCustom = matchCustomSofForFile(appConfig.customSofs, low, headersLower, 'txt');
        const parsed = matchedCustom
          ? parseCustomSofRows(rows, file.name, matchedCustom, report)
          : parseBluRows(rows, file.name, report);
        if (parsed.length) {
          parsed.forEach(p => addTxToMap(txMap, report, p));
          logs.push({
            file: file.name,
            jenis: matchedCustom ? `Partner ${normalizeSof(matchedCustom.name)} (.txt)` : 'Partner BLU (.txt)',
            baris: parsed.length,
          });
        } else {
          logs.push({
            file: file.name,
            jenis: matchedCustom
              ? `Partner ${normalizeSof(matchedCustom.name)} (.txt): 0 baris valid (cek kolom "${matchedCustom.colInv}")`
              : '0 baris valid (cek format/pemisah kolom)',
            baris: 0,
          });
        }
      } else if (low.endsWith('.csv')) {
        const text = await file.text();
        const rows = parseDelimitedText(text);
        if (!rows.length) {
          logs.push({file: file.name, jenis: 'File kosong / tidak terbaca', baris: 0});
          continue;
        }
        const headersLower = Object.keys(rows[0]).map(h =>
          h.replace(/^\uFEFF/, '').toLowerCase().trim()
        );
        const matchedCustom = matchCustomSofForFile(appConfig.customSofs, low, headersLower, 'csv');

        const isTjApp =
          (headersLower.includes('invoice_number') ||
            headersLower.includes('invoice number') ||
            headersLower.includes('nomor_invoice') ||
            headersLower.includes('nomor invoice')) &&
          (headersLower.includes('payment_method') ||
            headersLower.includes('payment method') ||
            headersLower.includes('metode_pembayaran') ||
            headersLower.includes('metode pembayaran') ||
            headersLower.includes('payment_status') ||
            headersLower.includes('payment status') ||
            headersLower.includes('status_pembayaran'));

        let parsed: RawTransaction[] = [];
        let jenis = '';
        let tjSupportAdded = 0;
        if (isTjApp) {
          const tjRes = parseMetabaseRows(rows, file.name, report, allowedSofSet, tjSupportMap);
          parsed = filterAllowedSof(tjRes.paidRows, allowedSofSet, file.name, report);
          tjSupportAdded = tjRes.supportAdded;
          jenis = 'Aplikasi TJ (.csv)';
        } else if (matchedCustom) {
          parsed = parseCustomSofRows(rows, file.name, matchedCustom, report);
          jenis = `Partner ${normalizeSof(matchedCustom.name)} (.csv)`;
        } else if (headersLower.includes('nomor pesanan') || headersLower.includes('order id')) {
          parsed = parseGopayRows(rows, file.name, report);
          jenis = 'Partner GoPay (.csv)';
        }

        if (parsed.length) {
          parsed.forEach(p => addTxToMap(txMap, report, p));
          logs.push({file: file.name, jenis, baris: parsed.length});
        } else if (tjSupportAdded > 0) {
          logs.push({
            file: file.name,
            jenis: 'Aplikasi TJ (.csv) — Pendukung Non-Paid',
            baris: tjSupportAdded,
          });
        } else {
          logs.push({
            file: file.name,
            jenis: jenis
              ? `${jenis}: 0 baris valid${matchedCustom ? ` (cek kolom "${matchedCustom.colInv}")` : ''}`
              : 'Format kolom tidak dikenali',
            baris: 0,
          });
        }
      } else if (low.endsWith('.xlsx') || low.endsWith('.xls')) {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, {type: 'array'});
        let parsedAny = false;

        for (const sheetName of wb.SheetNames) {
          const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {defval: ''});
          if (!rows.length) continue;
          const headersLower = Object.keys(rows[0]).map(h =>
            h.replace(/^\uFEFF/, '').toLowerCase().trim()
          );
          const matchedCustom = matchCustomSofForFile(appConfig.customSofs, low, headersLower, 'xlsx');

          const isTjAppSheet =
            (headersLower.includes('invoice_number') ||
              headersLower.includes('invoice number') ||
              headersLower.includes('nomor_invoice') ||
              headersLower.includes('nomor invoice')) &&
            (headersLower.includes('payment_method') ||
              headersLower.includes('payment method') ||
              headersLower.includes('metode_pembayaran') ||
              headersLower.includes('metode pembayaran') ||
              headersLower.includes('payment_status') ||
              headersLower.includes('payment status') ||
              headersLower.includes('status_pembayaran'));

          if (isTjAppSheet) {
            const tjRes = parseMetabaseRows(rows, file.name, report, allowedSofSet, tjSupportMap);
            const pTj = filterAllowedSof(tjRes.paidRows, allowedSofSet, file.name, report);
            if (pTj.length) {
              pTj.forEach(p => addTxToMap(txMap, report, p));
              logs.push({file: file.name, jenis: 'Aplikasi TJ (.xlsx)', baris: pTj.length});
              parsedAny = true;
            } else if (tjRes.supportAdded > 0) {
              logs.push({
                file: file.name,
                jenis: 'Aplikasi TJ (.xlsx) — Pendukung Non-Paid',
                baris: tjRes.supportAdded,
              });
              parsedAny = true;
            }
          } else if (
            matchedCustom &&
            splitColAliases(matchedCustom.colInv).some(a => headersLower.includes(a.toLowerCase()))
          ) {
            const pCustom = parseCustomSofRows(rows, file.name, matchedCustom, report);
            if (pCustom.length) {
              pCustom.forEach(p => addTxToMap(txMap, report, p));
              logs.push({
                file: file.name,
                jenis: `Partner ${normalizeSof(matchedCustom.name)} (.xlsx)`,
                baris: pCustom.length,
              });
              parsedAny = true;
            }
          } else if (headersLower.includes('order id') && headersLower.includes('amount')) {
            const pKr = parseKredivoRows(rows, file.name, report);
            if (pKr.length) {
              pKr.forEach(p => addTxToMap(txMap, report, p));
              logs.push({file: file.name, jenis: 'Partner Kredivo (.xlsx)', baris: pKr.length});
              parsedAny = true;
            }
          } else if (!parsedAny) {
            const pRk = tryParseRekKoranRows(rows, file.name, customSofNames);
            if (pRk.length) {
              rkList.push(...pRk);
              logs.push({file: file.name, jenis: 'Rekening Koran (Opsional)', baris: pRk.length});
              parsedAny = true;
            }
          }
        }
        if (!parsedAny) {
          logs.push({file: file.name, jenis: 'Tidak ada sheet yang dikenali / 0 baris valid', baris: 0});
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logs.push({file: file.name, jenis: `Gagal (${msg})`, baris: 0});
    }
  }

  // Remove any invoices that are paid in this scan from tjSupportMap
  for (const tx of txMap.values()) {
    if (tx.source_type === 'APP') {
      const invUp = tx.invoice_no.toUpperCase();
      tjSupportMap.delete(`${tx.sof.toUpperCase()}|${invUp}`);
      tjSupportMap.delete(`INV|${invUp}`);
    }
  }

  const seenSup = new Set<TjSupportRecord>();
  const supBreakdown: Record<string, number> = {};
  for (const entry of tjSupportMap.values()) {
    if (seenSup.has(entry)) continue;
    seenSup.add(entry);
    supBreakdown[entry.status] = (supBreakdown[entry.status] || 0) + 1;
  }
  report.tjSupportCount = seenSup.size;
  report.tjSupportBreakdown = supBreakdown;

  return {
    transactions: Array.from(txMap.values()),
    tjSupportMap,
    rekKoran: rkList,
    logs,
    report,
    elapsedSec: ((performance.now() - t0) / 1000).toFixed(2),
  };
}

export function mergeAccumulatedData(
  existing: {
    transactions: RawTransaction[];
    tjSupportMap: Map<string, TjSupportRecord>;
    rekKoran: RawRekKoran[];
    scanLogs: FileScanLog[];
  },
  incoming: {
    transactions: RawTransaction[];
    tjSupportMap: Map<string, TjSupportRecord>;
    rekKoran: RawRekKoran[];
    scanLogs: FileScanLog[];
    report: ImportReport;
  }
): {
  transactions: RawTransaction[];
  tjSupportMap: Map<string, TjSupportRecord>;
  rekKoran: RawRekKoran[];
  scanLogs: FileScanLog[];
  report: ImportReport;
  addedTxCount: number;
  updatedTxCount: number;
} {
  const txMap = new Map<string, RawTransaction>();
  for (const p of existing.transactions) {
    txMap.set(`${p.source_type}|${p.sof}|${p.invoice_no}|${p.status}`, p);
  }

  let addedTxCount = 0;
  let updatedTxCount = 0;
  for (const p of incoming.transactions) {
    const k = `${p.source_type}|${p.sof}|${p.invoice_no}|${p.status}`;
    const prev = txMap.get(k);
    if (prev) {
      const same = Math.abs((prev.gross_amount || 0) - (p.gross_amount || 0)) < 0.01;
      if (!same) {
        incoming.report.dupDiff += 1;
        if (incoming.report.dups.length < IMPORT_DETAIL_CAP) {
          incoming.report.dups.push({
            Jenis: 'Nominal berbeda saat gabung harian (data terbaru dipakai, CEK MANUAL)',
            Sumber: p.source_type,
            SOF: p.sof,
            Invoice: p.invoice_no,
            Status: p.status,
            Nominal_Sebelumnya: prev.gross_amount,
            Nominal_Baru: p.gross_amount,
            File_Sebelumnya: prev.raw_file,
            File_Baru: p.raw_file,
          });
        }
        txMap.set(k, p);
        updatedTxCount += 1;
      }
    } else {
      txMap.set(k, p);
      addedTxCount += 1;
    }
  }

  const mergedSupport = new Map<string, TjSupportRecord>(existing.tjSupportMap);
  for (const [k, entry] of incoming.tjSupportMap.entries()) {
    upsertSupportEntry(mergedSupport, k, entry);
  }

  // Promote any invoice that is now paid out of supporting non-paid map
  for (const p of txMap.values()) {
    if (p.source_type === 'APP') {
      const invUp = p.invoice_no.toUpperCase();
      mergedSupport.delete(`${p.sof.toUpperCase()}|${invUp}`);
      mergedSupport.delete(`INV|${invUp}`);
    }
  }

  // Recompute unique supporting breakdown across merged workspace
  const seenSupport = new Set<TjSupportRecord>();
  const breakdown: Record<string, number> = {};
  for (const entry of mergedSupport.values()) {
    if (seenSupport.has(entry)) continue;
    seenSupport.add(entry);
    breakdown[entry.status] = (breakdown[entry.status] || 0) + 1;
  }
  incoming.report.tjSupportCount = seenSupport.size;
  incoming.report.tjSupportBreakdown = breakdown;

  // Deduplicate Rek Koran
  const rkMap = new Map<string, RawRekKoran>();
  for (const r of existing.rekKoran) {
    rkMap.set(`${r.tx_date}|${r.sof}|${r.kategori}|${r.nominal}|${r.uraian}`, r);
  }
  for (const r of incoming.rekKoran) {
    rkMap.set(`${r.tx_date}|${r.sof}|${r.kategori}|${r.nominal}|${r.uraian}`, r);
  }

  // Merge scan logs (replace older entry with same filename, keep batch timestamp)
  const batchTime = new Date().toLocaleTimeString('id-ID', {hour: '2-digit', minute: '2-digit'});
  const logMap = new Map<string, FileScanLog>();
  for (const l of existing.scanLogs) {
    logMap.set(l.file, l);
  }
  for (const l of incoming.scanLogs) {
    logMap.set(l.file, {...l, uploadedAt: batchTime});
  }

  return {
    transactions: Array.from(txMap.values()),
    tjSupportMap: mergedSupport,
    rekKoran: Array.from(rkMap.values()),
    scanLogs: Array.from(logMap.values()),
    report: incoming.report,
    addedTxCount,
    updatedTxCount,
  };
}

export function downloadImportReportExcel(report: ImportReport) {
  const wb = XLSX.utils.book_new();
  const none = [{Info: 'Tidak ada data'}];
  const summary: Array<Record<string, unknown>> = [];
  Array.from(report.skipCounts.values()).forEach(x =>
    summary.push({
      Kategori: 'Baris dilewati',
      File: x.File,
      Keterangan: x.Alasan,
      Jumlah_Baris: x.Jumlah_Baris,
      Nominal: x.Nominal,
    })
  );
  Array.from(report.assumedGroups.values()).forEach(x =>
    summary.push({
      Kategori: 'Prefix diasumsikan',
      File: x.File,
      Keterangan: x.Diasumsikan_Sebagai,
      Jumlah_Baris: x.Jumlah_Baris,
      Nominal: x.Nominal,
    })
  );
  if (report.dupSame) {
    summary.push({
      Kategori: 'Duplikat',
      File: '(semua file)',
      Keterangan: 'Identik (diabaikan)',
      Jumlah_Baris: report.dupSame,
      Nominal: '',
    });
  }
  if (report.dupDiff) {
    summary.push({
      Kategori: 'Duplikat',
      File: '(semua file)',
      Keterangan: 'Nominal berbeda (baris terakhir dipakai)',
      Jumlah_Baris: report.dupDiff,
      Nominal: '',
    });
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary.length ? summary : none), '1_Ringkasan');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(report.skipDetails.length ? report.skipDetails : none),
    '2_Dilewati'
  );
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(report.dups.length ? report.dups : none), '3_Duplikat');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(report.assumed.length ? report.assumed : none),
    '4_Prefix_Diasumsikan'
  );
  XLSX.writeFile(wb, `Laporan_Import_TJ_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
