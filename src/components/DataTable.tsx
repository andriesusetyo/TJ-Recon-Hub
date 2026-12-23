import React, {useEffect, useMemo, useState} from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {fmtNum, fmtRp} from '../utils/formatters';

interface DataTableProps<T extends object = Record<string, unknown>> {
  rows: T[];
  addTotal?: boolean;
  moneyCols?: string[];
  intCols?: string[];
  emptyMessage?: string;
  pageSize?: number;
}

export function DataTable<T extends object>({
  rows,
  addTotal = false,
  moneyCols = [],
  intCols = [],
  emptyMessage = 'Tidak ada data untuk ditampilkan.',
  pageSize = 100,
}: DataTableProps<T>) {
  const [page, setPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  useEffect(() => {
    setPage(1);
  }, [rows.length]);

  const safePage = Math.min(page, totalPages);

  const visibleRows = useMemo(() => {
    if (rows.length <= pageSize) return rows;
    const start = (safePage - 1) * pageSize;
    return rows.slice(start, start + pageSize);
  }, [rows, pageSize, safePage]);

  const totals = useMemo(() => {
    if (!addTotal || !rows.length) return null;
    const cols = Object.keys(rows[0]);
    const out: Record<string, number> = {};
    for (const c of cols) {
      if (moneyCols.includes(c) || intCols.includes(c)) {
        out[c] = rows.reduce((a, x) => a + (Number((x as Record<string, unknown>)[c]) || 0), 0);
      }
    }
    return out;
  }, [addTotal, rows, moneyCols, intCols]);

  if (!rows || !rows.length) {
    return <div className="px-4 py-6 text-sm text-slate-500">{emptyMessage}</div>;
  }

  const cols = Object.keys(rows[0]);

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto max-h-[480px] rounded-lg border border-slate-200 bg-white">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr>
              {cols.map(c => {
                const isNum = moneyCols.includes(c) || intCols.includes(c);
                return (
                  <th
                    key={c}
                    className={`sticky top-0 z-10 bg-slate-900 px-3 py-2.5 font-semibold text-white whitespace-nowrap ${
                      isNum ? 'text-right' : 'text-left'
                    }`}
                  >
                    {c.replace(/_/g, ' ')}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleRows.map((rowObj, rowIdx) => {
              const r = rowObj as Record<string, unknown>;
              return (
                <tr key={(safePage - 1) * pageSize + rowIdx} className="hover:bg-slate-50 transition-colors">
                  {cols.map(c => {
                    if (moneyCols.includes(c)) {
                      return (
                        <td
                          key={c}
                          className="px-3 py-2 text-right font-mono-num whitespace-nowrap text-slate-800"
                        >
                          {fmtRp(Number(r[c]) || 0)}
                        </td>
                      );
                    }
                    if (intCols.includes(c)) {
                      return (
                        <td
                          key={c}
                          className="px-3 py-2 text-right font-mono-num whitespace-nowrap text-slate-800"
                        >
                          {fmtNum(Number(r[c]) || 0)}
                        </td>
                      );
                    }
                    return (
                      <td key={c} className="px-3 py-2 whitespace-nowrap text-slate-700">
                        {r[c] !== null && r[c] !== undefined ? String(r[c]) : ''}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {totals && (
              <tr className="bg-blue-50 font-bold text-slate-900 border-t-2 border-blue-200">
                {cols.map((c, idx) => {
                  if (idx === 0) {
                    return (
                      <td key={c} className="px-3 py-2.5 whitespace-nowrap">
                        TOTAL
                      </td>
                    );
                  }
                  if (moneyCols.includes(c)) {
                    return (
                      <td key={c} className="px-3 py-2.5 text-right font-mono-num whitespace-nowrap">
                        {fmtRp(totals[c] || 0)}
                      </td>
                    );
                  }
                  if (intCols.includes(c)) {
                    return (
                      <td key={c} className="px-3 py-2.5 text-right font-mono-num whitespace-nowrap">
                        {fmtNum(totals[c] || 0)}
                      </td>
                    );
                  }
                  return <td key={c} className="px-3 py-2.5" />;
                })}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {rows.length > pageSize && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="font-mono-num">
            Menampilkan {fmtNum((safePage - 1) * pageSize + 1)}–
            {fmtNum(Math.min(safePage * pageSize, rows.length))} dari {fmtNum(rows.length)} baris
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Sebelumnya
            </button>
            <span className="px-2 font-mono-num font-semibold text-slate-800">
              Hal {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
            >
              Berikutnya
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
