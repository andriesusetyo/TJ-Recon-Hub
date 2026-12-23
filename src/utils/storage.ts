import initSqlJs, {SqlJsDatabase, SqlJsStatic} from 'sql.js';
import {
  ActiveWorkspaceRecord,
  AdjustmentLogEntry,
  AppConfig,
  DbHistoryRecord,
  DEFAULT_BAR_PROFILES,
  DEFAULT_CONFIG,
  ImportReport,
  ManualAdjustment,
  SerializedImportReport,
} from '../types/recon';

const DB_NAME = 'TJ_ReconHub_DB_v5';
const DB_VERSION = 2;
const STORE_NAME = 'recon_snapshots';
const WORKSPACE_STORE = 'active_workspace';

let sqlEnginePromise: Promise<SqlJsStatic> | null = null;

export function getSqlEngine(): Promise<SqlJsStatic> {
  if (!sqlEnginePromise) {
    sqlEnginePromise = initSqlJs({
      locateFile: () => '/sql-wasm.wasm',
    });
  }
  return sqlEnginePromise;
}

export function loadAppConfig(): AppConfig {
  try {
    const raw = localStorage.getItem('tj_reconhub_config_v5');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        mdrRates: {...DEFAULT_CONFIG.mdrRates, ...(parsed.mdrRates || {})},
        barProfiles: {...JSON.parse(JSON.stringify(DEFAULT_BAR_PROFILES)), ...(parsed.barProfiles || {})},
        customSofs: Array.isArray(parsed.customSofs)
          ? parsed.customSofs.map((c: Record<string, unknown>) => ({
              ...c,
              name: String(c.name || '').toUpperCase().trim(),
            }))
          : [],
      };
    }
  } catch {
    // ignore storage errors
  }
  return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
}

export function persistAppConfig(config: AppConfig) {
  localStorage.setItem('tj_reconhub_config_v5', JSON.stringify(config));
}

export function loadManualAdjustments(): Record<string, ManualAdjustment> {
  try {
    const raw = localStorage.getItem('tj_reconhub_adjustments_v5');
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {};
}

export function loadAdjustmentHistoryLog(): AdjustmentLogEntry[] {
  try {
    const raw = localStorage.getItem('tj_reconhub_adj_log_v5');
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return [];
}

export function persistManualAdjustments(
  adjustments: Record<string, ManualAdjustment>,
  historyLog: AdjustmentLogEntry[]
) {
  localStorage.setItem('tj_reconhub_adjustments_v5', JSON.stringify(adjustments));
  localStorage.setItem('tj_reconhub_adj_log_v5', JSON.stringify(historyLog));
}

export function openReconIndexedDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, {keyPath: 'id'});
        store.createIndex('savedAt', 'savedAt', {unique: false});
      }
      if (!db.objectStoreNames.contains(WORKSPACE_STORE)) {
        db.createObjectStore(WORKSPACE_STORE, {keyPath: 'id'});
      }
    };
    req.onsuccess = e => resolve((e.target as IDBOpenDBRequest).result);
    req.onerror = e => reject((e.target as IDBOpenDBRequest).error);
  });
}

export function serializeImportReport(report: ImportReport | null): SerializedImportReport | null {
  if (!report) return null;
  return {
    skipCounts: Array.from(report.skipCounts.values()),
    skipDetails: report.skipDetails,
    dups: report.dups,
    dupSame: report.dupSame,
    dupDiff: report.dupDiff,
    assumedGroups: Array.from(report.assumedGroups.values()),
    assumed: report.assumed,
    assumedCount: report.assumedCount,
    tjSupportCount: report.tjSupportCount,
    tjSupportBreakdown: report.tjSupportBreakdown,
  };
}

export function deserializeImportReport(raw: SerializedImportReport | null): ImportReport | null {
  if (!raw) return null;
  const skipCounts = new Map<string, SerializedImportReport['skipCounts'][number]>();
  for (const s of raw.skipCounts || []) {
    skipCounts.set(`${s.File}||${s.Alasan}`, s);
  }
  const assumedGroups = new Map<string, SerializedImportReport['assumedGroups'][number]>();
  for (const a of raw.assumedGroups || []) {
    assumedGroups.set(`${a.File}||${a.Diasumsikan_Sebagai}`, a);
  }
  return {
    skipCounts,
    skipDetails: raw.skipDetails || [],
    dups: raw.dups || [],
    dupSame: raw.dupSame || 0,
    dupDiff: raw.dupDiff || 0,
    assumedGroups,
    assumed: raw.assumed || [],
    assumedCount: raw.assumedCount || 0,
    tjSupportCount: raw.tjSupportCount || 0,
    tjSupportBreakdown: raw.tjSupportBreakdown || {},
  };
}

export async function loadActiveWorkspace(): Promise<ActiveWorkspaceRecord | null> {
  try {
    const db = await openReconIndexedDB();
    return await new Promise(resolve => {
      const tx = db.transaction(WORKSPACE_STORE, 'readonly');
      const req = tx.objectStore(WORKSPACE_STORE).get('current');
      req.onsuccess = () => resolve((req.result as ActiveWorkspaceRecord) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveActiveWorkspace(record: ActiveWorkspaceRecord): Promise<void> {
  const db = await openReconIndexedDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(WORKSPACE_STORE, 'readwrite');
    tx.objectStore(WORKSPACE_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = e => reject((e.target as IDBTransaction).error);
  });
}

export async function clearActiveWorkspace(): Promise<void> {
  const db = await openReconIndexedDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(WORKSPACE_STORE, 'readwrite');
    tx.objectStore(WORKSPACE_STORE).delete('current');
    tx.oncomplete = () => resolve();
    tx.onerror = e => reject((e.target as IDBTransaction).error);
  });
}

export async function dbGetAll(): Promise<DbHistoryRecord[]> {
  try {
    const db = await openReconIndexedDB();
    return await new Promise(resolve => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const res = (req.result || []) as DbHistoryRecord[];
        resolve(res.sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function dbPut(record: DbHistoryRecord): Promise<void> {
  const db = await openReconIndexedDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = e => reject((e.target as IDBTransaction).error);
  });
}

export async function dbDelete(id: string): Promise<void> {
  const db = await openReconIndexedDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = e => reject((e.target as IDBTransaction).error);
  });
}

export async function buildSqliteDatabaseFromHistory(
  appConfig: AppConfig,
  adjustmentHistoryLog: AdjustmentLogEntry[]
): Promise<SqlJsDatabase> {
  const SQL = await getSqlEngine();
  const db = new SQL.Database();
  db.run(`
    CREATE TABLE recon_sessions (
      id TEXT PRIMARY KEY,
      saved_at TEXT,
      period_label TEXT,
      start_date TEXT,
      end_date TEXT,
      sof_filter TEXT,
      tot_tj REAL,
      tot_partner REAL,
      tot_selisih REAL,
      tot_mdr_partner REAL,
      mismatch_count INTEGER,
      snapshot_json TEXT
    );
    CREATE TABLE daily_rekap (
      session_id TEXT,
      kategori TEXT,
      tanggal TEXT,
      tj_total_trx INTEGER,
      tj_total_nominal REAL,
      mdr_tj REAL,
      partner_trx INTEGER,
      partner_nominal REAL,
      mdr_partner REAL,
      selisih_trx INTEGER,
      selisih_nominal REAL,
      selisih_mdr REAL
    );
    CREATE TABLE sof_summary (
      session_id TEXT,
      sof TEXT,
      tarif_mdr_pct TEXT,
      tj_trx INTEGER,
      tj_subsidi REAL,
      tj_non_subsidi REAL,
      tj_total_nominal REAL,
      mdr_tj REAL,
      partner_trx INTEGER,
      partner_total_nominal REAL,
      mdr_dibayar_tj REAL,
      selisih_nominal REAL,
      selisih_mdr REAL,
      status TEXT
    );
    CREATE TABLE invoice_differences (
      session_id TEXT,
      tx_date TEXT,
      sof TEXT,
      kategori TEXT,
      prefix TEXT,
      invoice_no TEXT,
      app_amt REAL,
      partner_amt REAL,
      diff_amt REAL,
      keterangan TEXT,
      adj_status TEXT,
      adj_pic TEXT,
      adj_notes TEXT
    );
    CREATE TABLE adjustment_audit_log (
      log_id TEXT PRIMARY KEY,
      invoice_no TEXT,
      sof TEXT,
      tx_date TEXT,
      kategori TEXT,
      adj_status TEXT,
      adj_status_label TEXT,
      adjusted_amount REAL,
      mdr_impact REAL,
      pic_name TEXT,
      pic_role TEXT,
      updated_at TEXT,
      notes TEXT,
      attachment_name TEXT,
      attachment_data TEXT
    );
    CREATE TABLE app_config (
      key TEXT PRIMARY KEY,
      value_json TEXT
    );
  `);

  db.run('INSERT INTO app_config (key, value_json) VALUES (?, ?)', ['config_v5', JSON.stringify(appConfig)]);

  const stmtLog = db.prepare('INSERT INTO adjustment_audit_log VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  for (const lg of adjustmentHistoryLog) {
    stmtLog.run([
      lg.logId,
      lg.invoice_no,
      lg.sof,
      lg.tx_date,
      lg.kategori,
      lg.adjStatus,
      lg.adjStatusLabel,
      lg.adjustedAmount,
      lg.mdrImpact,
      lg.picName,
      lg.picRole,
      lg.updatedAt,
      lg.notes,
      lg.attachmentName || '',
      lg.attachmentData || '',
    ]);
  }
  stmtLog.free();

  const rows = await dbGetAll();
  const stmtSess = db.prepare('INSERT INTO recon_sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  const stmtDaily = db.prepare('INSERT INTO daily_rekap VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  const stmtSof = db.prepare('INSERT INTO sof_summary VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const stmtDiff = db.prepare('INSERT INTO invoice_differences VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');

  for (const r of rows) {
    stmtSess.run([
      r.id,
      r.savedAt,
      r.periodLabel,
      r.sDate,
      r.eDate,
      r.sofFilter,
      r.totTj,
      r.totPt,
      r.totSelisih,
      r.totMdrPt,
      r.mismatchCount,
      JSON.stringify(r.snapshot),
    ]);
    const st = r.snapshot;
    (st?.dailySub || []).forEach(d => {
      stmtDaily.run([
        r.id,
        'SUBSIDI',
        d.Tanggal,
        d.TJ_Total_Trx,
        d.TJ_Total_Nominal,
        d.MDR_TJ,
        d.Partner_Trx,
        d.Partner_Nominal,
        d.MDR_Partner,
        d.Selisih_Trx,
        d.Selisih_Nominal,
        d.Selisih_MDR,
      ]);
    });
    (st?.dailyNonSub || []).forEach(d => {
      stmtDaily.run([
        r.id,
        'NON_SUBSIDI',
        d.Tanggal,
        d.TJ_Total_Trx,
        d.TJ_Total_Nominal,
        d.MDR_TJ,
        d.Partner_Trx,
        d.Partner_Nominal,
        d.MDR_Partner,
        d.Selisih_Trx,
        d.Selisih_Nominal,
        d.Selisih_MDR,
      ]);
    });
    (st?.sofSummary || []).forEach(s => {
      stmtSof.run([
        r.id,
        s.SOF,
        s.Tarif_MDR_Persen,
        s.TJ_Trx,
        s.TJ_Subsidi,
        s.TJ_Non_Subsidi,
        s.TJ_Total_Nominal,
        s.MDR_TJ,
        s.Partner_Trx,
        s.Partner_Total_Nominal,
        s.MDR_Dibayar_TJ,
        s.Selisih_Nominal,
        s.Selisih_MDR,
        s.Status,
      ]);
    });
    (st?.diffList || []).forEach(df => {
      stmtDiff.run([
        r.id,
        df.tx_date,
        df.sof,
        df.kategori,
        df.prefix,
        df.invoice_no,
        df.app_amt,
        df.partner_amt,
        df.diff_amt,
        df.keterangan,
        df.adj_status || '',
        df.adj_pic || '',
        df.adj_notes || '',
      ]);
    });
  }

  stmtSess.free();
  stmtDaily.free();
  stmtSof.free();
  stmtDiff.free();
  return db;
}

export async function exportSQLiteBytes(
  appConfig: AppConfig,
  adjustmentHistoryLog: AdjustmentLogEntry[]
): Promise<Uint8Array<ArrayBuffer>> {
  const db = await buildSqliteDatabaseFromHistory(appConfig, adjustmentHistoryLog);
  const binaryArray = db.export();
  db.close();
  const copy = new Uint8Array(new ArrayBuffer(binaryArray.byteLength));
  copy.set(binaryArray);
  return copy;
}

export async function exportSQLiteFile(
  appConfig: AppConfig,
  adjustmentHistoryLog: AdjustmentLogEntry[]
): Promise<void> {
  const bytes = await exportSQLiteBytes(appConfig, adjustmentHistoryLog);
  const blob = new Blob([bytes], {type: 'application/x-sqlite3'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `db_rekon_tj_${new Date().toISOString().slice(0, 10)}.sqlite`;
  a.click();
}

export async function importSQLiteBuffer(
  buffer: ArrayBuffer,
  currentConfig: AppConfig,
  currentLog: AdjustmentLogEntry[]
): Promise<{
  config: AppConfig;
  adjustmentHistoryLog: AdjustmentLogEntry[];
  importedCount: number;
  importedRecords: DbHistoryRecord[];
}> {
  const SQL = await getSqlEngine();
  const u8 = new Uint8Array(buffer);
  const db = new SQL.Database(u8);
  let nextConfig = currentConfig;
  const nextLog = [...currentLog];

  try {
    const cfgRes = db.exec("SELECT value_json FROM app_config WHERE key IN ('config_v5','config_v4')");
    if (cfgRes.length && cfgRes[0].values.length) {
      const parsedCfg = JSON.parse(String(cfgRes[0].values[0][0]));
      nextConfig = {
        mdrRates: {...DEFAULT_CONFIG.mdrRates, ...(parsedCfg.mdrRates || {})},
        barProfiles: {...JSON.parse(JSON.stringify(DEFAULT_BAR_PROFILES)), ...(parsedCfg.barProfiles || {})},
        customSofs: Array.isArray(parsedCfg.customSofs)
          ? parsedCfg.customSofs.map((c: Record<string, unknown>) => ({
              ...c,
              name: String(c.name || '').toUpperCase().trim(),
            }))
          : [],
      };
      persistAppConfig(nextConfig);
    }
  } catch {
    // ignore missing table
  }

  try {
    const logRes = db.exec(
      'SELECT log_id, invoice_no, sof, tx_date, kategori, adj_status, adj_status_label, adjusted_amount, mdr_impact, pic_name, pic_role, updated_at, notes, attachment_name, attachment_data FROM adjustment_audit_log'
    );
    if (logRes.length && logRes[0].values.length) {
      for (const row of logRes[0].values) {
        const entry: AdjustmentLogEntry = {
          logId: String(row[0]),
          key: `${String(row[2])}|${String(row[1])}`,
          invoice_no: String(row[1]),
          sof: String(row[2]),
          tx_date: String(row[3]),
          kategori: (String(row[4]) as 'SUBSIDI' | 'NON_SUBSIDI') || 'SUBSIDI',
          adjStatus: String(row[5]) as AdjustmentLogEntry['adjStatus'],
          adjStatusLabel: String(row[6]),
          adjustedAmount: Number(row[7]) || 0,
          mdrImpact: Number(row[8]) || 0,
          picName: String(row[9]),
          picRole: String(row[10]),
          updatedAt: String(row[11]),
          notes: String(row[12]),
          attachmentName: String(row[13] || ''),
          attachmentData: String(row[14] || ''),
        };
        if (!nextLog.some(x => x.logId === entry.logId)) {
          nextLog.push(entry);
        }
      }
    }
  } catch {
    // ignore missing table
  }

  let importedCount = 0;
  const importedRecords: DbHistoryRecord[] = [];
  const res = db.exec(
    'SELECT id, saved_at, period_label, start_date, end_date, sof_filter, tot_tj, tot_partner, tot_selisih, tot_mdr_partner, mismatch_count, snapshot_json FROM recon_sessions'
  );
  if (res.length && res[0].values.length) {
    for (const row of res[0].values) {
      const rec: DbHistoryRecord = {
        id: String(row[0]),
        savedAt: String(row[1]),
        periodLabel: String(row[2]),
        sDate: String(row[3]),
        eDate: String(row[4]),
        sofFilter: String(row[5]),
        totTj: Number(row[6]) || 0,
        totPt: Number(row[7]) || 0,
        totSelisih: Number(row[8]) || 0,
        totMdrPt: Number(row[9]) || 0,
        mismatchCount: Number(row[10]) || 0,
        snapshot: JSON.parse(String(row[11])),
      };
      await dbPut(rec);
      importedRecords.push(rec);
      importedCount++;
    }
  }
  db.close();
  return {config: nextConfig, adjustmentHistoryLog: nextLog, importedCount, importedRecords};
}
