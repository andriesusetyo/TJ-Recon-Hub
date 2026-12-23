import React, {useMemo, useState} from 'react';
import {FileText, Printer} from 'lucide-react';
import {
  AppConfig,
  ComputedReconState,
  ManualAdjustment,
  RawTransaction,
  TjSupportRecord,
} from '../types/recon';
import {getBarProfile} from '../utils/formatters';
import {
  buildBarDocumentHtml,
  downloadBarWord,
  getBarDataForSof,
  getBarDataFromSnapshot,
} from '../utils/reconcile';

interface BarGeneratorTabProps {
  rawTxAll: RawTransaction[];
  tjSupportMap: Map<string, TjSupportRecord>;
  snapshot?: ComputedReconState | null;
  detectedSofs: string[];
  selectedSof: string;
  onSelectSof: (sof: string) => void;
  sDate: string;
  eDate: string;
  manualAdjustments: Record<string, ManualAdjustment>;
  appConfig: AppConfig;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const BarGeneratorTab: React.FC<BarGeneratorTabProps> = ({
  rawTxAll,
  tjSupportMap,
  snapshot,
  detectedSofs,
  selectedSof,
  onSelectSof,
  sDate,
  eDate,
  manualAdjustments,
  appConfig,
  onNotify,
}) => {
  const [nomorSurat, setNomorSurat] = useState('BK.01.03/2196/PT.TJ/XII/2026');
  const [signDate, setSignDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [periodText, setPeriodText] = useState('');
  const [unusedTrx, setUnusedTrx] = useState(0);
  const [includeAppendix, setIncludeAppendix] = useState<'YES' | 'NO'>('YES');

  const activeSof = selectedSof || detectedSofs[0] || '';
  const effectivePeriodText =
    periodText || (sDate && eDate ? `PERIODE TANGGAL ${sDate} S.D. ${eDate}` : '');

  const barData = useMemo(() => {
    if (!activeSof) return null;
    if (snapshot) {
      return getBarDataFromSnapshot(snapshot, appConfig, activeSof);
    }
    if (!rawTxAll.length) return null;
    return getBarDataForSof(
      rawTxAll,
      manualAdjustments,
      appConfig,
      sDate,
      eDate,
      activeSof,
      tjSupportMap
    );
  }, [snapshot, rawTxAll, tjSupportMap, activeSof, manualAdjustments, appConfig, sDate, eDate]);

  const barHtml = useMemo(() => {
    if (!barData) return '';
    return buildBarDocumentHtml(barData, {
      nomorSurat,
      signDate,
      periodText: effectivePeriodText,
      unusedTrx,
      includeAppendix: includeAppendix === 'YES',
    });
  }, [barData, nomorSurat, signDate, effectivePeriodText, unusedTrx, includeAppendix]);

  const handleDownloadWord = () => {
    if (!barData) {
      onNotify('Silakan muat data transaksi terlebih dahulu.', true);
      return;
    }
    const fullWordHtml = buildBarDocumentHtml(barData, {
      nomorSurat,
      signDate,
      periodText: effectivePeriodText,
      unusedTrx,
      includeAppendix: includeAppendix === 'YES',
    });
    downloadBarWord(activeSof, fullWordHtml);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900">
          Generator Berita Acara Rekonsiliasi (BAR) Resmi
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadWord}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            Unduh Dokumen Word (.doc)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Cetak / Simpan PDF
          </button>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="mb-1 block font-semibold text-slate-800">
            1. Pilih Channel (SOF) untuk BAR
          </label>
          <select
            value={activeSof}
            onChange={e => onSelectSof(e.target.value)}
            disabled={!detectedSofs.length}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
          >
            {!detectedSofs.length ? (
              <option value="">Belum ada SOF termuat</option>
            ) : (
              detectedSofs.map(s => (
                <option key={s} value={s}>
                  {s} — {getBarProfile(s, appConfig).companyName}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label className="mb-1 block font-semibold text-slate-800">2. Nomor Surat BAR</label>
          <input
            type="text"
            value={nomorSurat}
            onChange={e => setNomorSurat(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 block font-semibold text-slate-800">
            3. Tanggal Penandatanganan BAR
          </label>
          <input
            type="date"
            value={signDate}
            onChange={e => setSignDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 block font-semibold text-slate-800">
            4. Label Periode pada Judul BAR
          </label>
          <input
            type="text"
            value={effectivePeriodText}
            onChange={e => setPeriodText(e.target.value)}
            placeholder="Contoh: BULAN OKTOBER TAHUN 2026"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 block font-semibold text-slate-800">
            5. Tiket Tidak Terpakai (Subsidi)
          </label>
          <input
            type="number"
            min={0}
            value={unusedTrx}
            onChange={e => setUnusedTrx(Number(e.target.value) || 0)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num text-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 block font-semibold text-slate-800">
            6. Lampirkan Matriks Harian?
          </label>
          <select
            value={includeAppendix}
            onChange={e => setIncludeAppendix(e.target.value as 'YES' | 'NO')}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
          >
            <option value="YES">Ya, Sertakan Lampiran Matriks Harian</option>
            <option value="NO">Tidak Usah (Hanya Halaman BAR)</option>
          </select>
        </div>
      </div>

      {barHtml ? (
        <div className="overflow-x-auto">
          <div
            id="barPrintableArea"
            className="bar-paper"
            dangerouslySetInnerHTML={{__html: barHtml}}
          />
        </div>
      ) : (
        <div id="barPrintableArea" className="bar-paper">
          <div className="py-10 text-center font-sans text-sm text-slate-500">
            {snapshot && snapshot.sofSummary.length > 1
              ? 'Arsip yang sedang dibuka menggunakan filter SEMUA SOF (gabungan). Untuk mencetak BAR & Matriks Harian per channel SOF, simpan arsip per SOF masing-masing atau muat kembali file transaksi.'
              : 'Silakan muat folder atau file data transaksi terlebih dahulu untuk menghasilkan Berita Acara Rekonsiliasi secara otomatis.'}
          </div>
        </div>
      )}
    </div>
  );
};
