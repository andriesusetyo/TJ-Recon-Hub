export const SUBSIDI_PREFIXES = ['REG', 'SHT', 'ASS'] as const;
export const NON_SUBSIDI_PREFIXES = ['RTS', 'ORF', 'ODJ'] as const;
export const ALL_PREFIXES = [...SUBSIDI_PREFIXES, ...NON_SUBSIDI_PREFIXES] as const;

export type AdjStatusType =
  | 'SETTLED_TO_TJ'
  | 'TJ_DATA_MISSING'
  | 'FAILED_REFUND_VOID'
  | 'PENDING_CLAIM_PARTNER'
  | 'CUTOFF_TIMING';

export interface AdjStatusMetaItem {
  label: string;
  shortLabel: string;
  tone: 'ok' | 'warn' | 'amber' | 'neutral';
  chargeMdr: boolean;
}

export const ADJ_STATUS_META: Record<AdjStatusType, AdjStatusMetaItem> = {
  SETTLED_TO_TJ: {
    label: 'Diakui Settled & Dibayar ke TJ',
    shortLabel: 'Settled ke TJ (Kena MDR)',
    tone: 'ok',
    chargeMdr: true,
  },
  TJ_DATA_MISSING: {
    label: 'Data TJ Kurang / Failed (Partner Settle ke TJ)',
    shortLabel: 'Top-Up Data TJ (Kena MDR)',
    tone: 'ok',
    chargeMdr: true,
  },
  FAILED_REFUND_VOID: {
    label: 'Gagal Settle / Refund / Void (Tidak Masuk TJ)',
    shortLabel: 'Gagal/Refund (Bebas MDR)',
    tone: 'neutral',
    chargeMdr: false,
  },
  PENDING_CLAIM_PARTNER: {
    label: 'Klaim Kurang Bayar ke Partner (Pending Settlement)',
    shortLabel: 'Klaim Partner (MDR Ditangguhkan)',
    tone: 'warn',
    chargeMdr: false,
  },
  CUTOFF_TIMING: {
    label: 'Selisih Beda Hari (Cut-Off H-1 / H+1)',
    shortLabel: 'Beda Hari Cut-Off',
    tone: 'amber',
    chargeMdr: false,
  },
};

export interface BarProfile {
  companyName: string;
  brandLabel: string;
  pksTj: string;
  pksPartner: string;
  partnerSignerName: string;
  partnerSignerTitle: string;
  tjSignerName: string;
  tjSignerTitle: string;
}

export const DEFAULT_BAR_PROFILES: Record<string, BarProfile> = {
  GOPAY: {
    companyName: 'PT Dompet Anak Bangsa',
    brandLabel: 'E-WALLET “GOPAY”',
    pksTj: 'HK.05.00/1363/PT.TJ/VI/2025 tertanggal 11 Juni 2025',
    pksPartner: '027/DAB/GO-PAY/JKT/PKS/VI/2025',
    partnerSignerName: 'Edwin Sutanto',
    partnerSignerTitle: 'Enterprise Payment Senior Manager',
    tjSignerName: 'Gatot Indra Koswara',
    tjSignerTitle: 'Plt. Kepala Divisi Penjualan',
  },
  BLU: {
    companyName: 'PT Bank Digital BCA',
    brandLabel: 'E-WALLET “blu by BCA DIGITAL”',
    pksTj: 'HK.05.00/1600/PT.TJ/VII/2025',
    pksPartner: '161/HKM/PKS-DB/VI/2025',
    partnerSignerName: 'Edwin Tirta',
    partnerSignerTitle: 'Kepala Divisi Retail & Digital Business',
    tjSignerName: 'Gatot Indra Koswara',
    tjSignerTitle: 'Plt. Kepala Divisi Penjualan',
  },
  KREDIVO: {
    companyName: 'PT Kredivo Finance Indonesia',
    brandLabel: 'E-WALLET “KREDIVO”',
    pksTj: 'HK.1416.1 tertanggal 16 Juni 2025',
    pksPartner: '-',
    partnerSignerName: 'Dwi Septiani',
    partnerSignerTitle: 'Kuasa Direktur',
    tjSignerName: 'Muhammad Pandito Pratama',
    tjSignerTitle: 'Kepala Divisi Penjualan',
  },
};

export interface CustomSofDef {
  name: string;
  mdrRate: number;
  ext: 'csv' | 'xlsx' | 'txt';
  filePattern: string;
  colInv: string;
  colAmt: string;
  colDate: string;
  colStat: string;
}

export interface AppConfig {
  mdrRates: Record<string, number>;
  barProfiles: Record<string, BarProfile>;
  customSofs: CustomSofDef[];
}

export const DEFAULT_CONFIG: AppConfig = {
  mdrRates: {
    GOPAY: 0.4,
    BLU: 0.5,
    KREDIVO: 0.4,
  },
  barProfiles: JSON.parse(JSON.stringify(DEFAULT_BAR_PROFILES)),
  customSofs: [],
};

export interface RawTransaction {
  source_type: 'APP' | 'PARTNER';
  sof: string;
  kategori: 'SUBSIDI' | 'NON_SUBSIDI';
  prefix: string;
  tx_date: string;
  invoice_no: string;
  gross_amount: number;
  status: string;
  raw_file: string;
  is_manual_adj?: boolean;
}

export interface TjSupportRecord {
  sof: string;
  invoice_no: string;
  status: string;
  gross_amount: number;
  tx_date: string;
  raw_file: string;
}

export interface RawRekKoran {
  tx_date: string;
  sof: string;
  kategori: 'SUBSIDI' | 'NON_SUBSIDI';
  nominal: number;
  uraian: string;
  source_file: string;
}

export interface FileScanLog {
  file: string;
  jenis: string;
  baris: number;
  uploadedAt?: string;
}

export interface ImportSkipGroup {
  File: string;
  Alasan: string;
  Jumlah_Baris: number;
  Nominal: number;
}

export interface ImportAssumedGroup {
  File: string;
  Diasumsikan_Sebagai: string;
  Jumlah_Baris: number;
  Nominal: number;
}

export interface ImportReport {
  skipCounts: Map<string, ImportSkipGroup>;
  skipDetails: Array<{File: string; Alasan: string; Invoice: string; SOF: string; Nominal: number}>;
  dups: Array<{
    Jenis: string;
    Sumber: string;
    SOF: string;
    Invoice: string;
    Status: string;
    Nominal_Sebelumnya: number;
    Nominal_Baru: number;
    File_Sebelumnya: string;
    File_Baru: string;
  }>;
  dupSame: number;
  dupDiff: number;
  assumedGroups: Map<string, ImportAssumedGroup>;
  assumed: Array<{
    File: string;
    Invoice: string;
    SOF: string;
    Nominal: number;
    Diasumsikan_Sebagai: string;
  }>;
  assumedCount: number;
  tjSupportCount: number;
  tjSupportBreakdown: Record<string, number>;
}

export interface ManualAdjustment {
  key: string;
  invoice_no: string;
  sof: string;
  tx_date: string;
  kategori: 'SUBSIDI' | 'NON_SUBSIDI';
  adjStatus: AdjStatusType;
  adjStatusLabel: string;
  adjustedAmount: number;
  mdrImpact: number;
  picName: string;
  picRole: string;
  notes: string;
  attachmentName: string;
  attachmentData: string;
  updatedAt: string;
}

export interface AdjustmentLogEntry {
  logId: string;
  key: string;
  invoice_no: string;
  sof: string;
  tx_date: string;
  kategori: 'SUBSIDI' | 'NON_SUBSIDI';
  adjStatus: AdjStatusType | 'REVERTED';
  adjStatusLabel: string;
  adjustedAmount: number;
  mdrImpact: number;
  picName: string;
  picRole: string;
  notes: string;
  attachmentName: string;
  attachmentData: string;
  updatedAt: string;
}

export interface DiffItem {
  key: string;
  tx_date: string;
  sof: string;
  kategori: 'SUBSIDI' | 'NON_SUBSIDI';
  prefix: string;
  invoice_no: string;
  app_amt: number;
  partner_amt: number;
  raw_diff_amt: number;
  diff_amt: number;
  keterangan: string;
  tj_support_status: string;
  tj_support_amount: number;
  tj_support_date: string;
  adj_status: AdjStatusType | 'INFO_IGNORED' | '';
  adj_status_label: string;
  adj_pic: string;
  adj_notes: string;
  adj_updated_at: string;
  adj_attachment_name: string;
  adj_attachment_data: string;
}

export interface DailyMatrixRow {
  Tanggal: string;
  [key: string]: string | number;
  TJ_Total_Trx: number;
  TJ_Total_Nominal: number;
  MDR_TJ: number;
  Partner_Trx: number;
  Partner_Nominal: number;
  MDR_Partner: number;
  Selisih_Trx: number;
  Selisih_Nominal: number;
  Selisih_MDR: number;
}

export interface SofSummaryRow {
  SOF: string;
  Tarif_MDR_Persen: string;
  TJ_Trx: number;
  TJ_Subsidi: number;
  TJ_Non_Subsidi: number;
  TJ_Total_Nominal: number;
  MDR_TJ: number;
  Partner_Trx: number;
  Partner_Total_Nominal: number;
  MDR_Dibayar_TJ: number;
  Selisih_Nominal: number;
  Selisih_MDR: number;
  Status: string;
}

export interface JournalRow {
  SOF: string;
  Pos_Akun: string;
  Kode_Akun: string;
  Debit: number;
  Kredit: number;
  Catatan: string;
}

export interface PrefixSummaryRow {
  kategori: 'SUBSIDI' | 'NON_SUBSIDI';
  prefix: string;
  tiket: number;
  nominal: number;
  mdr: number;
}

export interface ComputedReconState {
  periodLabel: string;
  sDate: string;
  eDate: string;
  sofFilter: string;
  dailySub: DailyMatrixRow[];
  dailyNonSub: DailyMatrixRow[];
  diffList: DiffItem[];
  sofSummary: SofSummaryRow[];
  journalRows: JournalRow[];
  prefixSummary: PrefixSummaryRow[];
  hasRk: boolean;
}

export interface DbHistoryRecord {
  id: string;
  savedAt: string;
  periodLabel: string;
  sDate: string;
  eDate: string;
  sofFilter: string;
  totTj: number;
  totPt: number;
  totSelisih: number;
  totMdrPt: number;
  mismatchCount: number;
  snapshot: ComputedReconState;
}

export interface SerializedImportReport {
  skipCounts: ImportSkipGroup[];
  skipDetails: ImportReport['skipDetails'];
  dups: ImportReport['dups'];
  dupSame: number;
  dupDiff: number;
  assumedGroups: ImportAssumedGroup[];
  assumed: ImportReport['assumed'];
  assumedCount: number;
  tjSupportCount: number;
  tjSupportBreakdown: Record<string, number>;
}

export interface ActiveWorkspaceRecord {
  id: 'current';
  updatedAt: string;
  transactions: RawTransaction[];
  tjSupportEntries: Array<[string, TjSupportRecord]>;
  rekKoran: RawRekKoran[];
  scanLogs: FileScanLog[];
  report: SerializedImportReport | null;
}
