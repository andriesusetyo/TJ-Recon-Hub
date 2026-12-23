import React from 'react';
import {Download, X} from 'lucide-react';

interface AttachmentPreviewModalProps {
  invoiceNo: string;
  fileName: string;
  dataUrl: string;
  onClose: () => void;
}

export const AttachmentPreviewModal: React.FC<AttachmentPreviewModalProps> = ({
  invoiceNo,
  fileName,
  dataUrl,
  onClose,
}) => {
  if (!dataUrl) return null;

  const isPdf = dataUrl.startsWith('data:application/pdf');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 mb-4">
          <h3 className="text-base font-bold text-slate-900">
            Bukti Lampiran: {invoiceNo} ({fileName})
          </h3>
          <div className="flex items-center gap-2">
            <a
              href={dataUrl}
              download={fileName || 'bukti_rekon'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh Bukti
            </a>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Tutup
            </button>
          </div>
        </div>

        <div className="text-center">
          {isPdf ? (
            <iframe
              src={dataUrl}
              title={fileName}
              className="h-[520px] w-full rounded-lg border border-slate-200"
            />
          ) : (
            <img
              src={dataUrl}
              alt={fileName}
              referrerPolicy="no-referrer"
              className="mx-auto max-h-[520px] rounded-lg border border-slate-200 object-contain"
            />
          )}
        </div>
      </div>
    </div>
  );
};
