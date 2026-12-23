import {getApp, getApps, initializeApp} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
SCOPES.forEach(scope => provider.addScope(scope));

let isSigningIn = false;
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignIn = async (): Promise<{user: User; accessToken: string}> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan akses Google Drive. Silakan coba lagi.');
    }
    cachedAccessToken = credential.accessToken;
    return {user: result.user, accessToken: cachedAccessToken};
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => cachedAccessToken;

export const clearAccessToken = () => {
  cachedAccessToken = null;
};

export const logoutGoogleDrive = async () => {
  await auth.signOut();
  cachedAccessToken = null;
};

export interface DriveSqliteFile {
  id: string;
  name: string;
  mimeType?: string;
  modifiedTime?: string;
  size?: string;
  shared?: boolean;
  ownedByMe?: boolean;
  webViewLink?: string;
  owners?: Array<{displayName?: string; emailAddress?: string}>;
  capabilities?: {
    canEdit?: boolean;
    canDelete?: boolean;
  };
}

export class DriveAuthError extends Error {
  constructor(message = 'Sesi Google Drive berakhir. Silakan masuk kembali.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

async function handleDriveError(res: Response): Promise<never> {
  if (res.status === 401) {
    clearAccessToken();
    throw new DriveAuthError();
  }
  let detail = '';
  try {
    const json = await res.json();
    detail = json?.error?.message || '';
  } catch {
    detail = await res.text().catch(() => '');
  }
  throw new Error(detail || `Permintaan Google Drive gagal (HTTP ${res.status}).`);
}

export async function listDriveSqliteFiles(accessToken: string): Promise<DriveSqliteFile[]> {
  const q = encodeURIComponent(
    "trashed = false and (name contains '.sqlite' or name contains '.sqlite3' or name contains '.db')"
  );
  const fields = encodeURIComponent(
    'files(id,name,mimeType,modifiedTime,size,shared,ownedByMe,webViewLink,owners(displayName,emailAddress),capabilities(canEdit,canDelete))'
  );
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=50&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=${fields}`;

  const res = await fetch(url, {
    headers: {Authorization: `Bearer ${accessToken}`},
  });
  if (!res.ok) await handleDriveError(res);

  const data = (await res.json()) as {files?: DriveSqliteFile[]};
  return (data.files || []).filter(f => /\.(sqlite|sqlite3|db)$/i.test(f.name));
}

export async function createDriveSqliteFile(
  accessToken: string,
  fileName: string,
  bytes: Uint8Array<ArrayBuffer>
): Promise<DriveSqliteFile> {
  const safeName = /\.(sqlite|sqlite3|db)$/i.test(fileName.trim())
    ? fileName.trim()
    : `${fileName.trim() || 'db_rekon_tj'}.sqlite`;

  const metadata = {
    name: safeName,
    mimeType: 'application/x-sqlite3',
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], {type: 'application/json; charset=UTF-8'})
  );
  form.append('file', new Blob([bytes], {type: 'application/x-sqlite3'}), safeName);

  const fields = encodeURIComponent(
    'id,name,mimeType,modifiedTime,size,shared,ownedByMe,webViewLink,owners(displayName,emailAddress),capabilities(canEdit,canDelete)'
  );
  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=${fields}`,
    {
      method: 'POST',
      headers: {Authorization: `Bearer ${accessToken}`},
      body: form,
    }
  );
  if (!res.ok) await handleDriveError(res);
  return (await res.json()) as DriveSqliteFile;
}

export async function updateDriveSqliteFile(
  accessToken: string,
  fileId: string,
  bytes: Uint8Array<ArrayBuffer>
): Promise<DriveSqliteFile> {
  const fields = encodeURIComponent(
    'id,name,mimeType,modifiedTime,size,shared,ownedByMe,webViewLink,owners(displayName,emailAddress),capabilities(canEdit,canDelete)'
  );
  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
      fileId
    )}?uploadType=media&supportsAllDrives=true&fields=${fields}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/x-sqlite3',
      },
      body: new Blob([bytes], {type: 'application/x-sqlite3'}),
    }
  );
  if (!res.ok) await handleDriveError(res);
  return (await res.json()) as DriveSqliteFile;
}

export async function downloadDriveFileBuffer(
  accessToken: string,
  fileId: string
): Promise<ArrayBuffer> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileId
    )}?alt=media&supportsAllDrives=true`,
    {
      headers: {Authorization: `Bearer ${accessToken}`},
    }
  );
  if (!res.ok) await handleDriveError(res);
  return await res.arrayBuffer();
}

export async function deleteDriveSqliteFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileId
    )}?supportsAllDrives=true`,
    {
      method: 'DELETE',
      headers: {Authorization: `Bearer ${accessToken}`},
    }
  );
  if (!res.ok) await handleDriveError(res);
}
