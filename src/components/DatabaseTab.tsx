import React, {useRef, useState} from 'react';
import {Database, Eye, FolderOpen, LayoutDashboard, Play, Trash2, Upload} from 'lucide-react';
import {AdjustmentLogEntry, AppConfig, DbHistoryRecord} from '../types/recon';
import {fmtNum, fmtRp} from '../utils/formatters';
import {buildSqliteDatabaseFromHistory} from '../utils/storage';
import {DataTable} from './DataTable';
import {GoogleDrivePanel} from './GoogleDrivePanel';

interface DatabaseTabProps {
  dbHistory: DbHistoryRecord[];
  activeSnapshotId?: string | null;
  appConfig: AppConfig;
  adjustmentHistoryLog: AdjustmentLogEntry[];
  onLoadSnapshot: (record: DbHistoryRecord) => void;
  onExportSqlite: () => void;
  onImportSqlite: (file: File) => void;
  onImportSqliteBuffer: (buffer: ArrayBuffer, fileName: string) => Promise<void>;
  onExportJson: () => void;
  onDeleteSnapshot: (id: string) => void;
  onClearHistory: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const DatabaseTab: React.FC<DatabaseTabProps> = ({
  dbHistory,
  activeSnapshotId,
  appConfig,
  adjustmentHistoryLog,
  onLoadSnapshot,
  onExportSqlite,
  onImportSqlite,
  onImportSqliteBuffer,
  onExportJson,
  onDeleteSnapshot,
  onClearHistory,
  onNotify,
}) => {
  const sqliteInputRef = useRef<HTMLInputElement | null>(null);
  const [sqlQuery, setSqlQuery] = useState(
    'SELECT invoice_no, sof, adj_status_label, pic_name, pic_role, updated_at, notes, attachment_name FROM adjustment_audit_log ORDER BY updated_at DESC'
  );
  const [sqlRows, setSqlRows] = useState<Array<Record<string, unknown>> | null>(null);
  const [sqlError, setSqlError] = useState<string>('');
  const [selectedSnapshot, setSelectedSnapshot] = useState<DbHistoryRecord | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const runSql = async (preset?: string) => {
    const q = (preset || sqlQuery).trim();
    if (preset) setSqlQuery(preset);
    if (!q) return;
    setSqlError('');
    try {
      const db = await buildSqliteDatabaseFromHistory(appConfig, adjustmentHistoryLog);
      const results = db.exec(q);
      db.close();
      if (!results.length || !results[0].values.length) {
        setSqlRows([]);
        return;
      }
      const cols = results[0].columns;
      const mapped = results[0].values.map(vals => {
        const obj: Record<string, unknown> = {};
        cols.forEach((c, i) => {
          obj[c] = vals[i];
        });
        return obj;
      });
      setSqlRows(mapped);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSqlError(msg);
      setSqlRows(null);
      onNotify('SQL Error: ' + msg, true);
    }
  };

  const moneyCols = [
    'tot_tj',
    'tot_partner',
    'tot_selisih',
    'tot_mdr_partner',
    'app_amt',
    'partner_amt',
    'diff_amt',
    'tj_total_nominal',
    'mdr_tj',
    'partner_total_nominal',
    'mdr_dibayar_tj',
    'selisih_mdr',
    'adjusted_amount',
    'mdr_impact',
    'TJ_Total_Nominal',
    'MDR_TJ',
    'Partner_Total_Nominal',
    'MDR_Dibayar_TJ',
    'Selisih_Nominal',
    'Selisih_MDR',
    'TJ_Subsidi',
    'TJ_Non_Subsidi',
  ];
  const intCols = ['mismatch_count', 'TJ_Trx', 'Partner_Trx'];

  return (
    <div className="space-y-4">
      <GoogleDrivePanel
        appConfig={appConfig}
        adjustmentHistoryLog={adjustmentHistoryLog}
        onImportSqliteBuffer={onImportSqliteBuffer}
        onNotify={onNotify}
      />
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            Arsip Hasil Rekonsiliasi &amp; Jejak Audit Tersimpan (IndexedDB &amp; SQLite)
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExportSqlite}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-800 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5" />
              Unduh Database SQLite (.sqlite)
            </button>
            <input
              ref={sqliteInputRef}
              type="file"
              accept=".sqlite,.db,.sqlite3"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) onImportSqlite(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => sqliteInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Muat File .sqlite
            </button>
            <button
              type="button"
              onClick={onExportJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Backup JSON
            </button>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Kosongkan Riwayat
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1">
                <span className="text-xs font-semibold text-red-800">Hapus semua?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                    setSelectedSnapshot(null);
                  }}
                  className="rounded bg-red-600 px-2 py-0.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Ya
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 border border-slate-300 cursor-pointer"
                >
                  Batal
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-950 leading-relaxed">
          <strong>Struktur Tabel SQLite (<code>db_rekon_tj.sqlite</code>):</strong> Berisi 6 tabel relasional siap audit:
          <code className="mx-1 font-mono-num">recon_sessions</code>,
          <code className="mx-1 font-mono-num">daily_rekap</code>,
          <code className="mx-1 font-mono-num">sof_summary</code>,
          <code className="mx-1 font-mono-num">invoice_differences</code>,
          <code className="mx-1 font-mono-num">adjustment_audit_log</code>, dan
          <code className="mx-1 font-mono-num">app_config</code>.
        </div>

        {!dbHistory.length ? (
          <div className="rounded-lg border border-slate-200 px-4 py-6 text-sm text-slate-500">
            Belum ada arsip rekonsiliasi yang disimpan. Klik <strong>Simpan ke Database Riwayat</strong> di sidebar kiri setelah memproses data.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[420px] rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Waktu Simpan</th>
                  <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Periode</th>
                  <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Filter SOF</th>
                  <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">Total TJ (Adj)</th>
                  <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">Settled ke TJ</th>
                  <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">Selisih Open</th>
                  <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">MDR Dibayar TJ</th>
                  <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">Inv. Open</th>
                  <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dbHistory.map(r => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                      {new Date(r.savedAt).toLocaleString('id-ID')}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap font-semibold text-slate-900">
                      {r.periodLabel}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-700">{r.sofFilter}</td>
                    <td className="px-3 py-2 text-right font-mono-num whitespace-nowrap">{fmtRp(r.totTj)}</td>
                    <td className="px-3 py-2 text-right font-mono-num whitespace-nowrap">{fmtRp(r.totPt)}</td>
                    <td
                      className={`px-3 py-2 text-right font-mono-num font-bold whitespace-nowrap ${
                        Math.abs(r.totSelisih) > 0.01 ? 'text-red-600' : 'text-emerald-600'
                      }`}
                    >
                      {fmtRp(r.totSelisih)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num whitespace-nowrap">{fmtRp(r.totMdrPt)}</td>
                    <td className="px-3 py-2 text-right font-mono-num whitespace-nowrap">{fmtNum(r.mismatchCount)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onLoadSnapshot(r)}
                          className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold text-white cursor-pointer ${
                            activeSnapshotId === r.id
                              ? 'bg-emerald-700 hover:bg-emerald-800'
                              : 'bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          <LayoutDashboard className="h-3 w-3" />
                          {activeSnapshotId === r.id ? 'Sedang Ditampilkan' : 'Tampilkan di Dashboard'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedSnapshot(r)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Eye className="h-3 w-3" />
                          Pratinjau
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedSnapshot?.id === r.id) setSelectedSnapshot(null);
                            onDeleteSnapshot(r.id);
                          }}
                          className="inline-flex items-center rounded border border-red-200 bg-white px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Hapus Arsip"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">Konsol Query SQLite Cepat</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                runSql(
                  'SELECT id, period_label, sof_filter, tot_tj, tot_partner, tot_selisih, tot_mdr_partner, mismatch_count FROM recon_sessions ORDER BY saved_at DESC'
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Sesi Rekon
            </button>
            <button
              type="button"
              onClick={() =>
                runSql(
                  'SELECT invoice_no, sof, adj_status_label, pic_name, pic_role, updated_at, notes, attachment_name FROM adjustment_audit_log ORDER BY updated_at DESC'
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Log Penyesuaian Audit
            </button>
            <button
              type="button"
              onClick={() =>
                runSql(
                  'SELECT session_id, sof, tarif_mdr_pct, tj_total_nominal, partner_total_nominal, mdr_dibayar_tj, selisih_nominal, status FROM sof_summary'
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Ringkasan SOF
            </button>
          </div>
        </div>

        <div className="mb-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={sqlQuery}
            onChange={e => setSqlQuery(e.target.value)}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-num text-xs text-slate-900"
          />
          <button
            type="button"
            onClick={() => runSql()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            Jalankan SQL
          </button>
        </div>

        {sqlError ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            <strong>SQL Error:</strong> {sqlError}
          </div>
        ) : sqlRows === null ? (
          <div className="rounded-lg border border-slate-200 px-3.5 py-3 text-xs text-slate-500">
            Klik <strong>Jalankan SQL</strong> untuk memeriksa isi tabel database SQLite lokal.
          </div>
        ) : (
          <DataTable
            rows={sqlRows}
            moneyCols={moneyCols}
            intCols={intCols}
            emptyMessage="Query berhasil dijalankan, 0 baris dikembalikan."
          />
        )}
      </div>

      {selectedSnapshot && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">
              Arsip Tersimpan: {selectedSnapshot.periodLabel} ({selectedSnapshot.sofFilter})
            </h3>
            <button
              type="button"
              onClick={() => setSelectedSnapshot(null)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Tutup Detail
            </button>
          </div>
          <div className="space-y-4">
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                1. Ringkasan per SOF &amp; Kewajiban MDR Dibayar TJ
              </h4>
              <DataTable
                rows={selectedSnapshot.snapshot?.sofSummary || []}
                moneyCols={moneyCols}
                intCols={intCols}
              />
            </div>
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                2. Daftar Invoice Selisih &amp; Status Audit ({selectedSnapshot.snapshot?.diffList?.length || 0} baris)
              </h4>
              <DataTable
                rows={(selectedSnapshot.snapshot?.diffList || []).map(
                  ({adj_attachment_data: _a, key: _k, ...rest}) => rest
                )}
                moneyCols={moneyCols}
                intCols={intCols}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
