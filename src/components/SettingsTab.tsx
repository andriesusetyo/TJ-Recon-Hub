import React, {useEffect, useState} from 'react';
import {Plus, Save, Trash2} from 'lucide-react';
import {AppConfig, BarProfile} from '../types/recon';
import {getBarProfile, getMdrRate} from '../utils/formatters';

interface SettingsTabProps {
  appConfig: AppConfig;
  onUpdateConfig: (next: AppConfig) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

interface EditableSofRow {
  sof: string;
  isBuiltIn: boolean;
  mdrRate: string;
  profile: BarProfile;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  appConfig,
  onUpdateConfig,
  onNotify,
}) => {
  const [rows, setRows] = useState<EditableSofRow[]>([]);

  const [newName, setNewName] = useState('');
  const [newMdr, setNewMdr] = useState('0.70');
  const [newExt, setNewExt] = useState<'csv' | 'xlsx' | 'txt'>('csv');
  const [newFilePattern, setNewFilePattern] = useState('');
  const [newColInv, setNewColInv] = useState('');
  const [newColAmt, setNewColAmt] = useState('');
  const [newColDate, setNewColDate] = useState('');
  const [newColStat, setNewColStat] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newPksTj, setNewPksTj] = useState('');
  const [newPksPartner, setNewPksPartner] = useState('');
  const [newSignPartner, setNewSignPartner] = useState('');
  const [newSignTj, setNewSignTj] = useState('Muhammad Pandito Pratama | Kepala Divisi Penjualan');

  const [formError, setFormError] = useState<string>('');
  const [formSuccess, setFormSuccess] = useState<string>('');
  const [recentlyAddedSof, setRecentlyAddedSof] = useState<string>('');

  useEffect(() => {
    const customNames = appConfig.customSofs
      .map(c => String(c.name || '').toUpperCase().trim())
      .filter(Boolean);
    const allSofs = Array.from(new Set(['GOPAY', 'BLU', 'KREDIVO', ...customNames]));
    setRows(
      allSofs.map(s => ({
        sof: s,
        isBuiltIn: ['GOPAY', 'BLU', 'KREDIVO'].includes(s),
        mdrRate: getMdrRate(s, appConfig).toFixed(2),
        profile: {...getBarProfile(s, appConfig)},
      }))
    );
  }, [appConfig]);

  const updateRowField = (
    sof: string,
    field: 'mdrRate' | keyof BarProfile,
    value: string
  ) => {
    setRows(prev =>
      prev.map(r => {
        if (r.sof !== sof) return r;
        if (field === 'mdrRate') return {...r, mdrRate: value};
        return {...r, profile: {...r.profile, [field]: value}};
      })
    );
  };

  const handleSaveAll = () => {
    const nextConfig: AppConfig = {
      mdrRates: {...appConfig.mdrRates},
      barProfiles: {...appConfig.barProfiles},
      customSofs: appConfig.customSofs.map(c => ({...c})),
    };
    for (const r of rows) {
      const rateVal = parseFloat(r.mdrRate) || 0;
      nextConfig.mdrRates[r.sof] = rateVal;
      const cust = nextConfig.customSofs.find(c => c.name === r.sof);
      if (cust) cust.mdrRate = rateVal;
      nextConfig.barProfiles[r.sof] = {...r.profile};
    }
    onUpdateConfig(nextConfig);
    onNotify('Tarif MDR final (%) dan Profil Berita Acara (BAR) berhasil disimpan.');
  };

  const handleAddCustomSof = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormSuccess('');
    const name = newName.toUpperCase().trim();
    const colInv = newColInv.trim();
    const colAmt = newColAmt.trim();

    if (!name || !colInv || !colAmt) {
      const missing: string[] = [];
      if (!name) missing.push('1. Nama Kode SOF');
      if (!colInv) missing.push('5. Kolom Invoice / Order ID');
      if (!colAmt) missing.push('6. Kolom Nominal Gross');
      const msg = `Wajib diisi: ${missing.join(', ')}.`;
      setFormError(msg);
      onNotify(msg, true);
      return;
    }
    if (['GOPAY', 'BLU', 'KREDIVO'].includes(name)) {
      const msg = `Nama SOF "${name}" sudah terdaftar sebagai SOF bawaan. Ubah nilainya langsung di tabel atas.`;
      setFormError(msg);
      onNotify(msg, true);
      return;
    }

    const mdrRate = parseFloat(newMdr) || 0;
    const signPtRaw = newSignPartner.split('|');
    const signTjRaw = newSignTj.split('|');

    const nextConfig: AppConfig = {
      mdrRates: {...appConfig.mdrRates, [name]: mdrRate},
      barProfiles: {
        ...appConfig.barProfiles,
        [name]: {
          companyName: newCompany.trim() || `PT Partner ${name}`,
          brandLabel: `CHANNEL PEMBAYARAN “${name}”`,
          pksTj: newPksTj.trim() || 'HK.05.00/____/PT.TJ/____/2026',
          pksPartner: newPksPartner.trim() || '-',
          partnerSignerName: (signPtRaw[0] || 'Pejabat Partner').trim(),
          partnerSignerTitle: (signPtRaw[1] || 'Jabatan Partner').trim(),
          tjSignerName: (signTjRaw[0] || 'Muhammad Pandito Pratama').trim(),
          tjSignerTitle: (signTjRaw[1] || 'Kepala Divisi Penjualan').trim(),
        },
      },
      customSofs: [
        ...appConfig.customSofs.filter(c => c.name !== name),
        {
          name,
          mdrRate,
          ext: newExt,
          filePattern: newFilePattern.trim(),
          colInv,
          colAmt,
          colDate: newColDate.trim(),
          colStat: newColStat.trim(),
        },
      ],
    };

    onUpdateConfig(nextConfig);
    setNewName('');
    setNewFilePattern('');
    setNewColInv('');
    setNewColAmt('');
    setNewColDate('');
    setNewColStat('');
    setNewCompany('');
    setNewPksTj('');
    setNewPksPartner('');
    setNewSignPartner('');
    setRecentlyAddedSof(name);
    const okMsg = `SOF baru "${name}" berhasil ditambahkan ke daftar konfigurasi di atas. Untuk memunculkannya di Dashboard, Filter SOF, Matriks Harian & BAR, unggah ulang file data TJ & file Partner "${name}".`;
    setFormSuccess(okMsg);
    onNotify(`SOF baru "${name}" & profil BAR berhasil ditambahkan.`);
  };

  const handleRemoveCustom = (sofName: string) => {
    const nextConfig: AppConfig = {
      mdrRates: {...appConfig.mdrRates},
      barProfiles: {...appConfig.barProfiles},
      customSofs: appConfig.customSofs.filter(c => c.name !== sofName),
    };
    delete nextConfig.mdrRates[sofName];
    delete nextConfig.barProfiles[sofName];
    onUpdateConfig(nextConfig);
    onNotify(`SOF "${sofName}" dihapus dari konfigurasi.`);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            Pengaturan Tarif MDR Final (%), Profil PKS &amp; Penanda Tangan BAR per SOF
          </h2>
          <button
            type="button"
            onClick={handleSaveAll}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            Simpan Semua Perubahan
          </button>
        </div>
        <p className="mb-4 text-xs text-slate-500">
          Setiap SOF memiliki konfigurasi tarif MDR final (%) serta identitas perusahaan partner, nomor &amp; tanggal PKS, dan nama/jabatan penanda tangan untuk penerbitan otomatis Berita Acara Rekonsiliasi (BAR).
        </p>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                <th className="bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Channel (SOF)</th>
                <th className="bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Tarif MDR (%)</th>
                <th className="bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Nama Badan Hukum Partner</th>
                <th className="bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">No. &amp; Tgl PKS Transjakarta</th>
                <th className="bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">No. &amp; Tgl PKS Partner</th>
                <th className="bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Penanda Tangan Partner</th>
                <th className="bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Penanda Tangan TJ</th>
                <th className="bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(r => (
                <tr
                  key={r.sof}
                  className={`align-top hover:bg-slate-50 ${
                    recentlyAddedSof === r.sof ? 'bg-emerald-50' : ''
                  }`}
                >
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <div className="font-bold text-slate-900">{r.sof}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.isBuiltIn ? 'Bawaan' : 'Custom'}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="number"
                      step="0.01"
                      value={r.mdrRate}
                      onChange={e => updateRowField(r.sof, 'mdrRate', e.target.value)}
                      className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="text"
                      value={r.profile.companyName}
                      onChange={e => updateRowField(r.sof, 'companyName', e.target.value)}
                      className="min-w-[175px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="text"
                      value={r.profile.pksTj}
                      onChange={e => updateRowField(r.sof, 'pksTj', e.target.value)}
                      className="min-w-[195px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="text"
                      value={r.profile.pksPartner}
                      onChange={e => updateRowField(r.sof, 'pksPartner', e.target.value)}
                      className="min-w-[165px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </td>
                  <td className="px-3 py-2.5 space-y-1.5">
                    <input
                      type="text"
                      value={r.profile.partnerSignerName}
                      onChange={e => updateRowField(r.sof, 'partnerSignerName', e.target.value)}
                      placeholder="Nama"
                      className="min-w-[155px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={r.profile.partnerSignerTitle}
                      onChange={e => updateRowField(r.sof, 'partnerSignerTitle', e.target.value)}
                      placeholder="Jabatan"
                      className="min-w-[155px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </td>
                  <td className="px-3 py-2.5 space-y-1.5">
                    <input
                      type="text"
                      value={r.profile.tjSignerName}
                      onChange={e => updateRowField(r.sof, 'tjSignerName', e.target.value)}
                      placeholder="Nama"
                      className="min-w-[155px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={r.profile.tjSignerTitle}
                      onChange={e => updateRowField(r.sof, 'tjSignerTitle', e.target.value)}
                      placeholder="Jabatan"
                      className="min-w-[155px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {r.isBuiltIn ? (
                      <span className="text-xs font-semibold text-slate-600">Aktif</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRemoveCustom(r.sof)}
                        className="inline-flex items-center gap-1 rounded border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        Hapus
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-1 text-base font-bold text-slate-900">
          Tambah Channel Pembayaran (SOF) Baru (Lengkap dengan Parser &amp; Profil BAR)
        </h3>
        <p className="mb-4 text-xs text-slate-500">
          Daftarkan SOF baru (misal QRIS, OVO, DANA, ShopeePay) beserta pemetaan kolom file partner dan profil Berita Acara Rekonsiliasinya.
        </p>

        <form onSubmit={handleAddCustomSof}>
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-800">
                1. Nama Kode SOF (sesuai Metabase TJ) <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="Contoh: OVO atau QRIS"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">2. Tarif MDR Final (%) incl. PPN</label>
              <input
                type="number"
                step="0.01"
                value={newMdr}
                onChange={e => setNewMdr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">3. Format File Partner</label>
              <select
                value={newExt}
                onChange={e => setNewExt(e.target.value as 'csv' | 'xlsx' | 'txt')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="csv">CSV (.csv)</option>
                <option value="xlsx">Excel (.xlsx / .xls)</option>
                <option value="txt">Text Pipe/Delimited (.txt)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">4. Kata Kunci Nama File (opsional)</label>
              <input
                type="text"
                value={newFilePattern}
                onChange={e => setNewFilePattern(e.target.value)}
                placeholder="Contoh: ovo atau qris"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">
                5. Kolom Invoice / Order ID <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={newColInv}
                onChange={e => setNewColInv(e.target.value)}
                placeholder="Contoh: order_id / reference_no"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">
                6. Kolom Nominal Gross <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={newColAmt}
                onChange={e => setNewColAmt(e.target.value)}
                placeholder="Contoh: gross_amount / amount"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">7. Kolom Tanggal Transaksi</label>
              <input
                type="text"
                value={newColDate}
                onChange={e => setNewColDate(e.target.value)}
                placeholder="Contoh: transaction_time / date"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">8. Kolom Status Sukses (opsional)</label>
              <input
                type="text"
                value={newColStat}
                onChange={e => setNewColStat(e.target.value)}
                placeholder="Contoh: status=settlement"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">9. Nama Badan Hukum Partner (BAR)</label>
              <input
                type="text"
                value={newCompany}
                onChange={e => setNewCompany(e.target.value)}
                placeholder="Contoh: PT Visionet Internasional"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">10. No. &amp; Tgl PKS Transjakarta</label>
              <input
                type="text"
                value={newPksTj}
                onChange={e => setNewPksTj(e.target.value)}
                placeholder="Contoh: HK.05.00/1800/PT.TJ/VIII/2025"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">11. No. &amp; Tgl PKS Partner</label>
              <input
                type="text"
                value={newPksPartner}
                onChange={e => setNewPksPartner(e.target.value)}
                placeholder="Contoh: 045/PKS-OVO/VIII/2025"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">12. Penanda Tangan Partner (Nama | Jabatan)</label>
              <input
                type="text"
                value={newSignPartner}
                onChange={e => setNewSignPartner(e.target.value)}
                placeholder="Contoh: Budi Santoso | Head of Enterprise"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-800">13. Penanda Tangan TJ (Nama | Jabatan)</label>
              <input
                type="text"
                value={newSignTj}
                onChange={e => setNewSignTj(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          {formError && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {formError}
            </div>
          )}

          {formSuccess && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
              {formSuccess}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Daftarkan SOF Baru &amp; Profil BAR
            </button>
            <span className="text-[11px] text-slate-500">
              Kolom bertanda <span className="text-red-600 font-semibold">*</span> wajib diisi. Untuk beberapa alternatif nama kolom, pisahkan dengan tanda <code>/</code> atau <code>,</code>.
            </span>
          </div>
        </form>
      </div>
    </div>
  );
};
