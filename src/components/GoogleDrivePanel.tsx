import React, {useCallback, useEffect, useState} from 'react';
import {User} from 'firebase/auth';
import {
  Cloud,
  CloudUpload,
  ExternalLink,
  FolderOpen,
  LogOut,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {AdjustmentLogEntry, AppConfig} from '../types/recon';
import {
  createDriveSqliteFile,
  deleteDriveSqliteFile,
  downloadDriveFileBuffer,
  DriveAuthError,
  DriveSqliteFile,
  googleSignIn,
  initAuth,
  listDriveSqliteFiles,
  logoutGoogleDrive,
  updateDriveSqliteFile,
} from '../utils/googleDrive';
import {exportSQLiteBytes} from '../utils/storage';
import {GoogleSignInButton} from './GoogleSignInButton';

interface GoogleDrivePanelProps {
  appConfig: AppConfig;
  adjustmentHistoryLog: AdjustmentLogEntry[];
  onImportSqliteBuffer: (buffer: ArrayBuffer, fileName: string) => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

function fmtBytes(raw?: string): string {
  const n = Number(raw || 0);
  if (!n) return '-';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export const GoogleDrivePanel: React.FC<GoogleDrivePanelProps> = ({
  appConfig,
  adjustmentHistoryLog,
  onImportSqliteBuffer,
  onNotify,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState('');

  const [files, setFiles] = useState<DriveSqliteFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [driveError, setDriveError] = useState('');

  const [newFileName, setNewFileName] = useState(
    () => `db_rekon_tj_${new Date().toISOString().slice(0, 10)}.sqlite`
  );
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'overwrite' | 'delete';
    file: DriveSqliteFile;
  } | null>(null);

  const fetchFiles = useCallback(
    async (activeToken: string) => {
      setLoadingFiles(true);
      setDriveError('');
      try {
        const list = await listDriveSqliteFiles(activeToken);
        setFiles(list);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          setToken(null);
          setUser(null);
          setAuthNotice(err.message);
        } else {
          setDriveError(err instanceof Error ? err.message : 'Gagal memuat file dari Google Drive.');
        }
      } finally {
        setLoadingFiles(false);
      }
    },
    []
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setIsCheckingAuth(false);
        fetchFiles(accessToken);
      },
      () => {
        setUser(null);
        setToken(null);
        setFiles([]);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [fetchFiles]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice('');
    setDriveError('');
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setToken(res.accessToken);
      await fetchFiles(res.accessToken);
      onNotify(`Terhubung ke Google Drive (${res.user.email || res.user.displayName || 'Akun Google'}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login dibatalkan atau pop-up diblokir.';
      setAuthNotice('Gagal masuk ke Google Drive. Pastikan pop-up diizinkan lalu coba kembali.');
      onNotify(msg, true);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logoutGoogleDrive();
    setUser(null);
    setToken(null);
    setFiles([]);
    setConfirmAction(null);
    onNotify('Koneksi Google Drive diputus.');
  };

  const handleAuthFailure = (err: unknown) => {
    if (err instanceof DriveAuthError) {
      setToken(null);
      setUser(null);
      setFiles([]);
      setAuthNotice(err.message);
      onNotify(err.message, true);
      return true;
    }
    return false;
  };

  const handleCreateNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const trimmed = newFileName.trim();
    if (!trimmed) {
      onNotify('Masukkan nama file .sqlite terlebih dahulu.', true);
      return;
    }
    setBusyActionId('__new__');
    setDriveError('');
    try {
      const bytes = await exportSQLiteBytes(appConfig, adjustmentHistoryLog);
      const created = await createDriveSqliteFile(token, trimmed, bytes);
      onNotify(
        `Arsip "${created.name}" berhasil disimpan ke Google Drive. Bagikan file tersebut di Drive agar rekan/atasan dapat melihatnya.`
      );
      await fetchFiles(token);
    } catch (err) {
      if (!handleAuthFailure(err)) {
        const msg = err instanceof Error ? err.message : 'Gagal menyimpan file ke Google Drive.';
        setDriveError(msg);
        onNotify(msg, true);
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const handleOpenFromDrive = async (file: DriveSqliteFile) => {
    if (!token) return;
    setBusyActionId(`open_${file.id}`);
    setDriveError('');
    try {
      const buf = await downloadDriveFileBuffer(token, file.id);
      await onImportSqliteBuffer(buf, file.name);
    } catch (err) {
      if (!handleAuthFailure(err)) {
        const msg = err instanceof Error ? err.message : 'Gagal mengunduh file dari Google Drive.';
        setDriveError(msg);
        onNotify(msg, true);
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const handleConfirmExecute = async () => {
    if (!token || !confirmAction) return;
    const {type, file} = confirmAction;
    setConfirmAction(null);
    setBusyActionId(`${type}_${file.id}`);
    setDriveError('');
    try {
      if (type === 'overwrite') {
        const bytes = await exportSQLiteBytes(appConfig, adjustmentHistoryLog);
        const updated = await updateDriveSqliteFile(token, file.id, bytes);
        onNotify(`File "${updated.name}" di Google Drive berhasil diperbarui.`);
      } else {
        await deleteDriveSqliteFile(token, file.id);
        onNotify(`File "${file.name}" dihapus dari Google Drive.`);
      }
      await fetchFiles(token);
    } catch (err) {
      if (!handleAuthFailure(err)) {
        const msg =
          err instanceof Error
            ? err.message
            : type === 'overwrite'
            ? 'Gagal memperbarui file di Google Drive.'
            : 'Gagal menghapus file di Google Drive.';
        setDriveError(msg);
        onNotify(msg, true);
      }
    } finally {
      setBusyActionId(null);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cloud className="h-4 w-4 text-blue-600" />
          <h2 className="text-base font-bold text-slate-900">
            Sinkronisasi File Arsip di Google Drive (1 Operator · Tim Lihat Saja)
          </h2>
        </div>

        {user && token && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-600">
              Terhubung: <strong className="text-slate-900">{user.email || user.displayName}</strong>
            </span>
            <button
              type="button"
              onClick={() => fetchFiles(token)}
              disabled={loadingFiles}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
              Muat Ulang
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        )}
      </div>

      {isCheckingAuth ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
          Memeriksa status koneksi Google Drive...
        </div>
      ) : !user || !token ? (
        <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-5 sm:flex-row sm:items-center">
          <div className="max-w-2xl space-y-1 text-xs leading-relaxed text-slate-600">
            <div className="text-sm font-bold text-slate-900">
              Hubungkan Google Drive untuk Berbagi Arsip Rekonsiliasi
            </div>
            <p>
              Operator dapat menyimpan atau memperbarui file <code>.sqlite</code> langsung ke Google Drive, lalu membagikannya ke rekan kerja maupun atasan. Pengguna lain cukup masuk dengan akun Google mereka untuk membuka file tersebut langsung di Dashboard &amp; Matriks Harian secara <em>read-only</em>.
            </p>
            {authNotice && (
              <div className="pt-1 font-semibold text-amber-700">{authNotice}</div>
            )}
          </div>
          <div className="shrink-0">
            <GoogleSignInButton
              onClick={handleSignIn}
              disabled={isSigningIn}
              label={isSigningIn ? 'Menghubungkan...' : 'Sign in with Google'}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Save new file form */}
          <form
            onSubmit={handleCreateNew}
            className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center"
          >
            <div className="flex-1">
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Simpan Arsip Lokal Saat Ini sebagai File Baru di Google Drive
              </label>
              <input
                type="text"
                value={newFileName}
                onChange={e => setNewFileName(e.target.value)}
                placeholder="Contoh: db_rekon_tj_desember_2026.sqlite"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono-num text-xs text-slate-900"
              />
            </div>
            <button
              type="submit"
              disabled={busyActionId !== null}
              className="inline-flex items-center justify-center gap-1.5 self-stretch rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 sm:self-end cursor-pointer whitespace-nowrap"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              {busyActionId === '__new__' ? 'Mengunggah...' : 'Simpan Baru ke Drive'}
            </button>
          </form>

          {driveError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {driveError}
            </div>
          )}

          {/* Explicit inline confirmation dialog for overwrite/delete */}
          {confirmAction && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div>
                {confirmAction.type === 'overwrite' ? (
                  <>
                    <strong>Konfirmasi Perbarui File:</strong> Isi file{' '}
                    <code className="font-mono-num font-bold">{confirmAction.file.name}</code> di Google Drive akan <strong>ditimpa</strong> dengan arsip rekonsiliasi lokal saat ini. Tautan berbagi file tidak berubah.
                  </>
                ) : (
                  <>
                    <strong>Konfirmasi Hapus File:</strong> File{' '}
                    <code className="font-mono-num font-bold">{confirmAction.file.name}</code> akan dihapus permanen dari Google Drive.
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleConfirmExecute}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white cursor-pointer ${
                    confirmAction.type === 'delete'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {confirmAction.type === 'delete' ? 'Ya, Hapus File' : 'Ya, Perbarui File'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </div>
          )}

          {/* File list */}
          {loadingFiles ? (
            <div className="space-y-2">
              {[0, 1, 2].map(i => (
                <div
                  key={i}
                  className="h-10 animate-pulse rounded-lg border border-slate-200 bg-slate-100"
                />
              ))}
            </div>
          ) : !files.length ? (
            <div className="rounded-lg border border-slate-200 px-4 py-6 text-xs text-slate-500">
              Belum ada file <code>.sqlite</code> di Google Drive Anda maupun yang dibagikan kepada Anda. Klik <strong>Simpan Baru ke Drive</strong> untuk mengunggah arsip pertama.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[340px] rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">
                      Nama File (.sqlite)
                    </th>
                    <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">
                      Pemilik
                    </th>
                    <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">
                      Diperbarui
                    </th>
                    <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-right font-semibold text-white">
                      Ukuran
                    </th>
                    <th className="sticky top-0 bg-slate-900 px-3 py-2.5 text-left font-semibold text-white">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {files.map(f => {
                    const owner = f.owners?.[0];
                    const canEdit = Boolean(f.capabilities?.canEdit ?? f.ownedByMe);
                    const canDelete = Boolean(f.capabilities?.canDelete ?? f.ownedByMe);
                    const isBusy = busyActionId !== null;
                    return (
                      <tr key={f.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 whitespace-nowrap font-mono-num font-semibold text-slate-900">
                          {f.name}
                          {f.shared && !f.ownedByMe && (
                            <span className="ml-2 text-[11px] font-sans font-medium text-blue-700">
                              (Dibagikan)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                          {f.ownedByMe
                            ? 'Anda'
                            : owner?.displayName || owner?.emailAddress || '-'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                          {f.modifiedTime
                            ? new Date(f.modifiedTime).toLocaleString('id-ID')
                            : '-'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num whitespace-nowrap text-slate-600">
                          {fmtBytes(f.size)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleOpenFromDrive(f)}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                            >
                              <FolderOpen className="h-3 w-3" />
                              {busyActionId === `open_${f.id}`
                                ? 'Memuat...'
                                : 'Buka di Dashboard'}
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmAction({type: 'overwrite', file: f})}
                                className="inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
                              >
                                <CloudUpload className="h-3 w-3" />
                                Perbarui
                              </button>
                            )}
                            {f.webViewLink && (
                              <a
                                href={f.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                title="Buka di Google Drive untuk mengatur izin berbagi"
                              >
                                <ExternalLink className="h-3 w-3" />
                                Bagikan
                              </a>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmAction({type: 'delete', file: f})}
                                className="inline-flex items-center rounded border border-red-200 bg-white px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                                title="Hapus file dari Google Drive"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="text-[11px] leading-relaxed text-slate-500">
            <strong>Tips berbagi untuk 1 operator &amp; atasan:</strong> Simpan file pertama dengan tombol <strong>Simpan Baru ke Drive</strong>, lalu klik <strong>Bagikan</strong> untuk memberi akses <em>Lihat saja (Viewer)</em> kepada atasan/rekan. Untuk pembaruan harian berikutnya, gunakan tombol <strong>Perbarui</strong> pada file yang sama agar tautan dan akses mereka tidak perlu diubah.
          </div>
        </div>
      )}
    </div>
  );
};
