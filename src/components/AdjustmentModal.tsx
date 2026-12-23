import React, {useEffect, useState} from 'react';
import {RotateCcw, Save, X} from 'lucide-react';
import {ADJ_STATUS_META, AdjStatusType, DiffItem, ManualAdjustment} from '../types/recon';
import {fmtRp} from '../utils/formatters';

interface AdjustmentModalProps {
  item: DiffItem | null;
  existingAdjustment?: ManualAdjustment;
  onClose: () => void;
  onSave: (payload: {
    adjStatus: AdjStatusType;
    adjustedAmount: number;
    picName: string;
    picRole: string;
    notes: string;
    attachmentName: string;
    attachmentData: string;
  }) => void;
  onRevert: (picName: string, picRole: string) => void;
  onError: (msg: string) => void;
}

export const AdjustmentModal: React.FC<AdjustmentModalProps> = ({
  item,
  existingAdjustment,
  onClose,
  onSave,
  onRevert,
  onError,
}) => {
  const [adjStatus, setAdjStatus] = useState<AdjStatusType>('SETTLED_TO_TJ');
  const [adjustedAmount, setAdjustedAmount] = useState<string>('0');
  const [picName, setPicName] = useState<string>('');
  const [picRole, setPicRole] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [attachmentName, setAttachmentName] = useState<string>('');
  const [attachmentData, setAttachmentData] = useState<string>('');

  useEffect(() => {
    if (!item) return;
    if (existingAdjustment) {
      setAdjStatus(existingAdjustment.adjStatus);
      setAdjustedAmount(String(existingAdjustment.adjustedAmount));
      setPicName(existingAdjustment.picName || '');
      setPicRole(existingAdjustment.picRole || '');
      setNotes(existingAdjustment.notes || '');
      setAttachmentName(existingAdjustment.attachmentName || '');
      setAttachmentData(existingAdjustment.attachmentData || '');
    } else {
      setAdjStatus(item.app_amt === 0 && item.partner_amt > 0 ? 'TJ_DATA_MISSING' : 'SETTLED_TO_TJ');
      setAdjustedAmount(String(Math.max(item.app_amt, item.partner_amt)));
      setPicName(localStorage.getItem('tj_last_pic_name') || '');
      setPicRole(localStorage.getItem('tj_last_pic_role') || '');
      setNotes('');
      setAttachmentName('');
      setAttachmentData('');
    }
  }, [item, existingAdjustment]);

  if (!item) return null;

  const handleAttachment = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      onError('Ukuran file bukti maksimal 2 MB agar database SQLite tetap ringan.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = ev => {
      setAttachmentData(String(ev.target?.result || ''));
      setAttachmentName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!picName.trim()) {
      onError('Nama PIC Pembuat Penyesuaian wajib diisi untuk jejak audit.');
      return;
    }
    if (!notes.trim()) {
      onError('Catatan & Kronologi Pertanggungjawaban wajib diisi.');
      return;
    }
    localStorage.setItem('tj_last_pic_name', picName.trim());
    localStorage.setItem('tj_last_pic_role', picRole.trim());
    onSave({
      adjStatus,
      adjustedAmount: Number(adjustedAmount) || 0,
      picName: picName.trim(),
      picRole: picRole.trim(),
      notes: notes.trim(),
      attachmentName,
      attachmentData,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 pb-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Tindak Lanjut &amp; Penyesuaian Manual Selisih
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Invoice: <span className="font-mono-num font-semibold text-slate-800">{item.invoice_no}</span> ·{' '}
              {item.sof} · {item.tx_date} · {item.prefix} ({item.kategori})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs leading-relaxed text-blue-950">
          <div>
            <strong>Data Awal Sistem:</strong> Aplikasi TJ (Paid) ={' '}
            <strong className="font-mono-num">{fmtRp(item.app_amt)}</strong> | Partner ={' '}
            <strong className="font-mono-num">{fmtRp(item.partner_amt)}</strong> | Selisih Awal ={' '}
            <strong className="font-mono-num">{fmtRp(item.raw_diff_amt)}</strong>
          </div>
          <div className="mt-0.5">
            <strong>Keterangan Awal:</strong> {item.keterangan}
          </div>
          {item.tj_support_status && (
            <div className="mt-1.5 rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-amber-950">
              <strong>Data Pendukung TJ (Non-Paid):</strong> Status{' '}
              <strong>{item.tj_support_status}</strong> · Nominal{' '}
              <strong className="font-mono-num">{fmtRp(item.tj_support_amount)}</strong> · Tanggal{' '}
              <strong className="font-mono-num">{item.tj_support_date || '-'}</strong>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-800">
              1. Pilih Perlakuan / Status Penyesuaian (Sesuai Perjanjian MDR)
            </label>
            <select
              value={adjStatus}
              onChange={e => setAdjStatus(e.target.value as AdjStatusType)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="SETTLED_TO_TJ">
                1. {ADJ_STATUS_META.SETTLED_TO_TJ.label} &rarr; Koreksi Partner (+) · Kena MDR TJ
              </option>
              <option value="TJ_DATA_MISSING">
                2. {ADJ_STATUS_META.TJ_DATA_MISSING.label} &rarr; Koreksi TJ (+) · Kena MDR TJ
              </option>
              <option value="FAILED_REFUND_VOID">
                3. {ADJ_STATUS_META.FAILED_REFUND_VOID.label} &rarr; Batal Transaksi · Bebas MDR (Rp 0)
              </option>
              <option value="PENDING_CLAIM_PARTNER">
                4. {ADJ_STATUS_META.PENDING_CLAIM_PARTNER.label} &rarr; Piutang Klaim · MDR Ditangguhkan
              </option>
              <option value="CUTOFF_TIMING">
                5. {ADJ_STATUS_META.CUTOFF_TIMING.label} &rarr; Timing Difference · MDR Ikut Pelimpahan
              </option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-800">
                2. Nominal Pokok Diakui (Rp)
              </label>
              <input
                type="number"
                step="1"
                value={adjustedAmount}
                onChange={e => setAdjustedAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">
                3. PIC Pembuat Penyesuaian (Wajib)
              </label>
              <input
                type="text"
                value={picName}
                onChange={e => setPicName(e.target.value)}
                placeholder="Nama lengkap petugas rekonsiliasi"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-800">
              4. Jabatan / Unit Kerja PIC
            </label>
            <input
              type="text"
              value={picRole}
              onChange={e => setPicRole(e.target.value)}
              placeholder="Contoh: Staff Rekonsiliasi & Settlement - Divisi Penjualan"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-800">
              5. Catatan &amp; Kronologi Pertanggungjawaban (Wajib)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Tuliskan hasil pengecekan log sistem, nomor tiket eskalasi partner, atau referensi mutasi rekening koran..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-800">
              6. Lampirkan Bukti Pendukung (Gambar .jpg/.png atau .pdf, maks. 2 MB)
            </label>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.pdf"
              onChange={handleAttachment}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700"
            />
            <p className="mt-1 text-xs text-slate-500">
              {attachmentName
                ? `Terlampir: ${attachmentName}`
                : 'Belum ada file bukti dilampirkan.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
            {existingAdjustment ? (
              <button
                type="button"
                onClick={() => onRevert(picName.trim() || 'Petugas', picRole.trim())}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Batalkan Penyesuaian Ini
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                Simpan Penyesuaian &amp; Catat Audit
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
