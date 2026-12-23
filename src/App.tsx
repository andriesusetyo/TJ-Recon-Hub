import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  History,
  Menu,
  Paperclip,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Table2,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import {
  ADJ_STATUS_META,
  AdjStatusType,
  AdjustmentLogEntry,
  AppConfig,
  DbHistoryRecord,
  DEFAULT_BAR_PROFILES,
  DEFAULT_CONFIG,
  DiffItem,
  FileScanLog,
  ImportReport,
  ManualAdjustment,
  RawRekKoran,
  RawTransaction,
  TjSupportRecord,
} from './types/recon';
import {calcMdr, fmtNum, fmtRp} from './utils/formatters';
import {
  downloadImportReportExcel,
  mergeAccumulatedData,
  scanTransactionFiles,
} from './utils/parsers';
import {
  computeReconState,
  downloadExcel6Sheet,
  downloadFilteredDiffExcel,
} from './utils/reconcile';
import {
  clearActiveWorkspace,
  dbDelete,
  dbGetAll,
  dbPut,
  deserializeImportReport,
  exportSQLiteFile,
  getSqlEngine,
  importSQLiteBuffer,
  loadActiveWorkspace,
  loadAdjustmentHistoryLog,
  loadAppConfig,
  loadManualAdjustments,
  persistAppConfig,
  persistManualAdjustments,
  saveActiveWorkspace,
  serializeImportReport,
} from './utils/storage';
import {AdjustmentModal} from './components/AdjustmentModal';
import {AttachmentPreviewModal} from './components/AttachmentPreviewModal';
import {BarGeneratorTab} from './components/BarGeneratorTab';
import {DailyBarChart} from './components/DailyBarChart';
import {DatabaseTab} from './components/DatabaseTab';
import {DataTable} from './components/DataTable';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {SettingsTab} from './components/SettingsTab';

type TabId =
  | 'tab-overview'
  | 'tab-daily'
  | 'tab-diff'
  | 'tab-bar'
  | 'tab-journal'
  | 'tab-db'
  | 'tab-settings';

interface ToastMessage {
  id: number;
  text: string;
  isError?: boolean;
}

const MONEY_COLS = [
  'REG_Nominal',
  'SHT_Nominal',
  'ASS_Nominal',
  'RTS_Nominal',
  'ORF_Nominal',
  'ODJ_Nominal',
  'TJ_Total_Nominal',
  'MDR_TJ',
  'Partner_Nominal',
  'MDR_Partner',
  'Selisih_Nominal',
  'Selisih_MDR',
  'Rek_Koran_Masuk',
  'Selisih_Pelimpahan_H1',
  'TJ_Subsidi',
  'TJ_Non_Subsidi',
  'Partner_Total_Nominal',
  'MDR_Dibayar_TJ',
  'Debit',
  'Kredit',
  'app_amt',
  'partner_amt',
  'diff_amt',
];

const INT_COLS = [
  'REG_Trx',
  'SHT_Trx',
  'ASS_Trx',
  'RTS_Trx',
  'ORF_Trx',
  'ODJ_Trx',
  'TJ_Total_Trx',
  'Partner_Trx',
  'Selisih_Trx',
  'TJ_Trx',
];

export default function App() {
  const [appConfig, setAppConfig] = useState<AppConfig>(() => loadAppConfig());
  const [manualAdjustments, setManualAdjustments] = useState<Record<string, ManualAdjustment>>(() =>
    loadManualAdjustments()
  );
  const [adjustmentHistoryLog, setAdjustmentHistoryLog] = useState<AdjustmentLogEntry[]>(() =>
    loadAdjustmentHistoryLog()
  );

  const [rawTxAll, setRawTxAll] = useState<RawTransaction[]>([]);
  const [tjSupportMap, setTjSupportMap] = useState<Map<string, TjSupportRecord>>(() => new Map());
  const [rawRkAll, setRawRkAll] = useState<RawRekKoran[]>([]);
  const [scanLogs, setScanLogs] = useState<FileScanLog[]>([]);
  const [scanElapsed, setScanElapsed] = useState<string>('');
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const [uploadMode, setUploadMode] = useState<'APPEND' | 'REPLACE'>('APPEND');
  const [workspaceUpdatedAt, setWorkspaceUpdatedAt] = useState<string>('');
  const [confirmResetWorkspace, setConfirmResetWorkspace] = useState<boolean>(false);

  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [currentSofFilter, setCurrentSofFilter] = useState<string>('SEMUA SOF');
  const [barSelectedSof, setBarSelectedSof] = useState<string>('');

  const [activeTab, setActiveTab] = useState<TabId>('tab-overview');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const [dbHistory, setDbHistory] = useState<DbHistoryRecord[]>([]);
  const [loadedSnapshot, setLoadedSnapshot] = useState<DbHistoryRecord | null>(null);
  const [sqliteReady, setSqliteReady] = useState<'loading' | 'ready' | 'fallback'>('loading');

  // Diff filters
  const [filterAdjStatus, setFilterAdjStatus] = useState<string>('ALL');
  const [filterReason, setFilterReason] = useState<string>('ALL');
  const [filterPrefix, setFilterPrefix] = useState<string>('ALL');
  const [searchInv, setSearchInv] = useState<string>('');
  const [diffPage, setDiffPage] = useState<number>(1);
  const DIFF_PAGE_SIZE = 100;

  // Modals
  const [editingDiff, setEditingDiff] = useState<DiffItem | null>(null);
  const [previewAttachmentData, setPreviewAttachmentData] = useState<{
    invoiceNo: string;
    fileName: string;
    dataUrl: string;
  } | null>(null);

  // Toast notifications (replaces window.alert)
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const multiFileInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const sidebarSqliteRef = useRef<HTMLInputElement | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts(prev => [...prev, {id, text, isError}]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4500);
  }, []);

  const refreshDbHistory = useCallback(async () => {
    const rows = await dbGetAll();
    setDbHistory(rows);
  }, []);

  useEffect(() => {
    refreshDbHistory();
    getSqlEngine()
      .then(() => setSqliteReady('ready'))
      .catch(() => setSqliteReady('fallback'));

    loadActiveWorkspace().then(ws => {
      if (!ws || (ws.transactions.length === 0 && ws.tjSupportEntries.length === 0)) return;
      setRawTxAll(ws.transactions);
      setTjSupportMap(new Map(ws.tjSupportEntries));
      setRawRkAll(ws.rekKoran || []);
      setScanLogs(ws.scanLogs || []);
      setImportReport(deserializeImportReport(ws.report));
      setWorkspaceUpdatedAt(ws.updatedAt || '');
      const validDates = Array.from(
        new Set(ws.transactions.map(r => r.tx_date).filter(d => d && d.length === 10))
      ).sort();
      if (validDates.length) {
        setStartDate(validDates[0]);
        setEndDate(validDates[validDates.length - 1]);
      }
      const sofs = Array.from(new Set(ws.transactions.map(r => r.sof))).sort();
      if (sofs.length) setBarSelectedSof(prev => (sofs.includes(prev) ? prev : sofs[0]));
    });
  }, [refreshDbHistory]);

  const handleUpdateConfig = useCallback((next: AppConfig) => {
    setAppConfig(next);
    persistAppConfig(next);
  }, []);

  const handleResetWorkspace = useCallback(async () => {
    setRawTxAll([]);
    setTjSupportMap(new Map());
    setRawRkAll([]);
    setScanLogs([]);
    setScanElapsed('');
    setImportReport(null);
    setLoadedSnapshot(null);
    setStartDate('');
    setEndDate('');
    setCurrentSofFilter('SEMUA SOF');
    setBarSelectedSof('');
    setWorkspaceUpdatedAt('');
    setConfirmResetWorkspace(false);
    await clearActiveWorkspace();
    notify('Data transaksi aktif dikosongkan. Penyesuaian manual & arsip riwayat tetap tersimpan.');
  }, [notify]);

  const processFiles = useCallback(
    async (fileList: FileList | null) => {
      const files = Array.from(fileList || []);
      if (!files.length) return;

      const result = await scanTransactionFiles(files, appConfig);
      const hasExisting = rawTxAll.length > 0 || tjSupportMap.size > 0;
      const shouldMerge = uploadMode === 'APPEND' && hasExisting;

      if (result.transactions.length === 0 && result.tjSupportMap.size === 0) {
        notify('Tidak ditemukan file transaksi yang valid pada pilihan tersebut.', true);
        return;
      }

      let finalTx = result.transactions;
      let finalSupport = result.tjSupportMap;
      let finalRk = result.rekKoran;
      let finalLogs = result.logs;
      let finalReport = result.report;
      let addedCount = result.transactions.length;

      if (shouldMerge) {
        const merged = mergeAccumulatedData(
          {
            transactions: rawTxAll,
            tjSupportMap,
            rekKoran: rawRkAll,
            scanLogs,
          },
          {
            transactions: result.transactions,
            tjSupportMap: result.tjSupportMap,
            rekKoran: result.rekKoran,
            scanLogs: result.logs,
            report: result.report,
          }
        );
        finalTx = merged.transactions;
        finalSupport = merged.tjSupportMap;
        finalRk = merged.rekKoran;
        finalLogs = merged.scanLogs;
        finalReport = merged.report;
        addedCount = merged.addedTxCount;
      } else {
        const batchTime = new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
        });
        finalLogs = result.logs.map(l => ({...l, uploadedAt: batchTime}));
      }

      const nowIso = new Date().toISOString();
      setLoadedSnapshot(null);
      setRawTxAll(finalTx);
      setTjSupportMap(finalSupport);
      setRawRkAll(finalRk);
      setScanLogs(finalLogs);
      setScanElapsed(result.elapsedSec);
      setImportReport(finalReport);
      setWorkspaceUpdatedAt(nowIso);
      setConfirmResetWorkspace(false);

      saveActiveWorkspace({
        id: 'current',
        updatedAt: nowIso,
        transactions: finalTx,
        tjSupportEntries: Array.from(finalSupport.entries()),
        rekKoran: finalRk,
        scanLogs: finalLogs,
        report: serializeImportReport(finalReport),
      }).catch(() => {
        // non-fatal if storage quota exceeded
      });

      if (finalTx.length > 0) {
        const validDates = Array.from(
          new Set(finalTx.map(r => r.tx_date).filter(d => d && d.length === 10))
        ).sort();
        if (validDates.length) {
          setStartDate(validDates[0]);
          setEndDate(validDates[validDates.length - 1]);
        }
        const sofs = Array.from(new Set(finalTx.map(r => r.sof))).sort();
        setCurrentSofFilter('SEMUA SOF');
        if (sofs.length) setBarSelectedSof(prev => (sofs.includes(prev) ? prev : sofs[0]));
      }
      setMobileSidebarOpen(false);
      notify(
        shouldMerge
          ? `${result.logs.length} file digabungkan (+${addedCount.toLocaleString('id-ID')} baris baru). Total aktif: ${finalTx.length.toLocaleString('id-ID')} baris.`
          : `${result.logs.length} file terbaca (${finalTx.length.toLocaleString('id-ID')} baris) & tersimpan otomatis dalam ${result.elapsedSec} dtk.`
      );
    },
    [appConfig, notify, rawRkAll, rawTxAll, scanLogs, tjSupportMap, uploadMode]
  );

  const detectedSofs = useMemo(() => {
    if (loadedSnapshot) {
      return loadedSnapshot.snapshot.sofSummary.map(s => String(s.SOF)).filter(Boolean);
    }
    return Array.from(new Set(rawTxAll.map(r => r.sof))).sort();
  }, [loadedSnapshot, rawTxAll]);

  const computedState = useMemo(() => {
    if (loadedSnapshot) return loadedSnapshot.snapshot;
    if (!rawTxAll.length) return null;
    const activeFilter =
      currentSofFilter === 'SEMUA SOF' || detectedSofs.includes(currentSofFilter)
        ? currentSofFilter
        : 'SEMUA SOF';
    return computeReconState(
      rawTxAll,
      rawRkAll,
      manualAdjustments,
      appConfig,
      startDate,
      endDate,
      activeFilter,
      tjSupportMap
    );
  }, [loadedSnapshot, rawTxAll, rawRkAll, manualAdjustments, appConfig, startDate, endDate, currentSofFilter, detectedSofs, tjSupportMap]);

  const kpiStats = useMemo(() => {
    if (!computedState) return null;
    const totTj =
      computedState.dailySub.reduce((a, x) => a + x.TJ_Total_Nominal, 0) +
      computedState.dailyNonSub.reduce((a, x) => a + x.TJ_Total_Nominal, 0);
    const totTjTrx =
      computedState.dailySub.reduce((a, x) => a + x.TJ_Total_Trx, 0) +
      computedState.dailyNonSub.reduce((a, x) => a + x.TJ_Total_Trx, 0);
    const totPt =
      computedState.dailySub.reduce((a, x) => a + x.Partner_Nominal, 0) +
      computedState.dailyNonSub.reduce((a, x) => a + x.Partner_Nominal, 0);
    const totPtTrx =
      computedState.dailySub.reduce((a, x) => a + x.Partner_Trx, 0) +
      computedState.dailyNonSub.reduce((a, x) => a + x.Partner_Trx, 0);
    const totMdrTj =
      computedState.dailySub.reduce((a, x) => a + x.MDR_TJ, 0) +
      computedState.dailyNonSub.reduce((a, x) => a + x.MDR_TJ, 0);
    const totMdrPt =
      computedState.dailySub.reduce((a, x) => a + x.MDR_Partner, 0) +
      computedState.dailyNonSub.reduce((a, x) => a + x.MDR_Partner, 0);

    const totSelisih = totTj - totPt;
    const totSelisihMdr = totMdrTj - totMdrPt;
    const openMismatchCount = computedState.diffList.filter(d => Math.abs(d.diff_amt) > 0.01).length;
    const resolvedCount = computedState.diffList.filter(
      d => d.adj_status && d.adj_status !== 'INFO_IGNORED'
    ).length;

    return {
      totTj,
      totTjTrx,
      totPt,
      totPtTrx,
      totMdrTj,
      totMdrPt,
      totSelisih,
      totSelisihMdr,
      openMismatchCount,
      resolvedCount,
      isKlop: openMismatchCount === 0 && Math.abs(totSelisih) < 0.01,
      isMdrKlop: Math.abs(totSelisihMdr) < 0.01,
    };
  }, [computedState]);

  const diffReasons = useMemo(
    () =>
      computedState ? Array.from(new Set(computedState.diffList.map(d => d.keterangan))).sort() : [],
    [computedState]
  );

  const diffPrefixes = useMemo(
    () =>
      computedState ? Array.from(new Set(computedState.diffList.map(d => d.prefix))).sort() : [],
    [computedState]
  );

  const filteredDiffList = useMemo(() => {
    if (!computedState) return [];
    const q = searchInv.trim().toLowerCase();
    return computedState.diffList.filter(d => {
      if (filterAdjStatus === 'UNRESOLVED' && (d.adj_status !== '' || Math.abs(d.diff_amt) < 0.01)) {
        return false;
      }
      if (filterAdjStatus === 'RESOLVED' && (!d.adj_status || d.adj_status === 'INFO_IGNORED')) {
        return false;
      }
      if (filterReason !== 'ALL' && d.keterangan !== filterReason) return false;
      if (filterPrefix !== 'ALL' && d.prefix !== filterPrefix) return false;
      if (
        q &&
        !d.invoice_no.toLowerCase().includes(q) &&
        !d.adj_pic.toLowerCase().includes(q) &&
        !d.tj_support_status.toLowerCase().includes(q) &&
        !d.keterangan.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [computedState, filterAdjStatus, filterReason, filterPrefix, searchInv]);

  const diffTotalPages = Math.max(1, Math.ceil(filteredDiffList.length / DIFF_PAGE_SIZE));
  const safeDiffPage = Math.min(diffPage, diffTotalPages);
  const visibleDiffList = useMemo(() => {
    if (filteredDiffList.length <= DIFF_PAGE_SIZE) return filteredDiffList;
    const start = (safeDiffPage - 1) * DIFF_PAGE_SIZE;
    return filteredDiffList.slice(start, start + DIFF_PAGE_SIZE);
  }, [filteredDiffList, safeDiffPage]);

  useEffect(() => {
    setDiffPage(1);
  }, [filterAdjStatus, filterReason, filterPrefix, searchInv, currentSofFilter, startDate, endDate]);

  const handleSaveAdjustment = (payload: {
    adjStatus: AdjStatusType;
    adjustedAmount: number;
    picName: string;
    picRole: string;
    notes: string;
    attachmentName: string;
    attachmentData: string;
  }) => {
    if (!editingDiff) return;
    const meta = ADJ_STATUS_META[payload.adjStatus];
    const mdrImpact = meta.chargeMdr
      ? calcMdr(payload.adjustedAmount, editingDiff.sof, appConfig)
      : 0;
    const nowIso = new Date().toISOString();

    const record: ManualAdjustment = {
      key: editingDiff.key,
      invoice_no: editingDiff.invoice_no,
      sof: editingDiff.sof,
      tx_date: editingDiff.tx_date,
      kategori: editingDiff.kategori,
      adjStatus: payload.adjStatus,
      adjStatusLabel: meta.label,
      adjustedAmount: payload.adjustedAmount,
      mdrImpact,
      picName: payload.picName,
      picRole: payload.picRole,
      notes: payload.notes,
      attachmentName: payload.attachmentName,
      attachmentData: payload.attachmentData,
      updatedAt: nowIso,
    };

    const nextAdj = {...manualAdjustments, [editingDiff.key]: record};
    const nextLog: AdjustmentLogEntry[] = [
      {
        logId: 'LOG_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        ...record,
      },
      ...adjustmentHistoryLog,
    ];

    setManualAdjustments(nextAdj);
    setAdjustmentHistoryLog(nextLog);
    persistManualAdjustments(nextAdj, nextLog);
    setEditingDiff(null);
    notify(`Penyesuaian invoice ${editingDiff.invoice_no} berhasil dicatat ke audit log.`);
  };

  const handleRevertAdjustment = (picName: string, picRole: string) => {
    if (!editingDiff) return;
    const nextAdj = {...manualAdjustments};
    delete nextAdj[editingDiff.key];
    const nextLog: AdjustmentLogEntry[] = [
      {
        logId: 'LOG_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        key: editingDiff.key,
        invoice_no: editingDiff.invoice_no,
        sof: editingDiff.sof,
        tx_date: editingDiff.tx_date,
        kategori: editingDiff.kategori,
        adjStatus: 'REVERTED',
        adjStatusLabel: 'Pembatalan Penyesuaian (Dikembalikan ke Data Awal)',
        adjustedAmount: 0,
        mdrImpact: 0,
        picName,
        picRole,
        notes: 'Penyesuaian manual dibatalkan oleh petugas.',
        attachmentName: '',
        attachmentData: '',
        updatedAt: new Date().toISOString(),
      },
      ...adjustmentHistoryLog,
    ];

    setManualAdjustments(nextAdj);
    setAdjustmentHistoryLog(nextLog);
    persistManualAdjustments(nextAdj, nextLog);
    setEditingDiff(null);
    notify(`Penyesuaian invoice ${editingDiff.invoice_no} dibatalkan.`);
  };

  const handleLoadSnapshot = useCallback(
    (record: DbHistoryRecord, customToast?: string) => {
      setLoadedSnapshot(record);
      setCurrentSofFilter(record.sofFilter);
      const snapSofs = record.snapshot.sofSummary.map(s => String(s.SOF)).filter(Boolean);
      setBarSelectedSof(record.sofFilter !== 'SEMUA SOF' ? record.sofFilter : snapSofs[0] || '');
      setDiffPage(1);
      setActiveTab('tab-overview');
      setMobileSidebarOpen(false);
      notify(
        customToast ||
          `Arsip ${record.periodLabel} (${record.sofFilter}) ditampilkan di Dashboard & Matriks Harian.`
      );
    },
    [notify]
  );

  const handleExitSnapshot = useCallback(() => {
    setLoadedSnapshot(null);
    const liveSofs = Array.from(new Set(rawTxAll.map(r => r.sof))).sort();
    setCurrentSofFilter('SEMUA SOF');
    setBarSelectedSof(liveSofs[0] || '');
    setDiffPage(1);
    notify(
      rawTxAll.length > 0
        ? 'Kembali ke data transaksi aktif.'
        : 'Tampilan arsip ditutup. Silakan muat data atau pilih arsip lain.'
    );
  }, [notify, rawTxAll]);

  const handleSaveToDb = async () => {
    if (!computedState || !kpiStats || loadedSnapshot) return;
    const id = `${computedState.sofFilter}_${computedState.sDate}_${computedState.eDate}`;
    const record: DbHistoryRecord = {
      id,
      savedAt: new Date().toISOString(),
      periodLabel: computedState.periodLabel,
      sDate: computedState.sDate,
      eDate: computedState.eDate,
      sofFilter: computedState.sofFilter,
      totTj: kpiStats.totTj,
      totPt: kpiStats.totPt,
      totSelisih: kpiStats.totSelisih,
      totMdrPt: kpiStats.totMdrPt,
      mismatchCount: kpiStats.openMismatchCount,
      snapshot: computedState,
    };
    await dbPut(record);
    await refreshDbHistory();
    notify(`Arsip rekonsiliasi (${computedState.periodLabel} · ${computedState.sofFilter}) disimpan.`);
  };

  const handleExportSqlite = async () => {
    try {
      await exportSQLiteFile(appConfig, adjustmentHistoryLog);
      notify('File database SQLite (.sqlite) berhasil diunduh.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat file SQLite.', true);
    }
  };

  const handleImportSqliteBuffer = async (buf: ArrayBuffer, fileName: string) => {
    try {
      const res = await importSQLiteBuffer(buf, appConfig, adjustmentHistoryLog);
      setAppConfig(res.config);
      setAdjustmentHistoryLog(res.adjustmentHistoryLog);
      persistManualAdjustments(manualAdjustments, res.adjustmentHistoryLog);
      await refreshDbHistory();
      if (res.importedRecords.length === 1) {
        handleLoadSnapshot(
          res.importedRecords[0],
          `File ${fileName} dimuat & sesi ${res.importedRecords[0].periodLabel} ditampilkan di Dashboard.`
        );
      } else {
        setActiveTab('tab-db');
        notify(
          `Berhasil memuat ${res.importedCount} sesi rekonsiliasi dari ${fileName}. Klik "Tampilkan di Dashboard" pada sesi yang diinginkan.`
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membaca file SQLite.', true);
    }
  };

  const handleImportSqlite = async (file: File) => {
    const buf = await file.arrayBuffer();
    await handleImportSqliteBuffer(buf, file.name);
  };

  const handleExportJson = async () => {
    const rows = await dbGetAll();
    const payload = {
      exportedAt: new Date().toISOString(),
      config: appConfig,
      manualAdjustments,
      adjustmentHistoryLog,
      history: rows,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `TJ_ReconHub_Backup_Full_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    notify('Backup JSON lengkap berhasil diunduh.');
  };

  const handleImportJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = async e => {
      try {
        const data = JSON.parse(String(e.target?.result || '{}'));
        if (data.config) {
          const nextCfg: AppConfig = {
            mdrRates: {...DEFAULT_CONFIG.mdrRates, ...(data.config.mdrRates || {})},
            barProfiles: {
              ...JSON.parse(JSON.stringify(DEFAULT_BAR_PROFILES)),
              ...(data.config.barProfiles || {}),
            },
            customSofs: Array.isArray(data.config.customSofs)
              ? data.config.customSofs.map((c: Record<string, unknown>) => ({
                  ...c,
                  name: String(c.name || '').toUpperCase().trim(),
                }))
              : [],
          };
          handleUpdateConfig(nextCfg);
        }
        const mergedAdj = data.manualAdjustments
          ? {...manualAdjustments, ...data.manualAdjustments}
          : manualAdjustments;
        const mergedLog = [...adjustmentHistoryLog];
        if (Array.isArray(data.adjustmentHistoryLog)) {
          for (const entry of data.adjustmentHistoryLog as AdjustmentLogEntry[]) {
            if (!mergedLog.some(x => x.logId === entry.logId)) {
              mergedLog.push(entry);
            }
          }
        }
        setManualAdjustments(mergedAdj);
        setAdjustmentHistoryLog(mergedLog);
        persistManualAdjustments(mergedAdj, mergedLog);

        if (Array.isArray(data.history)) {
          for (const item of data.history as DbHistoryRecord[]) {
            if (item.id && item.snapshot) await dbPut(item);
          }
          await refreshDbHistory();
        }
        notify('Backup konfigurasi, log penyesuaian, & riwayat berhasil dipulihkan.');
      } catch (err) {
        notify(
          'File JSON tidak valid: ' + (err instanceof Error ? err.message : String(err)),
          true
        );
      }
    };
    reader.readAsText(file);
  };

  const handleDeleteSnapshot = async (id: string) => {
    await dbDelete(id);
    if (loadedSnapshot?.id === id) setLoadedSnapshot(null);
    await refreshDbHistory();
    notify('Arsip rekonsiliasi dihapus.');
  };

  const handleClearHistory = async () => {
    const rows = await dbGetAll();
    for (const r of rows) await dbDelete(r.id);
    setLoadedSnapshot(null);
    await refreshDbHistory();
    notify('Seluruh riwayat rekonsiliasi dikosongkan.');
  };

  const importSummaryMetrics = useMemo(() => {
    if (!importReport) return null;
    const skipRows = Array.from(importReport.skipCounts.values());
    const skipTotal = skipRows.reduce((a, x) => a + x.Jumlah_Baris, 0);
    const assumedRows = Array.from(importReport.assumedGroups.values());
    const hasIssues =
      skipTotal > 0 || importReport.dupSame > 0 || importReport.dupDiff > 0 || importReport.assumedCount > 0;
    return {skipRows, skipTotal, assumedRows, hasIssues};
  }, [importReport]);

  const navTabs: Array<{id: TabId; label: string; icon: React.ReactNode; count?: string}> = [
    {id: 'tab-overview', label: 'Ringkasan', icon: <TrendingUp className="h-3.5 w-3.5" />},
    {id: 'tab-daily', label: 'Matriks Harian', icon: <Table2 className="h-3.5 w-3.5" />},
    {
      id: 'tab-diff',
      label: 'Audit Selisih',
      icon: <Scale className="h-3.5 w-3.5" />,
      count: kpiStats ? `${fmtNum(kpiStats.openMismatchCount)} Open` : undefined,
    },
    {id: 'tab-bar', label: 'Berita Acara', icon: <FileText className="h-3.5 w-3.5" />},
    {id: 'tab-journal', label: 'SOF & Jurnal', icon: <BookOpen className="h-3.5 w-3.5" />},
    {
      id: 'tab-db',
      label: 'Database SQLite',
      icon: <Database className="h-3.5 w-3.5" />,
      count: String(dbHistory.length),
    },
    {id: 'tab-settings', label: 'Pengaturan', icon: <Settings className="h-3.5 w-3.5" />},
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-sm font-extrabold text-white">
            TJ
          </div>
          <div>
            <div className="text-sm font-extrabold leading-tight text-slate-900">TJ ReconHub</div>
            <div className="text-[11px] font-medium text-slate-500">Audit, SQLite &amp; BAR</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(false)}
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 1. Sumber Data */}
      <div className="border-t border-slate-200 pt-3 space-y-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
          1. Sumber Data Transaksi
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setUploadMode('APPEND')}
            className={`rounded-md px-2 py-1 transition-colors cursor-pointer ${
              uploadMode === 'APPEND'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
            title="Gabungkan data file baru dengan data hari-hari sebelumnya"
          >
            Gabung Harian
          </button>
          <button
            type="button"
            onClick={() => setUploadMode('REPLACE')}
            className={`rounded-md px-2 py-1 transition-colors cursor-pointer ${
              uploadMode === 'REPLACE'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
            title="Ganti seluruh data aktif dengan unggahan baru"
          >
            Ganti Sesi Baru
          </button>
        </div>
        <input
          ref={el => {
            folderInputRef.current = el;
            if (el) {
              el.setAttribute('webkitdirectory', '');
              el.setAttribute('directory', '');
            }
          }}
          type="file"
          multiple
          className="hidden"
          onChange={e => {
            processFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={multiFileInputRef}
          type="file"
          multiple
          accept=".csv,.txt,.xlsx,.xls"
          className="hidden"
          onChange={e => {
            processFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => folderInputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          Pilih Folder Data...
        </button>
        <button
          type="button"
          onClick={() => multiFileInputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          Pilih File (.csv / .txt / .xlsx)
        </button>

        {scanLogs.length === 0 ? (
          <p className="text-xs leading-relaxed text-slate-500">
            Pilih folder atau beberapa file. Mode <strong>Gabung Harian</strong> otomatis menyimpan &amp; mengakumulasi data tiap hari di browser Anda.
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            <p className="text-slate-700">
              <strong>{scanLogs.length} file</strong> aktif ({fmtNum(rawTxAll.length)} baris)
              {scanElapsed ? ` · ${scanElapsed} dtk` : ''}
            </p>
            {workspaceUpdatedAt && (
              <div className="text-[11px] text-emerald-700">
                Tersimpan otomatis ·{' '}
                {new Date(workspaceUpdatedAt).toLocaleString('id-ID', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            )}
            <details className="rounded-lg border border-slate-200 bg-slate-50 p-2">
              <summary className="cursor-pointer font-semibold text-blue-700">
                Lihat rincian file terbaca
              </summary>
              <div className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-[11px] text-slate-700">
                {scanLogs.map((l, i) => (
                  <div key={i}>
                    • <strong>{l.file}</strong> — {l.jenis} ({l.baris})
                    {l.uploadedAt ? ` · ${l.uploadedAt}` : ''}
                  </div>
                ))}
              </div>
            </details>

            {importReport && importSummaryMetrics && (
              <div
                className={`rounded-lg border p-2 text-[11px] ${
                  importSummaryMetrics.hasIssues
                    ? 'border-amber-300 bg-amber-50 text-amber-950'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                {!importSummaryMetrics.hasIssues ? (
                  <div>Semua baris paid bersih tanpa duplikat atau skip.</div>
                ) : (
                  <div className="space-y-1">
                    <div className="font-bold">Kualitas Import — perlu dicek</div>
                    {importReport.assumedCount > 0 && (
                      <div>
                        <strong>{fmtNum(importReport.assumedCount)}</strong> prefix diasumsikan
                      </div>
                    )}
                    {(importReport.dupDiff > 0 || importReport.dupSame > 0) && (
                      <div>
                        Duplikat: {importReport.dupSame} identik,{' '}
                        <strong className="text-red-700">{importReport.dupDiff} nominal beda</strong>
                      </div>
                    )}
                    {importSummaryMetrics.skipTotal > 0 && (
                      <div>
                        <strong>{fmtNum(importSummaryMetrics.skipTotal)}</strong> baris dilewati
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => downloadImportReportExcel(importReport)}
                      className="mt-1 inline-flex items-center gap-1 rounded border border-amber-400 bg-white px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      Laporan Import (.xlsx)
                    </button>
                  </div>
                )}
                {importReport.tjSupportCount > 0 && (
                  <div className="mt-1.5 border-t border-slate-200/80 pt-1.5 text-slate-700">
                    <div>
                      <strong>{fmtNum(importReport.tjSupportCount)}</strong> baris TJ non-paid disimpan sebagai data pendukung:
                    </div>
                    <div className="font-mono-num text-[10px] text-slate-600">
                      {Object.entries(importReport.tjSupportBreakdown)
                        .map(([st, cnt]) => `${st.toUpperCase()}: ${fmtNum(cnt)}`)
                        .join(' · ')}
                    </div>
                  </div>
                )}
              </div>
            )}

            {!confirmResetWorkspace ? (
              <button
                type="button"
                onClick={() => setConfirmResetWorkspace(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                Reset Data Bulan / Sesi Aktif
              </button>
            ) : (
              <div className="rounded-lg border border-red-300 bg-red-50 p-2 text-[11px]">
                <div className="font-semibold text-red-900 mb-1.5">
                  Kosongkan transaksi aktif di layar? (Arsip &amp; Audit tetap aman)
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleResetWorkspace}
                    className="flex-1 rounded bg-red-600 px-2 py-1 font-semibold text-white hover:bg-red-700 cursor-pointer"
                  >
                    Ya, Kosongkan
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetWorkspace(false)}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Filter Tanggal */}
      {rawTxAll.length > 0 && !loadedSnapshot && (
        <div className="border-t border-slate-200 pt-3 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            2. Filter Periode Tanggal
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-0.5 block text-[11px] text-slate-500">Dari</label>
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-0.5 block text-[11px] text-slate-500">Sampai</label>
              <input
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              />
            </div>
          </div>
        </div>
      )}

      {/* 3. Database Lokal & SQLite */}
      <div className="border-t border-slate-200 pt-3 space-y-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
          3. Database Lokal &amp; SQLite
        </div>
        <button
          type="button"
          disabled={!computedState || Boolean(loadedSnapshot)}
          onClick={handleSaveToDb}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <History className="h-3.5 w-3.5" />
          Simpan ke Database Riwayat
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={handleExportSqlite}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-violet-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-800 cursor-pointer"
          >
            <Database className="h-3 w-3" />
            Unduh .sqlite
          </button>
          <input
            ref={sidebarSqliteRef}
            type="file"
            accept=".sqlite,.db,.sqlite3"
            className="hidden"
            onChange={e => {
              const f = e.target.files?.[0];
              if (f) handleImportSqlite(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => sidebarSqliteRef.current?.click()}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <FolderOpen className="h-3 w-3" />
            Buka .sqlite
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-3 w-3" />
            Backup JSON
          </button>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={e => {
              const f = e.target.files?.[0];
              if (f) handleImportJson(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Upload className="h-3 w-3" />
            Restore JSON
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab('tab-db');
            setMobileSidebarOpen(false);
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
        >
          <Cloud className="h-3.5 w-3.5" />
          Sinkronisasi Google Drive
        </button>

        <div className="space-y-1 pt-1 text-[11px] text-slate-600">
          <div className="flex items-center justify-between">
            <span>Arsip Riwayat</span>
            <span className="font-mono-num font-semibold text-slate-900">{dbHistory.length} sesi</span>
          </div>
          <div className="flex items-center justify-between">
            <span>SQLite Engine</span>
            <span
              className={`font-semibold ${
                sqliteReady === 'ready' ? 'text-emerald-700' : 'text-slate-600'
              }`}
            >
              {sqliteReady === 'ready'
                ? 'Siap Offline'
                : sqliteReady === 'loading'
                ? 'Memuat...'
                : 'IndexedDB Mode'}
            </span>
          </div>
        </div>
      </div>

      {/* 4. Aturan Perjanjian MDR */}
      <div className="mt-auto border-t border-slate-200 pt-3">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
          Aturan Perjanjian MDR
        </div>
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-2.5 text-[11px] leading-relaxed text-blue-950">
          <div>
            <strong>Subsidi:</strong> REG, SHT, ASS
          </div>
          <div>
            <strong>Non-Subsidi:</strong> RTS, ORF, ODJ
          </div>
          <div className="mt-1">
            <strong>Kewajiban MDR:</strong> Dibayarkan oleh TJ atas transaksi yang{' '}
            <strong>sukses settled &amp; dibayarkan ke TJ</strong> (incl. PPN).
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[290px] shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside className="relative z-10 w-[290px] max-w-[85vw] overflow-y-auto bg-white shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean 3-Zone Top Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden cursor-pointer"
              aria-label="Buka Menu Sumber Data"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-base font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              TJ ReconHub Pro
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setActiveTab('tab-bar')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5" />
              Buat BAR
            </button>
            <button
              type="button"
              disabled={!computedState}
              onClick={() => computedState && downloadExcel6Sheet(computedState, adjustmentHistoryLog)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Ekspor Excel (6 Sheet)
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 p-4 sm:p-6">
          {/* Hero Summary Banner */}
          <section className="rounded-xl bg-gradient-to-br from-slate-900 via-blue-950 to-sky-800 px-6 py-5 text-white">
            <div className="text-xs font-medium text-sky-200">
              Rekonsiliasi Multi-SOF Transjakarta · Audit Penyesuaian · SQLite Offline · Generator BAR
            </div>
            <h1 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl text-balance">
              Dashboard Rekonsiliasi Multi-SOF Transjakarta
            </h1>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-200 sm:text-sm">
              Penyesuaian manual selisih dengan lampiran bukti &amp; jejak audit PIC, sinkronisasi otomatis ke jurnal &amp; SQLite, serta penerbitan Berita Acara Rekonsiliasi (BAR) siap tanda tangan.
            </p>
          </section>

          {/* Navigation Tabs */}
          <nav
            aria-label="Navigasi Modul"
            className="flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-200/80 p-1"
          >
            {navTabs.map(t => {
              const isActive = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                  {t.count !== undefined && (
                    <span className="font-mono-num text-[11px] text-slate-500">({t.count})</span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Banner Mode Arsip SQLite / Riwayat */}
          {loadedSnapshot && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-950">
              <div className="flex items-center gap-2.5">
                <Database className="h-4 w-4 shrink-0 text-blue-700" />
                <div>
                  <span className="font-bold">Menampilkan Arsip Tersimpan (Read-Only):</span>{' '}
                  <span className="font-mono-num font-semibold">{loadedSnapshot.periodLabel}</span> ·{' '}
                  Filter: <strong>{loadedSnapshot.sofFilter}</strong> · Disimpan{' '}
                  {new Date(loadedSnapshot.savedAt).toLocaleString('id-ID')}
                </div>
              </div>
              <button
                type="button"
                onClick={handleExitSnapshot}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-semibold text-blue-900 hover:bg-blue-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                {rawTxAll.length > 0 ? 'Kembali ke Data Transaksi Aktif' : 'Tutup Tampilan Arsip'}
              </button>
            </div>
          )}

          {/* SOF Filter & Active Period Bar */}
          {computedState && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {loadedSnapshot ? (
                  <span className="rounded-lg border border-slate-900 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap">
                    {loadedSnapshot.sofFilter}
                  </span>
                ) : (
                  ['SEMUA SOF', ...detectedSofs].map(sof => {
                    const active = sof === currentSofFilter;
                    return (
                      <button
                        key={sof}
                        type="button"
                        onClick={() => setCurrentSofFilter(sof)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {sof}
                      </button>
                    );
                  })
                )}
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                <span className="font-mono-num">{computedState.periodLabel}</span>
              </div>
            </div>
          )}

          {/* 4 KPI Cards */}
          {kpiStats && (
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-slate-200 border-t-4 border-t-blue-600 bg-white p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Total Aplikasi TJ (Final Adj)
                </div>
                <div className="mt-1.5 text-xl font-extrabold font-mono-num text-slate-900">
                  {fmtRp(kpiStats.totTj)}
                </div>
                <div className="mt-1 text-xs font-medium text-slate-500 font-mono-num">
                  {fmtNum(kpiStats.totTjTrx)} Tiket · Est. MDR TJ: <strong className="text-slate-700">{fmtRp(kpiStats.totMdrTj)}</strong>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 border-t-4 border-t-teal-600 bg-white p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Settled &amp; Dibayarkan ke TJ
                </div>
                <div className="mt-1.5 text-xl font-extrabold font-mono-num text-slate-900">
                  {fmtRp(kpiStats.totPt)}
                </div>
                <div className="mt-1 text-xs font-medium text-slate-500 font-mono-num">
                  {fmtNum(kpiStats.totPtTrx)} Tiket · <strong className="text-slate-700">MDR Dibayar TJ: {fmtRp(kpiStats.totMdrPt)}</strong>
                </div>
              </div>

              <div
                className={`rounded-xl border border-slate-200 border-t-4 bg-white p-4 ${
                  kpiStats.isKlop ? 'border-t-emerald-600' : 'border-t-red-600'
                }`}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Selisih Pokok Tersisa (Open)
                </div>
                <div className="mt-1.5 text-xl font-extrabold font-mono-num text-slate-900">
                  {fmtRp(kpiStats.totSelisih)}
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  {kpiStats.isKlop ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5" /> KLOP 100% (0 Open)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5" /> {fmtNum(kpiStats.openMismatchCount)} Open
                    </span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{fmtNum(kpiStats.resolvedCount)} Disesuaikan</span>
                </div>
              </div>

              <div
                className={`rounded-xl border border-slate-200 border-t-4 bg-white p-4 ${
                  kpiStats.isMdrKlop ? 'border-t-emerald-600' : 'border-t-amber-600'
                }`}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Selisih Basis MDR (TJ vs Settled)
                </div>
                <div className="mt-1.5 text-xl font-extrabold font-mono-num text-slate-900">
                  {fmtRp(kpiStats.totSelisihMdr)}
                </div>
                <div className="mt-1 text-xs font-medium">
                  {kpiStats.isMdrKlop ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Basis MDR Klop 100%
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5" /> Ada Selisih Basis MDR
                    </span>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* TAB 1: OVERVIEW */}
          {activeTab === 'tab-overview' && (
            <div className="space-y-4">
              {!computedState ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-base font-bold text-slate-900">
                      Panduan Penggunaan TJ ReconHub Pro
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => folderInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Pilih Folder Data
                      </button>
                      <button
                        type="button"
                        onClick={() => multiFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        Pilih File Transaksi
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3 text-xs leading-relaxed text-slate-600">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <div className="mb-1.5 font-bold text-slate-900">
                        1. Pindai Folder / File Data Mentah
                      </div>
                      Klik <strong>Pilih Folder Data</strong> di panel kiri (atau pilih file di perangkat mobile). File Metabase TJ (<code>.csv</code>), GoPay (<code>.csv</code>), BLU (<code>.txt</code>), Kredivo (<code>.xlsx</code>), maupun SOF custom otomatis terdeteksi.
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <div className="mb-1.5 font-bold text-slate-900">
                        2. Tindak Lanjut Selisih &amp; Jejak Audit
                      </div>
                      Buka tab <strong>Audit Selisih</strong> untuk menindaklanjuti invoice selisih dengan 5 pilihan status, melampirkan bukti (PDF/Gambar), serta mencatat PIC &amp; kronologi yang otomatis mengoreksi kewajiban MDR TJ.
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <div className="mb-1.5 font-bold text-slate-900">
                        3. Terbitkan Berita Acara Rekonsiliasi
                      </div>
                      Buka tab <strong>Berita Acara</strong> untuk menghasilkan surat BAR resmi dengan terbilang rupiah otomatis, detail PKS, blok tanda tangan, dan lampiran audit dalam format <strong>Word (.doc)</strong> maupun <strong>Cetak PDF</strong>.
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
                      <h2 className="mb-3 text-sm font-bold text-slate-900">
                        Tren Nominal Harian: Aplikasi TJ (Adjusted) vs Settlement Partner (Adjusted)
                      </h2>
                      <DailyBarChart
                        dailySub={computedState.dailySub}
                        dailyNonSub={computedState.dailyNonSub}
                      />
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
                      <h2 className="mb-3 text-sm font-bold text-slate-900">
                        Komposisi Pendapatan per Layanan (Prefix)
                      </h2>
                      <DataTable
                        rows={computedState.prefixSummary.map(p => ({
                          Kategori: p.kategori,
                          Prefix: p.prefix,
                          Tiket: p.tiket,
                          Nominal_TJ_Adj: p.nominal,
                          Est_MDR_TJ: p.mdr,
                        }))}
                        moneyCols={['Nominal_TJ_Adj', 'Est_MDR_TJ']}
                        intCols={['Tiket']}
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h2 className="mb-3 text-sm font-bold text-slate-900">
                      Ringkasan Rekonsiliasi &amp; Kewajiban MDR Dibayarkan TJ (Setelah Penyesuaian)
                    </h2>
                    <DataTable
                      rows={computedState.sofSummary}
                      moneyCols={MONEY_COLS}
                      intCols={INT_COLS}
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: MATRIKS HARIAN */}
          {activeTab === 'tab-daily' && (
            <div className="space-y-4">
              {!computedState ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                  Silakan muat data transaksi terlebih dahulu untuk melihat matriks harian.
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h2 className="mb-3 text-sm font-bold text-slate-900">
                      A. Matriks Harian — Tiket Subsidi (REG + SHT + ASS)
                    </h2>
                    <DataTable
                      rows={computedState.dailySub as Array<Record<string, unknown>>}
                      addTotal
                      moneyCols={MONEY_COLS}
                      intCols={INT_COLS}
                    />
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h2 className="mb-3 text-sm font-bold text-slate-900">
                      B. Matriks Harian — Tiket Non-Subsidi (RTS + ORF + ODJ)
                    </h2>
                    <DataTable
                      rows={computedState.dailyNonSub as Array<Record<string, unknown>>}
                      addTotal
                      moneyCols={MONEY_COLS}
                      intCols={INT_COLS}
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 3: AUDIT SELISIH & PENYESUAIAN */}
          {activeTab === 'tab-diff' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">
                    Daftar Invoice Selisih &amp; Tindak Lanjut Manual (Berjejak Audit)
                  </h2>
                  <button
                    type="button"
                    disabled={!filteredDiffList.length || !computedState}
                    onClick={() =>
                      computedState &&
                      downloadFilteredDiffExcel(
                        filteredDiffList,
                        computedState.sDate,
                        computedState.eDate
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Ekspor Daftar Selisih (.xlsx)
                  </button>
                </div>

                <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs leading-relaxed text-blue-950">
                  <strong>Prinsip Kewajiban MDR:</strong> MDR hanya dibayarkan oleh TJ atas transaksi yang{' '}
                  <strong>sukses settled dan dananya dibayarkan ke TJ</strong>. Gunakan tombol{' '}
                  <strong>Tindak Lanjut</strong> pada setiap baris untuk mencatat penyesuaian manual, nama PIC, kronologi, serta mengunggah bukti pendukung (PDF/Gambar).
                </div>

                <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <select
                    value={filterAdjStatus}
                    onChange={e => setFilterAdjStatus(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                  >
                    <option value="ALL">Semua Status Tindak Lanjut</option>
                    <option value="UNRESOLVED">Belum Ditindaklanjuti (Open)</option>
                    <option value="RESOLVED">Sudah Disesuaikan (Adjusted)</option>
                  </select>

                  <select
                    value={filterReason}
                    onChange={e => setFilterReason(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                  >
                    <option value="ALL">
                      Semua Penyebab ({computedState?.diffList.length || 0})
                    </option>
                    {diffReasons.map(r => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>

                  <select
                    value={filterPrefix}
                    onChange={e => setFilterPrefix(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                  >
                    <option value="ALL">Semua Prefix</option>
                    {diffPrefixes.map(p => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={searchInv}
                      onChange={e => setSearchInv(e.target.value)}
                      placeholder="Cari nomor invoice atau PIC..."
                      className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs text-slate-900"
                    />
                  </div>
                </div>

                {!filteredDiffList.length ? (
                  <div className="rounded-lg border border-slate-200 px-4 py-6 text-sm text-slate-500">
                    {computedState
                      ? 'Tidak ada baris selisih yang sesuai filter.'
                      : 'Silakan muat data transaksi terlebih dahulu.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[480px] rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Aksi Audit</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Status Tindak Lanjut</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Tanggal</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">SOF</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Kategori</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Nomor Invoice</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">Nominal TJ</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">Nominal Partner</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">Selisih Akhir</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Penyebab Awal</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Pendukung TJ</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">PIC &amp; Catatan</th>
                          <th className="sticky top-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Bukti</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleDiffList.map(d => {
                          const meta =
                            d.adj_status && d.adj_status !== 'INFO_IGNORED'
                              ? ADJ_STATUS_META[d.adj_status]
                              : null;
                          const statusColor = meta
                            ? meta.tone === 'ok'
                              ? 'text-emerald-700'
                              : meta.tone === 'warn'
                              ? 'text-red-700'
                              : meta.tone === 'amber'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                            : d.adj_status === 'INFO_IGNORED'
                            ? 'text-slate-500'
                            : 'text-red-700';

                          return (
                            <tr key={d.key} className="hover:bg-slate-50">
                              <td className="px-3 py-2 whitespace-nowrap">
                                {loadedSnapshot ? (
                                  <span className="text-slate-400">Arsip</span>
                                ) : d.adj_status === 'INFO_IGNORED' ? (
                                  <span className="text-slate-400">Otomatis</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setEditingDiff(d)}
                                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold text-white cursor-pointer ${
                                      meta
                                        ? 'bg-amber-600 hover:bg-amber-700'
                                        : 'bg-blue-600 hover:bg-blue-700'
                                    }`}
                                  >
                                    <Scale className="h-3 w-3" />
                                    {meta ? 'Ubah' : 'Tindak Lanjut'}
                                  </button>
                                )}
                              </td>
                              <td className={`px-3 py-2 whitespace-nowrap font-semibold ${statusColor}`}>
                                {d.adj_status_label}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap font-mono-num">{d.tx_date}</td>
                              <td className="px-3 py-2 whitespace-nowrap font-bold">{d.sof}</td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {d.kategori} ({d.prefix})
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap font-mono-num font-semibold text-slate-900">
                                {d.invoice_no}
                              </td>
                              <td className="px-3 py-2 text-right font-mono-num whitespace-nowrap">
                                {fmtRp(d.app_amt)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono-num whitespace-nowrap">
                                {fmtRp(d.partner_amt)}
                              </td>
                              <td
                                className={`px-3 py-2 text-right font-mono-num font-bold whitespace-nowrap ${
                                  Math.abs(d.diff_amt) > 0.01 ? 'text-red-600' : 'text-emerald-600'
                                }`}
                              >
                                {fmtRp(d.diff_amt)}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap text-slate-700">
                                {d.keterangan}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap font-mono-num">
                                {d.tj_support_status ? (
                                  <div>
                                    <span
                                      className={`font-semibold ${
                                        d.tj_support_status === 'PENDING'
                                          ? 'text-amber-700'
                                          : 'text-red-700'
                                      }`}
                                    >
                                      {d.tj_support_status} · {fmtRp(d.tj_support_amount)}
                                    </span>
                                    {d.tj_support_date && (
                                      <div className="text-[10px] text-slate-500">
                                        Tgl TJ: {d.tj_support_date}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                              <td className="px-3 py-2 min-w-[190px] text-slate-700">
                                {d.adj_pic !== '-' ? (
                                  <div>
                                    <div className="font-semibold text-slate-900">{d.adj_pic}</div>
                                    <div className="text-[11px] text-slate-600">{d.adj_notes}</div>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {d.adj_attachment_data ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewAttachmentData({
                                        invoiceNo: d.invoice_no,
                                        fileName: d.adj_attachment_name,
                                        dataUrl: d.adj_attachment_data,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                  >
                                    <Paperclip className="h-3 w-3" />
                                    Lihat
                                  </button>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {filteredDiffList.length > DIFF_PAGE_SIZE && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <div className="font-mono-num">
                      Menampilkan {fmtNum((safeDiffPage - 1) * DIFF_PAGE_SIZE + 1)}–
                      {fmtNum(Math.min(safeDiffPage * DIFF_PAGE_SIZE, filteredDiffList.length))} dari{' '}
                      {fmtNum(filteredDiffList.length)} invoice selisih
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeDiffPage <= 1}
                        onClick={() => setDiffPage(p => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Sebelumnya
                      </button>
                      <span className="px-2 font-mono-num font-semibold text-slate-800">
                        Hal {safeDiffPage} / {diffTotalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safeDiffPage >= diffTotalPages}
                        onClick={() => setDiffPage(p => Math.min(diffTotalPages, p + 1))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                      >
                        Berikutnya
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Log Pertanggungjawaban */}
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  Log Pertanggungjawaban &amp; Riwayat Penyesuaian Manual ({adjustmentHistoryLog.length})
                </h3>
                {!adjustmentHistoryLog.length ? (
                  <div className="rounded-lg border border-slate-200 px-4 py-5 text-xs text-slate-500">
                    Belum ada riwayat penyesuaian manual yang dicatat.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[380px] rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr>
                          <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Waktu Input</th>
                          <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">SOF</th>
                          <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Invoice</th>
                          <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Perlakuan Audit</th>
                          <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">Nominal Diakui</th>
                          <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">Dampak MDR TJ</th>
                          <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">PIC &amp; Jabatan</th>
                          <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Catatan Kronologi</th>
                          <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Bukti</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {adjustmentHistoryLog.map(lg => (
                          <tr key={lg.logId} className="hover:bg-slate-50">
                            <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                              {new Date(lg.updatedAt).toLocaleString('id-ID')}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap font-bold">{lg.sof}</td>
                            <td className="px-3 py-2 whitespace-nowrap font-mono-num">{lg.invoice_no}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{lg.adjStatusLabel}</td>
                            <td className="px-3 py-2 text-right font-mono-num whitespace-nowrap">
                              {fmtRp(lg.adjustedAmount)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num whitespace-nowrap">
                              {fmtRp(lg.mdrImpact)}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <div className="font-semibold text-slate-900">{lg.picName}</div>
                              <div className="text-[11px] text-slate-500">{lg.picRole}</div>
                            </td>
                            <td className="px-3 py-2 min-w-[200px] text-slate-700">{lg.notes}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {lg.attachmentData ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewAttachmentData({
                                      invoiceNo: lg.invoice_no,
                                      fileName: lg.attachmentName,
                                      dataUrl: lg.attachmentData,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  <Paperclip className="h-3 w-3" />
                                  {lg.attachmentName}
                                </button>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: GENERATOR BAR */}
          {activeTab === 'tab-bar' && (
            <BarGeneratorTab
              rawTxAll={rawTxAll}
              tjSupportMap={tjSupportMap}
              snapshot={loadedSnapshot ? loadedSnapshot.snapshot : null}
              detectedSofs={detectedSofs}
              selectedSof={barSelectedSof}
              onSelectSof={setBarSelectedSof}
              sDate={loadedSnapshot ? loadedSnapshot.sDate : startDate}
              eDate={loadedSnapshot ? loadedSnapshot.eDate : endDate}
              manualAdjustments={manualAdjustments}
              appConfig={appConfig}
              onNotify={notify}
            />
          )}

          {/* TAB 5: RINGKASAN SOF & JURNAL */}
          {activeTab === 'tab-journal' && (
            <div className="space-y-4">
              {!computedState ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                  Silakan muat data transaksi terlebih dahulu untuk melihat ringkasan SOF dan jurnal akuntansi.
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h2 className="mb-3 text-sm font-bold text-slate-900">
                      Rekapitulasi Lintas SOF &amp; Perbandingan MDR (Sebelum vs Sesudah Penyesuaian)
                    </h2>
                    <DataTable
                      rows={computedState.sofSummary}
                      moneyCols={MONEY_COLS}
                      intCols={INT_COLS}
                    />
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h2 className="mb-3 text-sm font-bold text-slate-900">
                      Draf Jurnal Akuntansi Otomatis (Mencerminkan Penyesuaian Manual)
                    </h2>
                    <DataTable
                      rows={computedState.journalRows}
                      addTotal
                      moneyCols={MONEY_COLS}
                      intCols={INT_COLS}
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 6: DATABASE & SQLITE */}
          {activeTab === 'tab-db' && (
            <DatabaseTab
              dbHistory={dbHistory}
              activeSnapshotId={loadedSnapshot?.id || null}
              appConfig={appConfig}
              adjustmentHistoryLog={adjustmentHistoryLog}
              onLoadSnapshot={handleLoadSnapshot}
              onExportSqlite={handleExportSqlite}
              onImportSqlite={handleImportSqlite}
              onImportSqliteBuffer={handleImportSqliteBuffer}
              onExportJson={handleExportJson}
              onDeleteSnapshot={handleDeleteSnapshot}
              onClearHistory={handleClearHistory}
              onNotify={notify}
            />
          )}

          {/* TAB 7: PENGATURAN */}
          {activeTab === 'tab-settings' && (
            <SettingsTab
              appConfig={appConfig}
              onUpdateConfig={handleUpdateConfig}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <AdjustmentModal
        item={editingDiff}
        existingAdjustment={editingDiff ? manualAdjustments[editingDiff.key] : undefined}
        onClose={() => setEditingDiff(null)}
        onSave={handleSaveAdjustment}
        onRevert={handleRevertAdjustment}
        onError={msg => notify(msg, true)}
      />

      {previewAttachmentData && (
        <AttachmentPreviewModal
          invoiceNo={previewAttachmentData.invoiceNo}
          fileName={previewAttachmentData.fileName}
          dataUrl={previewAttachmentData.dataUrl}
          onClose={() => setPreviewAttachmentData(null)}
        />
      )}

      {/* Offline Indicator */}
      <OfflineIndicator />

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map(t => (
            <div
              key={t.id}
              className={`rounded-lg border px-4 py-2.5 text-xs font-semibold shadow-lg ${
                t.isError
                  ? 'border-red-300 bg-red-600 text-white'
                  : 'border-slate-700 bg-slate-900 text-white'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
