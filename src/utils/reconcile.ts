import * as XLSX from 'xlsx';
import {
  ADJ_STATUS_META,
  AdjustmentLogEntry,
  AppConfig,
  BarProfile,
  ComputedReconState,
  DailyMatrixRow,
  DiffItem,
  JournalRow,
  ManualAdjustment,
  NON_SUBSIDI_PREFIXES,
  PrefixSummaryRow,
  RawRekKoran,
  RawTransaction,
  SofSummaryRow,
  SUBSIDI_PREFIXES,
  TjSupportRecord,
} from '../types/recon';
import {
  calcMdr,
  escHtml,
  fmtNum,
  fmtRp,
  fmtRpBar,
  formatTanggalBarTerbilang,
  getBarProfile,
  getDatesBetween,
  getMdrRate,
  terbilangAngka,
} from './formatters';

export function getAdjustedStreamData(
  rawTxAll: RawTransaction[],
  manualAdjustments: Record<string, ManualAdjustment>,
  sDate: string,
  eDate: string,
  sofFilter: string,
  tjSupportMap?: Map<string, TjSupportRecord>
) {
  const txFiltered = rawTxAll.filter(r => {
    const dOk = (!sDate || r.tx_date >= sDate) && (!eDate || r.tx_date <= eDate);
    const sOk = sofFilter === 'SEMUA SOF' || r.sof === sofFilter;
    return dOk && sOk;
  });

  const appRows = txFiltered.filter(r => r.source_type === 'APP');
  const ptAll = txFiltered.filter(r => r.source_type === 'PARTNER');
  const ptSettled = ptAll.filter(r => r.status === 'settlement');
  const ptDenied = ptAll.filter(r => r.status !== 'settlement');

  const invMap = new Map<
    string,
    {
      key: string;
      sof: string;
      invoice_no: string;
      tx_date: string;
      kategori: 'SUBSIDI' | 'NON_SUBSIDI';
      prefix: string;
      app_amt: number;
      pt_amt: number;
    }
  >();

  for (const r of appRows) {
    const k = `${r.sof}|${r.invoice_no}`;
    const cur = invMap.get(k) || {
      key: k,
      sof: r.sof,
      invoice_no: r.invoice_no,
      tx_date: r.tx_date,
      kategori: r.kategori,
      prefix: r.prefix,
      app_amt: 0,
      pt_amt: 0,
    };
    cur.app_amt += r.gross_amount;
    invMap.set(k, cur);
  }

  for (const r of ptSettled) {
    const k = `${r.sof}|${r.invoice_no}`;
    const cur = invMap.get(k) || {
      key: k,
      sof: r.sof,
      invoice_no: r.invoice_no,
      tx_date: r.tx_date,
      kategori: r.kategori,
      prefix: r.prefix,
      app_amt: 0,
      pt_amt: 0,
    };
    if (!cur.tx_date) cur.tx_date = r.tx_date;
    cur.pt_amt += r.gross_amount;
    invMap.set(k, cur);
  }

  const effectiveAppRows: RawTransaction[] = [];
  const effectivePtSettled: RawTransaction[] = [];

  for (const r of appRows) {
    const k = `${r.sof}|${r.invoice_no}`;
    const adj = manualAdjustments[k];
    if (adj && adj.adjStatus === 'FAILED_REFUND_VOID') continue;
    effectiveAppRows.push(r);
  }

  for (const r of ptSettled) {
    const k = `${r.sof}|${r.invoice_no}`;
    const adj = manualAdjustments[k];
    if (adj && adj.adjStatus === 'FAILED_REFUND_VOID') continue;
    effectivePtSettled.push(r);
  }

  for (const item of invMap.values()) {
    const adj = manualAdjustments[item.key];
    if (!adj) continue;
    const amt = Number(adj.adjustedAmount) || 0;

    if (adj.adjStatus === 'SETTLED_TO_TJ') {
      if (item.pt_amt === 0 && amt > 0) {
        effectivePtSettled.push({
          source_type: 'PARTNER',
          sof: item.sof,
          kategori: item.kategori,
          prefix: item.prefix,
          tx_date: item.tx_date,
          invoice_no: item.invoice_no,
          gross_amount: amt,
          status: 'settlement',
          raw_file: 'Penyesuaian Manual',
          is_manual_adj: true,
        });
      }
    } else if (adj.adjStatus === 'TJ_DATA_MISSING') {
      if (item.app_amt === 0 && amt > 0) {
        effectiveAppRows.push({
          source_type: 'APP',
          sof: item.sof,
          kategori: item.kategori,
          prefix: item.prefix,
          tx_date: item.tx_date,
          invoice_no: item.invoice_no,
          gross_amount: amt,
          status: 'paid',
          raw_file: 'Penyesuaian Manual',
          is_manual_adj: true,
        });
      }
    }
  }

  function findTjSupport(sof: string, invoiceNo: string): TjSupportRecord | undefined {
    if (!tjSupportMap || tjSupportMap.size === 0) return undefined;
    const invNorm = invoiceNo.replace(/^['"]+|['"]+$/g, '').trim().toUpperCase();
    const sofNorm = sof.toUpperCase().trim();
    return (
      tjSupportMap.get(`${sofNorm}|${invNorm}`) ||
      tjSupportMap.get(`${sof}|${invoiceNo}`) ||
      tjSupportMap.get(`INV|${invNorm}`)
    );
  }

  const diffList: DiffItem[] = [];
  for (const item of invMap.values()) {
    const rawDiff = item.app_amt - item.pt_amt;
    const adj = manualAdjustments[item.key];
    if (Math.abs(rawDiff) > 0.01 || adj) {
      const sup = findTjSupport(item.sof, item.invoice_no);
      let ket = sup
        ? `Selisih Nominal (Di TJ juga tercatat ${sup.status.toUpperCase()})`
        : 'Selisih Nominal';
      if (item.pt_amt === 0) {
        ket = 'Ada di TJ (Paid), Tidak Ada di Partner';
      } else if (item.app_amt === 0) {
        ket = sup
          ? `Di SOF Sukses (Settled), di TJ Status ${sup.status.toUpperCase()}`
          : 'Ada di Partner (Cut-Off/Extra), Tidak di TJ';
      }

      let netDiff = rawDiff;
      if (
        adj &&
        (adj.adjStatus === 'SETTLED_TO_TJ' ||
          adj.adjStatus === 'TJ_DATA_MISSING' ||
          adj.adjStatus === 'FAILED_REFUND_VOID')
      ) {
        netDiff = 0;
      }

      diffList.push({
        key: item.key,
        tx_date: item.tx_date,
        sof: item.sof,
        kategori: item.kategori,
        prefix: item.prefix,
        invoice_no: item.invoice_no,
        app_amt: item.app_amt,
        partner_amt: item.pt_amt,
        raw_diff_amt: rawDiff,
        diff_amt: netDiff,
        keterangan: ket,
        tj_support_status: sup ? sup.status.toUpperCase() : '',
        tj_support_amount: sup ? sup.gross_amount : 0,
        tj_support_date: sup ? sup.tx_date : '',
        adj_status: adj ? adj.adjStatus : '',
        adj_status_label: adj ? ADJ_STATUS_META[adj.adjStatus].shortLabel : 'Belum Ditindaklanjuti',
        adj_pic: adj ? `${adj.picName} (${adj.picRole || '-'})` : '-',
        adj_notes: adj ? adj.notes : '',
        adj_updated_at: adj ? adj.updatedAt : '',
        adj_attachment_name: adj ? adj.attachmentName || '' : '',
        adj_attachment_data: adj ? adj.attachmentData || '' : '',
      });
    }
  }

  for (const r of ptDenied) {
    const k = `${r.sof}|${r.invoice_no}`;
    const sup = findTjSupport(r.sof, r.invoice_no);
    diffList.push({
      key: k,
      tx_date: r.tx_date,
      sof: r.sof,
      kategori: r.kategori,
      prefix: r.prefix,
      invoice_no: r.invoice_no,
      app_amt: 0,
      partner_amt: r.gross_amount,
      raw_diff_amt: 0,
      diff_amt: 0,
      keterangan: sup
        ? `Info: Partner ${r.status.toUpperCase()}, TJ ${sup.status.toUpperCase()} (Diabaikan)`
        : `Info: Status ${r.status.toUpperCase()} di Partner (Diabaikan)`,
      tj_support_status: sup ? sup.status.toUpperCase() : '',
      tj_support_amount: sup ? sup.gross_amount : 0,
      tj_support_date: sup ? sup.tx_date : '',
      adj_status: 'INFO_IGNORED',
      adj_status_label: 'Info Non-Settlement',
      adj_pic: '-',
      adj_notes: '',
      adj_updated_at: '',
      adj_attachment_name: '',
      adj_attachment_data: '',
    });
  }

  diffList.sort((a, b) => {
    if (a.tx_date !== b.tx_date) return a.tx_date < b.tx_date ? -1 : 1;
    if (a.sof !== b.sof) return a.sof < b.sof ? -1 : 1;
    if (a.invoice_no !== b.invoice_no) return a.invoice_no < b.invoice_no ? -1 : 1;
    return 0;
  });
  return {txFiltered, appRows: effectiveAppRows, ptSettled: effectivePtSettled, diffList};
}

export function computeReconState(
  rawTxAll: RawTransaction[],
  rawRkAll: RawRekKoran[],
  manualAdjustments: Record<string, ManualAdjustment>,
  appConfig: AppConfig,
  sDate: string,
  eDate: string,
  sofFilter: string,
  tjSupportMap?: Map<string, TjSupportRecord>
): ComputedReconState {
  const periodLabel = sDate === eDate ? sDate : `${sDate} s.d. ${eDate}`;
  const {txFiltered, appRows, ptSettled, diffList} = getAdjustedStreamData(
    rawTxAll,
    manualAdjustments,
    sDate,
    eDate,
    sofFilter,
    tjSupportMap
  );

  const hasRk = rawRkAll.length > 0;
  const rkFiltered = hasRk
    ? rawRkAll.filter(r => {
        const dOk = (!sDate || r.tx_date >= sDate) && (!eDate || r.tx_date <= eDate);
        const sOk = sofFilter === 'SEMUA SOF' || r.sof === sofFilter || r.sof === 'ALL';
        return dOk && sOk;
      })
    : [];

  let dateList: string[] = [];
  if (sDate && eDate) {
    const startMs = Date.parse(sDate + 'T00:00:00');
    const endMs = Date.parse(eDate + 'T00:00:00');
    const spanDays = !isNaN(startMs) && !isNaN(endMs) ? Math.round((endMs - startMs) / 86400000) : 9999;
    dateList =
      spanDays >= 0 && spanDays <= 400
        ? getDatesBetween(sDate, eDate)
        : Array.from(new Set(txFiltered.map(r => r.tx_date).filter(Boolean))).sort();
  } else {
    dateList = Array.from(new Set(txFiltered.map(r => r.tx_date).filter(Boolean))).sort();
  }

  // O(N) Single-pass aggregations
  const appDailyMap = new Map<string, {trx: number; nom: number; mdr: number}>();
  const appSofMap = new Map<string, {trx: number; subNom: number; nonSubNom: number; mdr: number}>();
  const prefMap = new Map<string, PrefixSummaryRow>();
  const sofSet = new Set<string>();

  for (const r of txFiltered) {
    sofSet.add(r.sof);
  }

  for (const r of appRows) {
    const mdr = calcMdr(r.gross_amount, r.sof, appConfig);

    const dk = `${r.kategori}|${r.tx_date}|${r.prefix}`;
    const dCur = appDailyMap.get(dk);
    if (dCur) {
      dCur.trx += 1;
      dCur.nom += r.gross_amount;
      dCur.mdr += mdr;
    } else {
      appDailyMap.set(dk, {trx: 1, nom: r.gross_amount, mdr});
    }

    const sCur = appSofMap.get(r.sof);
    if (sCur) {
      sCur.trx += 1;
      if (r.kategori === 'SUBSIDI') sCur.subNom += r.gross_amount;
      else sCur.nonSubNom += r.gross_amount;
      sCur.mdr += mdr;
    } else {
      appSofMap.set(r.sof, {
        trx: 1,
        subNom: r.kategori === 'SUBSIDI' ? r.gross_amount : 0,
        nonSubNom: r.kategori === 'NON_SUBSIDI' ? r.gross_amount : 0,
        mdr,
      });
    }

    const pk = `${r.kategori}|${r.prefix}`;
    const pCur = prefMap.get(pk);
    if (pCur) {
      pCur.tiket += 1;
      pCur.nominal += r.gross_amount;
      pCur.mdr += mdr;
    } else {
      prefMap.set(pk, {
        kategori: r.kategori,
        prefix: r.prefix,
        tiket: 1,
        nominal: r.gross_amount,
        mdr,
      });
    }
  }

  const ptDailyMap = new Map<string, {trx: number; nom: number; mdr: number}>();
  const ptSofMap = new Map<string, {trx: number; subNom: number; nonSubNom: number; mdr: number}>();

  for (const r of ptSettled) {
    const mdr = calcMdr(r.gross_amount, r.sof, appConfig);

    const dk = `${r.kategori}|${r.tx_date}`;
    const dCur = ptDailyMap.get(dk);
    if (dCur) {
      dCur.trx += 1;
      dCur.nom += r.gross_amount;
      dCur.mdr += mdr;
    } else {
      ptDailyMap.set(dk, {trx: 1, nom: r.gross_amount, mdr});
    }

    const sCur = ptSofMap.get(r.sof);
    if (sCur) {
      sCur.trx += 1;
      if (r.kategori === 'SUBSIDI') sCur.subNom += r.gross_amount;
      else sCur.nonSubNom += r.gross_amount;
      sCur.mdr += mdr;
    } else {
      ptSofMap.set(r.sof, {
        trx: 1,
        subNom: r.kategori === 'SUBSIDI' ? r.gross_amount : 0,
        nonSubNom: r.kategori === 'NON_SUBSIDI' ? r.gross_amount : 0,
        mdr,
      });
    }
  }

  const rkDailyMap = new Map<string, number>();
  if (hasRk) {
    for (const r of rkFiltered) {
      const dk = `${r.kategori}|${r.tx_date}`;
      rkDailyMap.set(dk, (rkDailyMap.get(dk) || 0) + r.nominal);
    }
  }

  const openDiffCountBySof = new Map<string, number>();
  for (const d of diffList) {
    if (Math.abs(d.diff_amt) > 0.01) {
      openDiffCountBySof.set(d.sof, (openDiffCountBySof.get(d.sof) || 0) + 1);
    }
  }

  function buildMatrix(kat: 'SUBSIDI' | 'NON_SUBSIDI', prefixes: readonly string[]): DailyMatrixRow[] {
    const base = dateList.map(dt => {
      const row: DailyMatrixRow = {
        Tanggal: dt,
        TJ_Total_Trx: 0,
        TJ_Total_Nominal: 0,
        MDR_TJ: 0,
        Partner_Trx: 0,
        Partner_Nominal: 0,
        MDR_Partner: 0,
        Selisih_Trx: 0,
        Selisih_Nominal: 0,
        Selisih_MDR: 0,
      };
      let tjTrx = 0;
      let tjNom = 0;
      let mdrTj = 0;
      for (const p of prefixes) {
        const agg = appDailyMap.get(`${kat}|${dt}|${p}`);
        const q = agg ? agg.trx : 0;
        const a = agg ? agg.nom : 0;
        const m = agg ? agg.mdr : 0;
        row[`${p}_Trx`] = q;
        row[`${p}_Nominal`] = a;
        tjTrx += q;
        tjNom += a;
        mdrTj += m;
      }
      row.TJ_Total_Trx = tjTrx;
      row.TJ_Total_Nominal = tjNom;
      row.MDR_TJ = mdrTj;

      const ptAgg = ptDailyMap.get(`${kat}|${dt}`);
      const ptTrx = ptAgg ? ptAgg.trx : 0;
      const ptNom = ptAgg ? ptAgg.nom : 0;
      const mdrPt = ptAgg ? ptAgg.mdr : 0;

      row.Partner_Trx = ptTrx;
      row.Partner_Nominal = ptNom;
      row.MDR_Partner = mdrPt;

      row.Selisih_Trx = tjTrx - ptTrx;
      row.Selisih_Nominal = tjNom - ptNom;
      row.Selisih_MDR = mdrTj - mdrPt;

      if (hasRk) {
        row.Rek_Koran_Masuk = rkDailyMap.get(`${kat}|${dt}`) || 0;
      }
      return row;
    });

    if (hasRk) {
      for (let idx = 0; idx < base.length; idx++) {
        const prevPt = idx > 0 ? base[idx - 1].Partner_Nominal : 0;
        base[idx].Selisih_Pelimpahan_H1 = Number(base[idx].Rek_Koran_Masuk || 0) - prevPt;
      }
    }
    return base;
  }

  const dailySub = buildMatrix('SUBSIDI', SUBSIDI_PREFIXES);
  const dailyNonSub = buildMatrix('NON_SUBSIDI', NON_SUBSIDI_PREFIXES);

  const sofScope = Array.from(sofSet).sort();
  const sofSummary: SofSummaryRow[] = [];
  const journalRows: JournalRow[] = [];

  for (const s of sofScope) {
    const aAgg = appSofMap.get(s) || {trx: 0, subNom: 0, nonSubNom: 0, mdr: 0};
    const pAgg = ptSofMap.get(s) || {trx: 0, subNom: 0, nonSubNom: 0, mdr: 0};
    const rate = getMdrRate(s, appConfig);

    const tjTrx = aAgg.trx;
    const tjSub = aAgg.subNom;
    const tjNonSub = aAgg.nonSubNom;
    const tjTot = tjSub + tjNonSub;
    const mdrTjTot = aAgg.mdr;

    const ptTrx = pAgg.trx;
    const ptTot = pAgg.subNom + pAgg.nonSubNom;
    const mdrPtTot = pAgg.mdr;

    const selisihNom = tjTot - ptTot;
    const selisihMdr = mdrTjTot - mdrPtTot;
    const openDiffCount = openDiffCountBySof.get(s) || 0;

    sofSummary.push({
      SOF: s,
      Tarif_MDR_Persen: rate.toFixed(2) + '%',
      TJ_Trx: tjTrx,
      TJ_Subsidi: tjSub,
      TJ_Non_Subsidi: tjNonSub,
      TJ_Total_Nominal: tjTot,
      MDR_TJ: mdrTjTot,
      Partner_Trx: ptTrx,
      Partner_Total_Nominal: ptTot,
      MDR_Dibayar_TJ: mdrPtTot,
      Selisih_Nominal: selisihNom,
      Selisih_MDR: selisihMdr,
      Status: openDiffCount === 0 && Math.abs(selisihNom) < 0.01 ? 'KLOP (FINAL)' : `${openDiffCount} OPEN`,
    });

    journalRows.push(
      {
        SOF: s,
        Pos_Akun: `Piutang Settlement ${s} (Settled & Dibayar ke TJ)`,
        Kode_Akun: '1103-01',
        Debit: ptTot,
        Kredit: 0,
        Catatan: 'Dana pelimpahan masuk penuh (gross) setelah penyesuaian',
      },
      {
        SOF: s,
        Pos_Akun: `Pendapatan Tiket Subsidi (REG+SHT+ASS) - ${s}`,
        Kode_Akun: '4101-01',
        Debit: 0,
        Kredit: tjSub,
        Catatan: 'Termasuk koreksi data TJ / pembatalan refund',
      },
      {
        SOF: s,
        Pos_Akun: `Pendapatan Tiket Non-Subsidi (RTS+ORF+ODJ) - ${s}`,
        Kode_Akun: '4102-01',
        Debit: 0,
        Kredit: tjNonSub,
        Catatan: 'Termasuk koreksi data TJ / pembatalan refund',
      }
    );

    if (mdrPtTot > 0) {
      journalRows.push(
        {
          SOF: s,
          Pos_Akun: `Beban Biaya MDR ${s} (${rate.toFixed(2)}% incl. PPN)`,
          Kode_Akun: '6105-02',
          Debit: mdrPtTot,
          Kredit: 0,
          Catatan: 'Kewajiban MDR atas transaksi settled ke TJ',
        },
        {
          SOF: s,
          Pos_Akun: `Utang Biaya MDR Dibayarkan TJ ke ${s}`,
          Kode_Akun: '2104-02',
          Debit: 0,
          Kredit: mdrPtTot,
          Catatan: 'Dibayarkan oleh TJ setelah invoice tagihan diterima',
        }
      );
    }

    if (Math.abs(selisihNom) > 0.01) {
      journalRows.push({
        SOF: s,
        Pos_Akun: `Selisih Rekonsiliasi / Klaim Belum Selesai ${s}`,
        Kode_Akun: '1109-99',
        Debit: Math.max(selisihNom, 0),
        Kredit: Math.max(-selisihNom, 0),
        Catatan: 'Transaksi open/pending settlement partner',
      });
    }
  }

  const prefixSummary = Array.from(prefMap.values()).sort((a, b) => b.nominal - a.nominal);

  return {
    periodLabel,
    sDate,
    eDate,
    sofFilter,
    dailySub,
    dailyNonSub,
    diffList,
    sofSummary,
    journalRows,
    prefixSummary,
    hasRk,
  };
}

export interface BarDocData {
  sof: string;
  sDate: string;
  eDate: string;
  rate: number;
  profile: BarProfile;
  tjSubTrx: number;
  tjSubNom: number;
  tjNonSubTrx: number;
  tjNonSubNom: number;
  tjAllTrx: number;
  tjAllNom: number;
  ptSubTrx: number;
  ptSubNom: number;
  ptNonSubTrx: number;
  ptNonSubNom: number;
  mdrSub: number;
  mdrNonSub: number;
  mdrTotal: number;
  dailySub: DailyMatrixRow[];
  dailyNonSub: DailyMatrixRow[];
}

export function getBarDataForSof(
  rawTxAll: RawTransaction[],
  manualAdjustments: Record<string, ManualAdjustment>,
  appConfig: AppConfig,
  sDate: string,
  eDate: string,
  sof: string,
  tjSupportMap?: Map<string, TjSupportRecord>
): BarDocData {
  const st = computeReconState(
    rawTxAll,
    [],
    manualAdjustments,
    appConfig,
    sDate,
    eDate,
    sof,
    tjSupportMap
  );

  let tjSubTrx = 0;
  let tjSubNom = 0;
  let ptSubTrx = 0;
  let ptSubNom = 0;
  let mdrSub = 0;
  for (const r of st.dailySub) {
    tjSubTrx += r.TJ_Total_Trx;
    tjSubNom += r.TJ_Total_Nominal;
    ptSubTrx += r.Partner_Trx;
    ptSubNom += r.Partner_Nominal;
    mdrSub += r.MDR_Partner;
  }

  let tjNonSubTrx = 0;
  let tjNonSubNom = 0;
  let ptNonSubTrx = 0;
  let ptNonSubNom = 0;
  let mdrNonSub = 0;
  for (const r of st.dailyNonSub) {
    tjNonSubTrx += r.TJ_Total_Trx;
    tjNonSubNom += r.TJ_Total_Nominal;
    ptNonSubTrx += r.Partner_Trx;
    ptNonSubNom += r.Partner_Nominal;
    mdrNonSub += r.MDR_Partner;
  }

  return {
    sof,
    sDate,
    eDate,
    rate: getMdrRate(sof, appConfig),
    profile: getBarProfile(sof, appConfig),
    tjSubTrx,
    tjSubNom,
    tjNonSubTrx,
    tjNonSubNom,
    tjAllTrx: tjSubTrx + tjNonSubTrx,
    tjAllNom: tjSubNom + tjNonSubNom,
    ptSubTrx,
    ptSubNom,
    ptNonSubTrx,
    ptNonSubNom,
    mdrSub,
    mdrNonSub,
    mdrTotal: mdrSub + mdrNonSub,
    dailySub: st.dailySub,
    dailyNonSub: st.dailyNonSub,
  };
}

export function getBarDataFromSnapshot(
  snapshot: ComputedReconState,
  appConfig: AppConfig,
  sof: string
): BarDocData | null {
  const row = snapshot.sofSummary.find(s => s.SOF === sof);
  if (!row) return null;
  const isSingleSofMatrix = snapshot.sofFilter === sof || snapshot.sofSummary.length === 1;
  if (!isSingleSofMatrix) return null;

  let tjSubTrx = 0;
  let tjSubNom = 0;
  let ptSubTrx = 0;
  let ptSubNom = 0;
  let mdrSub = 0;
  for (const r of snapshot.dailySub) {
    tjSubTrx += r.TJ_Total_Trx;
    tjSubNom += r.TJ_Total_Nominal;
    ptSubTrx += r.Partner_Trx;
    ptSubNom += r.Partner_Nominal;
    mdrSub += r.MDR_Partner;
  }

  let tjNonSubTrx = 0;
  let tjNonSubNom = 0;
  let ptNonSubTrx = 0;
  let ptNonSubNom = 0;
  let mdrNonSub = 0;
  for (const r of snapshot.dailyNonSub) {
    tjNonSubTrx += r.TJ_Total_Trx;
    tjNonSubNom += r.TJ_Total_Nominal;
    ptNonSubTrx += r.Partner_Trx;
    ptNonSubNom += r.Partner_Nominal;
    mdrNonSub += r.MDR_Partner;
  }

  return {
    sof,
    sDate: snapshot.sDate,
    eDate: snapshot.eDate,
    rate: getMdrRate(sof, appConfig),
    profile: getBarProfile(sof, appConfig),
    tjSubTrx,
    tjSubNom,
    tjNonSubTrx,
    tjNonSubNom,
    tjAllTrx: tjSubTrx + tjNonSubTrx,
    tjAllNom: tjSubNom + tjNonSubNom,
    ptSubTrx,
    ptSubNom,
    ptNonSubTrx,
    ptNonSubNom,
    mdrSub,
    mdrNonSub,
    mdrTotal: mdrSub + mdrNonSub,
    dailySub: snapshot.dailySub,
    dailyNonSub: snapshot.dailyNonSub,
  };
}

function renderBarDailyMatrixTable(
  title: string,
  rows: DailyMatrixRow[],
  prefixes: readonly string[]
): string {
  const prefixGroupHeaders = prefixes
    .map(p => `<th colspan="2">${escHtml(p)}</th>`)
    .join('');
  const prefixSubHeaders = prefixes
    .map(() => `<th>Trx</th><th>Nominal</th>`)
    .join('');

  const totals = {
    pTrx: prefixes.map(() => 0),
    pNom: prefixes.map(() => 0),
    tjTrx: 0,
    tjNom: 0,
    mdrTj: 0,
    ptTrx: 0,
    ptNom: 0,
    mdrPt: 0,
    selTrx: 0,
    selNom: 0,
    selMdr: 0,
  };

  const bodyRowsHtml = rows.length
    ? rows
        .map(r => {
          const prefixCells = prefixes
            .map((p, idx) => {
              const trx = Number(r[`${p}_Trx`] || 0);
              const nom = Number(r[`${p}_Nominal`] || 0);
              totals.pTrx[idx] += trx;
              totals.pNom[idx] += nom;
              return `<td style="text-align:right;">${fmtNum(trx)}</td><td style="text-align:right;">${fmtNum(nom)}</td>`;
            })
            .join('');

          totals.tjTrx += r.TJ_Total_Trx;
          totals.tjNom += r.TJ_Total_Nominal;
          totals.mdrTj += r.MDR_TJ;
          totals.ptTrx += r.Partner_Trx;
          totals.ptNom += r.Partner_Nominal;
          totals.mdrPt += r.MDR_Partner;
          totals.selTrx += r.Selisih_Trx;
          totals.selNom += r.Selisih_Nominal;
          totals.selMdr += r.Selisih_MDR;

          const diffStyle = (v: number) =>
            Math.abs(v) > 0.01 ? 'text-align:right;color:#b91c1c;font-weight:bold;' : 'text-align:right;';

          return `
            <tr>
              <td style="text-align:center;">${escHtml(r.Tanggal)}</td>
              ${prefixCells}
              <td style="text-align:right;font-weight:bold;">${fmtNum(r.TJ_Total_Trx)}</td>
              <td style="text-align:right;font-weight:bold;">${fmtNum(r.TJ_Total_Nominal)}</td>
              <td style="text-align:right;">${fmtNum(r.MDR_TJ)}</td>
              <td style="text-align:right;font-weight:bold;">${fmtNum(r.Partner_Trx)}</td>
              <td style="text-align:right;font-weight:bold;">${fmtNum(r.Partner_Nominal)}</td>
              <td style="text-align:right;">${fmtNum(r.MDR_Partner)}</td>
              <td style="${diffStyle(r.Selisih_Trx)}">${fmtNum(r.Selisih_Trx)}</td>
              <td style="${diffStyle(r.Selisih_Nominal)}">${fmtNum(r.Selisih_Nominal)}</td>
              <td style="${diffStyle(r.Selisih_MDR)}">${fmtNum(r.Selisih_MDR)}</td>
            </tr>`;
        })
        .join('')
    : `<tr><td colspan="${10 + prefixes.length * 2}" style="text-align:center;">Tidak ada data transaksi pada periode ini.</td></tr>`;

  const totalPrefixCells = prefixes
    .map(
      (_, idx) =>
        `<td style="text-align:right;">${fmtNum(totals.pTrx[idx])}</td><td style="text-align:right;">${fmtNum(totals.pNom[idx])}</td>`
    )
    .join('');

  const totalRowHtml = rows.length
    ? `
      <tr style="background:#f1f5f9;font-weight:bold;">
        <td style="text-align:center;">TOTAL</td>
        ${totalPrefixCells}
        <td style="text-align:right;">${fmtNum(totals.tjTrx)}</td>
        <td style="text-align:right;">${fmtNum(totals.tjNom)}</td>
        <td style="text-align:right;">${fmtNum(totals.mdrTj)}</td>
        <td style="text-align:right;">${fmtNum(totals.ptTrx)}</td>
        <td style="text-align:right;">${fmtNum(totals.ptNom)}</td>
        <td style="text-align:right;">${fmtNum(totals.mdrPt)}</td>
        <td style="text-align:right;">${fmtNum(totals.selTrx)}</td>
        <td style="text-align:right;">${fmtNum(totals.selNom)}</td>
        <td style="text-align:right;">${fmtNum(totals.selMdr)}</td>
      </tr>`
    : '';

  return `
    <div style="font-weight:bold; font-size:9pt; margin:10px 0 4px 0;">${escHtml(title)}</div>
    <table>
      <thead>
        <tr>
          <th rowspan="2">Tanggal</th>
          ${prefixGroupHeaders}
          <th colspan="3">Total Aplikasi TJ</th>
          <th colspan="3">Settled Partner</th>
          <th colspan="3">Selisih (TJ - Partner)</th>
        </tr>
        <tr>
          ${prefixSubHeaders}
          <th>Trx</th><th>Nominal</th><th>MDR</th>
          <th>Trx</th><th>Nominal</th><th>MDR</th>
          <th>Trx</th><th>Nominal</th><th>MDR</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRowsHtml}
        ${totalRowHtml}
      </tbody>
    </table>
  `;
}

export function buildBarDocumentHtml(
  d: BarDocData,
  opts: {
    nomorSurat: string;
    signDate: string;
    periodText: string;
    unusedTrx: number;
    includeAppendix: boolean;
  }
): string {
  const p = d.profile;
  const noSurat = opts.nomorSurat.trim() || 'BK.01.03/____/PT.TJ/____/2026';
  const periodText = (opts.periodText.trim() || `${d.sDate} S.D. ${d.eDate}`).toUpperCase();
  const pembukaTanggal = formatTanggalBarTerbilang(opts.signDate);
  const rateStr = d.rate.toLocaleString('id-ID', {minimumFractionDigits: 1, maximumFractionDigits: 2}) + '%';

  const diffSubTrx = Math.abs(d.tjSubTrx - d.ptSubTrx);
  const diffSubNom = Math.abs(d.tjSubNom - d.ptSubNom);
  const diffNonSubTrx = Math.abs(d.tjNonSubTrx - d.ptNonSubTrx);
  const diffNonSubNom = Math.abs(d.tjNonSubNom - d.ptNonSubNom);

  const subDiffParagraph =
    diffSubTrx > 0 || diffSubNom > 0
      ? `<p>Data settlement ${escHtml(p.companyName)} adalah sebanyak <b>${fmtNum(d.ptSubTrx)}</b> transaksi dengan nilai <b>${fmtRpBar(d.ptSubNom)}</b> (<i>${terbilangAngka(d.ptSubNom)} rupiah</i>). Terdapat selisih transaksi sebanyak <b>${fmtNum(diffSubTrx)}</b> transaksi senilai <b>${fmtRpBar(diffSubNom)}</b> (<i>${terbilangAngka(diffSubNom)} rupiah</i>) yang sedang dalam proses pengecekan/tindak lanjut (matriks harian terlampir).</p>`
      : `<p>Data settlement ${escHtml(p.companyName)} telah sesuai dengan sistem Transjakarta sebanyak <b>${fmtNum(d.ptSubTrx)}</b> transaksi senilai <b>${fmtRpBar(d.ptSubNom)}</b> (<i>${terbilangAngka(d.ptSubNom)} rupiah</i>).</p>`;

  const nonSubDiffParagraph =
    diffNonSubTrx > 0 || diffNonSubNom > 0
      ? `<p>Data settlement ${escHtml(p.companyName)} adalah sebanyak <b>${fmtNum(d.ptNonSubTrx)}</b> transaksi senilai <b>${fmtRpBar(d.ptNonSubNom)}</b> (<i>${terbilangAngka(d.ptNonSubNom)} rupiah</i>). Terdapat selisih transaksi sebanyak <b>${fmtNum(diffNonSubTrx)}</b> transaksi senilai <b>${fmtRpBar(diffNonSubNom)}</b> (<i>${terbilangAngka(diffNonSubNom)} rupiah</i>) yang sedang dalam proses pengecekan/tindak lanjut (matriks harian terlampir).</p>`
      : `<p>Data settlement ${escHtml(p.companyName)} telah sesuai dengan sistem Transjakarta sebanyak <b>${fmtNum(d.ptNonSubTrx)}</b> transaksi senilai <b>${fmtRpBar(d.ptNonSubNom)}</b> (<i>${terbilangAngka(d.ptNonSubNom)} rupiah</i>).</p>`;

  const pksClause =
    p.pksPartner && p.pksPartner !== '-'
      ? `Berdasarkan Perjanjian Kerjasama antara PT Transportasi Jakarta dan ${escHtml(p.companyName)} dengan nomor Transjakarta : <b>${escHtml(p.pksTj)}</b> dan nomor ${escHtml(p.companyName)} : <b>${escHtml(p.pksPartner)}</b> tentang pemesanan dan pembayaran digital tiket layanan Transjakarta berbasis mobile application, adalah sebagai berikut :`
      : `Berdasarkan Perjanjian Kerjasama antara PT Transportasi Jakarta dan ${escHtml(p.companyName)} dengan Nomor <b>${escHtml(p.pksTj)}</b> tentang Pemesanan dan Pembayaran Digital Tiket Layanan Transjakarta Berbasis Mobile Application, diperoleh hasil rekonsiliasi sebagai berikut :`;

  let appendixHtml = '';
  if (opts.includeAppendix) {
    const subTableHtml = renderBarDailyMatrixTable(
      'A. Matriks Harian — Tiket Subsidi (REG + SHT + ASS)',
      d.dailySub,
      SUBSIDI_PREFIXES
    );
    const nonSubTableHtml = renderBarDailyMatrixTable(
      'B. Matriks Harian — Tiket Non-Subsidi (RTS + ORF + ODJ)',
      d.dailyNonSub,
      NON_SUBSIDI_PREFIXES
    );

    appendixHtml = `
      <div class="bar-appendix">
        <div style="font-weight:bold; font-size:10pt; margin-bottom:2px; text-transform:uppercase;">
          LAMPIRAN BERITA ACARA REKONSILIASI (${escHtml(noSurat)}) — MATRIKS HARIAN (${escHtml(d.sof)})
        </div>
        <div style="font-size:8.5pt; margin-bottom:8px;">
          Periode: <b>${escHtml(periodText)}</b> · Tarif MDR: <b>${escHtml(rateStr)}</b> (Nominal dan MDR dalam Rupiah)
        </div>
        ${subTableHtml}
        ${nonSubTableHtml}
      </div>
    `;
  }

  return `
    <h2>
      BERITA ACARA REKONSILIASI<br>
      PEMESANAN DAN PEMBAYARAN DIGITAL TIKET LAYANAN TRANSJAKARTA BERBASIS MOBILE APPLICATION MELALUI ${escHtml(p.brandLabel)} UNTUK MENENTUKAN BIAYA TRANSAKSI/MDR<br>
      ${escHtml(periodText)}
    </h2>
    <div class="bar-no">NOMOR: ${escHtml(noSurat)}</div>

    <p>${escHtml(pembukaTanggal)}, telah dilaksanakan Rekonsiliasi Atas Pemesanan dan Pembayaran Digital Tiket Layanan Transjakarta Berbasis Mobile Application melalui ${escHtml(p.brandLabel)} untuk menentukan Biaya Transaksi/Merchant Discount Rate (MDR) sebesar <b>${rateStr}</b> dari seluruh transaksi yang sukses settled dan dibayarkan ke Transjakarta antara:</p>

    <p style="margin-bottom:4px;"><b>Pihak PT. Transportasi Jakarta ("Transjakarta") diwakili oleh:</b></p>
    <table class="bar-rep-tbl">
      <tr><td style="width:110px;">Nama</td><td style="width:15px;">:</td><td>${escHtml(p.tjSignerName)}</td></tr>
      <tr><td>Jabatan</td><td>:</td><td>${escHtml(p.tjSignerTitle)}</td></tr>
    </table>

    <p style="margin-bottom:4px;"><b>Pihak ${escHtml(p.companyName)} (“${escHtml(d.sof)}”) diwakili oleh:</b></p>
    <table class="bar-rep-tbl">
      <tr><td style="width:110px;">Nama</td><td style="width:15px;">:</td><td>${escHtml(p.partnerSignerName)}</td></tr>
      <tr><td>Jabatan</td><td>:</td><td>${escHtml(p.partnerSignerTitle)}</td></tr>
    </table>

    <p>${pksClause}</p>

    <ol class="bar-list">
      <li>
        <b>Transaksi Pembelian Tiket Subsidi (Reguler).</b>
        <p>Data transaksi pembelian tiket subsidi (reguler) melalui ${escHtml(d.sof)} pada aplikasi Transjakarta yang terekam pada sistem Transjakarta ${escHtml(periodText.toLowerCase())} totalnya adalah sebanyak <b>${fmtNum(d.tjSubTrx)}</b> transaksi senilai <b>${fmtRpBar(d.tjSubNom)}</b> (<i>${terbilangAngka(d.tjSubNom)} rupiah</i>), yang terdiri dari transaksi yang terpakai sebanyak <b>${fmtNum(d.tjSubTrx - opts.unusedTrx)}</b> transaksi dan yang tidak terpakai sebanyak <b>${fmtNum(opts.unusedTrx)}</b> transaksi (matriks harian terlampir).</p>
        ${subDiffParagraph}
        <p>Biaya MDR atas transaksi pembelian tiket subsidi (reguler) yang dibebankan kepada Transjakarta adalah sebesar <b>${fmtRpBar(d.mdrSub)}</b> (<i>${terbilangAngka(d.mdrSub)} rupiah</i>) sudah termasuk pajak (PPN).</p>
      </li>
      <li>
        <b>Transaksi Pembelian Tiket Non Subsidi.</b>
        <p>Data transaksi pembelian tiket non subsidi melalui ${escHtml(d.sof)} pada aplikasi Transjakarta yang tercatat pada sistem Transjakarta ${escHtml(periodText.toLowerCase())} totalnya adalah sebanyak <b>${fmtNum(d.tjNonSubTrx)}</b> transaksi senilai <b>${fmtRpBar(d.tjNonSubNom)}</b> (<i>${terbilangAngka(d.tjNonSubNom)} rupiah</i>).</p>
        ${nonSubDiffParagraph}
        <p>Biaya MDR atas transaksi pembelian tiket non subsidi yang dibebankan kepada Transjakarta adalah sebesar <b>${fmtRpBar(d.mdrNonSub)}</b> (<i>${terbilangAngka(d.mdrNonSub)} rupiah</i>) sudah termasuk pajak (PPN).</p>
      </li>
      <li>
        <b>Total Biaya Merchant Discount Rate (MDR).</b>
        <p>Total Biaya MDR yang dibebankan kepada dan dibayarkan oleh PT. Transportasi Jakarta atas transaksi pembelian tiket subsidi (reguler) dan tiket non subsidi melalui ${escHtml(d.sof)} pada aplikasi Transjakarta ${escHtml(periodText.toLowerCase())} adalah sebesar <b>${fmtRpBar(d.mdrTotal)}</b> (<i>${terbilangAngka(d.mdrTotal)} rupiah</i>) sudah termasuk pajak (PPN).</p>
      </li>
    </ol>

    <p>Berita Acara Rekonsiliasi ini dapat diperbaharui di kemudian hari dengan kesepakatan kedua belah pihak.</p>
    <p>Demikian Berita Acara ini dibuat sebagai hasil yang telah disepakati bersama untuk dapat dipergunakan sebagaimana mestinya.</p>

    <div class="bar-sign-grid">
      <div>
        <div>${escHtml(p.companyName.toUpperCase())}</div>
        <div class="bar-sign-space"></div>
        <div style="text-decoration:underline;">${escHtml(p.partnerSignerName.toUpperCase())}</div>
        <div>${escHtml(p.partnerSignerTitle.toUpperCase())}</div>
      </div>
      <div>
        <div>PT. TRANSPORTASI JAKARTA</div>
        <div class="bar-sign-space"></div>
        <div style="text-decoration:underline;">${escHtml(p.tjSignerName.toUpperCase())}</div>
        <div>${escHtml(p.tjSignerTitle.toUpperCase())}</div>
      </div>
    </div>

    ${appendixHtml}
  `;
}

export function downloadBarWord(sof: string, contentHtml: string) {
  const wordHtml = `
    <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
    <head><meta charset='utf-8'><title>BAR_${sof}</title>
    <style>
      body { font-family: "PT Sans", Arial, sans-serif; font-size: 11pt; line-height: 1.5; color: #000; }
      h2 { text-align: center; font-size: 12pt; font-weight: bold; margin: 0; text-transform: uppercase; }
      .bar-no { text-align: center; font-weight: bold; margin-bottom: 16pt; }
      p { text-align: justify; margin: 8pt 0; }
      .bar-rep-tbl { margin-left: 24pt; border-collapse: collapse; font-size: 11pt; }
      .bar-rep-tbl td { padding: 2pt 4pt; }
      .bar-sign-grid { width: 100%; margin-top: 28pt; font-size: 11pt; }
      .bar-appendix { page-break-before: always; font-family: "PT Sans", Arial, sans-serif; font-size: 8.5pt; }
      .bar-appendix table { width: 100%; border-collapse: collapse; font-size: 7.5pt; margin-bottom: 14pt; }
      .bar-appendix th { background: #1e293b; color: #ffffff; border: 1px solid #000; padding: 3pt 4pt; text-align: center; }
      .bar-appendix td { border: 1px solid #000; padding: 2.5pt 4pt; white-space: nowrap; }
    </style>
    </head>
    <body>${contentHtml}</body></html>
  `;
  const blob = new Blob(['\ufeff', wordHtml], {type: 'application/msword'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `BAR_MDR_${sof}_${new Date().toISOString().slice(0, 10)}.doc`;
  a.click();
}

export function downloadExcel6Sheet(st: ComputedReconState, adjustmentHistoryLog: AdjustmentLogEntry[]) {
  const wb = XLSX.utils.book_new();

  function addTotals<T extends object>(rows: T[]): Array<Record<string, unknown>> {
    if (!rows.length) return [];
    const first = rows[0] as Record<string, unknown>;
    const cols = Object.keys(first);
    const tot: Record<string, unknown> = {};
    cols.forEach((c, idx) => {
      if (idx === 0) tot[c] = 'TOTAL';
      else if (typeof first[c] === 'number') {
        tot[c] = rows.reduce(
          (a, x) => a + (Number((x as Record<string, unknown>)[c]) || 0),
          0
        );
      } else {
        tot[c] = '';
      }
    });
    return [...(rows as Array<Record<string, unknown>>), tot];
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(addTotals(st.dailySub)), '1_Rekap_Subsidi');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(addTotals(st.dailyNonSub)), '2_Rekap_Non_Subsidi');

  const diffClean = st.diffList.length
    ? st.diffList.map(({adj_attachment_data: _a, key: _k, ...rest}) => rest)
    : [{Info: 'Tidak ada transaksi selisih pada periode ini'}];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(diffClean), '3_Detail_Invoice_Selisih');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(st.sofSummary), '4_Ringkasan_SOF');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(addTotals(st.journalRows)), '5_Jurnal_Akuntansi');

  const auditClean = adjustmentHistoryLog.length
    ? adjustmentHistoryLog.map(({attachmentData: _a, key: _k, ...rest}) => rest)
    : [{Info: 'Belum ada penyesuaian manual yang dicatat'}];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(auditClean), '6_Log_Penyesuaian_Manual');

  const fname = `Rekon_TJ_${st.sofFilter.replace(/\s+/g, '_')}_${st.sDate}_${st.eDate}.xlsx`;
  XLSX.writeFile(wb, fname);
}

export function downloadFilteredDiffExcel(list: DiffItem[], sDate: string, eDate: string) {
  const clean = list.map(({adj_attachment_data: _a, key: _k, ...rest}) => rest);
  if (!clean.length) return;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(clean), 'Daftar_Invoice_Selisih');
  XLSX.writeFile(wb, `Audit_Selisih_TJ_${sDate}_${eDate}.xlsx`);
}
