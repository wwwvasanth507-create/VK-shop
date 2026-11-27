'use client';

import { useEffect, useState } from 'react';
import { formatBytes, formatInrFromPaise, t as translate } from '@vkshop/shared';
import {
  Activity,
  CheckCircle2,
  Database,
  Globe,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000/api/v1';

async function adminFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('vk_admin_token') : null;
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers, cache: 'no-store' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(Array.isArray(err.message) ? err.message.join(', ') : err.message || 'Admin API error');
  }
  return res.json() as Promise<T>;
}

interface DashboardResponse {
  kpis: {
    totalUsers: number;
    totalShops: number;
    pendingShops: number;
    totalProducts: number;
    totalOrders: number;
    pendingOrders: number;
    totalRevenuePaise: number;
    totalRefundsPaise: number;
    failedUploads: number;
  };
  storage: {
    bucketCount: number;
    healthyBuckets: number;
    buckets: Array<{
      id: string;
      displayName: string;
      bucketName: string;
      accountIdMasked: string;
      capacityBytes: string;
      actualBytes: string;
      reservedBytes: string;
      availableBytes: string;
      usagePercent: number;
      triggeredThresholds: number[];
      priority: number;
      status: string;
      health: string;
      assignedShopCount: number;
      lastHealthCheckAt: string | null;
    }>;
  };
  systemHealth: {
    api: string;
    database: string;
    redis: { connected: boolean; mode: string };
  };
}

interface ShopRow {
  id: string;
  name: string;
  status: string;
  owner: { email: string; fullName: string };
  storageAssignments: Array<{ status: string; bucket?: { id: string; bucketName: string } | null }>;
}

interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  createdAt: string;
  actor?: { email: string } | null;
}

export default function AdminConsolePage() {
  const [locale, setLocale] = useState<'en' | 'ta'>('en');
  const [token, setToken] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'storage' | 'sellers' | 'audit'>('overview');
  const [loginForm, setLoginForm] = useState({ email: '', password: '', mfaCode: '' });
  const [dash, setDash] = useState<DashboardResponse | null>(null);
  const [shops, setShops] = useState<ShopRow[]>([]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [bucketForm, setBucketForm] = useState({
    displayName: '',
    cloudflareAccountId: '',
    bucketName: '',
    endpoint: '',
    publicBaseUrl: '',
    accessKeyId: '',
    secretAccessKey: '',
    capacityBytes: '10200547328',
    priority: '10',
  });
  const [migrateForm, setMigrateForm] = useState({ shopId: '', targetBucketId: '' });

  const loadAll = async () => {
    try {
      const [d, s, l] = await Promise.all([
        adminFetch<DashboardResponse>('/admin/dashboard'),
        adminFetch<ShopRow[]>('/admin/shops'),
        adminFetch<AuditLogRow[]>('/admin/audit-logs'),
      ]);
      setDash(d);
      setShops(s);
      setLogs(l);
      setNotice(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to load admin data');
    }
  };

  useEffect(() => {
    const saved = localStorage.getItem('vk_admin_token');
    if (saved) {
      setToken(saved);
      void loadAll();
    }
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await adminFetch<{ accessToken: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: loginForm.email,
          password: loginForm.password,
          mfaCode: loginForm.mfaCode || undefined,
          platform: 'ADMIN_WEB',
        }),
      });
      localStorage.setItem('vk_admin_token', res.accessToken);
      setToken(res.accessToken);
      await loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Admin login failed');
    }
  };

  const handleAddBucket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/storage/admin/buckets', {
        method: 'POST',
        body: JSON.stringify({
          ...bucketForm,
          priority: Number(bucketForm.priority),
        }),
      });
      setNotice('Cloudflare R2 bucket connected securely (credentials encrypted at rest).');
      setBucketForm({
        displayName: '',
        cloudflareAccountId: '',
        bucketName: '',
        endpoint: '',
        publicBaseUrl: '',
        accessKeyId: '',
        secretAccessKey: '',
        capacityBytes: '10200547328',
        priority: '10',
      });
      await loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to connect bucket');
    }
  };

  const handleTestBucket = async (id: string) => {
    const res = await adminFetch<{ connectivity: boolean; upload: boolean; download: boolean; delete: boolean; error: string | null }>(
      `/storage/admin/buckets/${id}/test`,
      { method: 'POST' },
    );
    setNotice(
      res.delete
        ? 'R2 Bucket Probe PASSED: connectivity, upload, download, delete verified.'
        : `R2 Bucket Probe FAILED: ${res.error}`,
    );
    await loadAll();
  };

  const handleReconcileBucket = async (id: string) => {
    const res = await adminFetch<{ remoteObjectCount: number; orphanedKeys: string[] }>(
      `/storage/admin/buckets/${id}/reconcile`,
      { method: 'POST' },
    );
    setNotice(
      `Reconciled ${res.remoteObjectCount} objects. Orphaned objects flagged: ${res.orphanedKeys.length}.`,
    );
    await loadAll();
  };

  const handleToggleBucket = async (id: string, currentStatus: string) => {
    const next = currentStatus === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    await adminFetch(`/storage/admin/buckets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    await loadAll();
  };

  const handleShopStatus = async (shopId: string, status: string) => {
    await adminFetch(`/admin/shops/${shopId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    setNotice(`Shop status updated to ${status}`);
    await loadAll();
  };

  const handleMigrateSeller = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch<{ migratedObjects: number; migratedBytes: string }>(
      '/storage/admin/migrate',
      {
        method: 'POST',
        body: JSON.stringify(migrateForm),
      },
    );
    setNotice(`Migrated ${res.migratedObjects} object(s) (${formatBytes(Number(res.migratedBytes))}) safely.`);
    await loadAll();
  };

  if (!token) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-md space-y-4 rounded-3xl border border-slate-800 bg-slate-900 p-8 shadow-2xl"
        >
          <div className="flex items-center gap-3">
            <img src="/logo.jpg" alt="VK Shop" className="h-10 w-10 rounded-xl" />
            <div>
              <h1 className="text-xl font-extrabold">VK Shop Admin Console</h1>
              <p className="text-xs text-slate-400">Super Admin & R2 Multi-Bucket Governance</p>
            </div>
          </div>
          <input required type="email" placeholder="Admin Email" value={loginForm.email} onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm" />
          <input required type="password" placeholder="Password" value={loginForm.password} onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm" />
          <input placeholder="MFA TOTP Code (if enabled)" value={loginForm.mfaCode} onChange={(e) => setLoginForm({ ...loginForm, mfaCode: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm" />
          {notice && <p className="text-xs text-rose-400">{notice}</p>}
          <button type="submit" className="w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-500">
            Sign In to Admin Console
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <img src="/logo.jpg" alt="VK Shop" className="h-10 w-10 rounded-xl" />
          <div>
            <h1 className="text-xl font-extrabold">{translate(locale, 'adminDashboard')}</h1>
            <p className="text-xs text-slate-400">VK Shop Operations • Multi-Bucket Cloudflare R2 Control</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLocale(locale === 'en' ? 'ta' : 'en')}
            className="flex items-center gap-1 rounded-xl border border-slate-700 px-3 py-1.5 text-xs"
          >
            <Globe className="h-3.5 w-3.5" /> {locale === 'en' ? 'தமிழ்' : 'EN'}
          </button>
          <button
            type="button"
            onClick={loadAll}
            className="flex items-center gap-1 rounded-xl border border-slate-700 px-3 py-1.5 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              localStorage.removeItem('vk_admin_token');
              setToken(null);
            }}
            className="rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-semibold"
          >
            Sign Out
          </button>
        </div>
      </header>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'overview', label: 'Overview', icon: Activity },
          { id: 'storage', label: 'Cloudflare R2 Storage', icon: HardDrive },
          { id: 'sellers', label: 'Sellers & Approvals', icon: Store },
          { id: 'audit', label: 'Security Audit Logs', icon: ShieldCheck },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
                tab === item.id ? 'bg-blue-600 text-white' : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="rounded-xl border border-blue-800 bg-blue-950/60 p-3 text-xs font-medium text-blue-200">
          {notice}
        </div>
      )}

      {tab === 'overview' && dash && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <p className="flex items-center gap-1 text-xs text-slate-400"><Users className="h-3.5 w-3.5" /> Total Users</p>
              <p className="mt-1 text-2xl font-extrabold">{dash.kpis.totalUsers}</p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <p className="flex items-center gap-1 text-xs text-slate-400"><Store className="h-3.5 w-3.5" /> Shops (Pending: {dash.kpis.pendingShops})</p>
              <p className="mt-1 text-2xl font-extrabold">{dash.kpis.totalShops}</p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <p className="text-xs text-slate-400">Orders / Revenue</p>
              <p className="mt-1 text-2xl font-extrabold">{dash.kpis.totalOrders} • {formatInrFromPaise(dash.kpis.totalRevenuePaise)}</p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <p className="flex items-center gap-1 text-xs text-slate-400"><Database className="h-3.5 w-3.5" /> Infrastructure Health</p>
              <p className="mt-1 text-sm font-bold text-emerald-400">
                API: {dash.systemHealth.api} • DB: {dash.systemHealth.database} • Redis: {dash.systemHealth.redis.mode}
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'storage' && dash && (
        <div className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-3">
            {dash.storage.buckets.map((b) => (
              <div key={b.id} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-bold">{b.displayName}</h3>
                    <p className="text-xs text-slate-400">{b.bucketName} • Priority {b.priority}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${b.health === 'HEALTHY' ? 'bg-emerald-950 text-emerald-300' : 'bg-amber-950 text-amber-300'}`}>
                    {b.status} / {b.health}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full ${b.usagePercent >= 95 ? 'bg-rose-500' : b.usagePercent >= 70 ? 'bg-amber-500' : 'bg-blue-500'}`}
                    style={{ width: `${Math.min(100, b.usagePercent)}%` }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-1 text-xs text-slate-300">
                  <span>Actual: {formatBytes(Number(b.actualBytes))}</span>
                  <span>Reserved: {formatBytes(Number(b.reservedBytes))}</span>
                  <span>Available: {formatBytes(Number(b.availableBytes))}</span>
                  <span>Limit: {formatBytes(Number(b.capacityBytes))}</span>
                </div>
                <p className="text-xs text-slate-400">Assigned Shops: {b.assignedShopCount} • Usage: {b.usagePercent.toFixed(2)}%</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" onClick={() => handleTestBucket(b.id)} className="rounded-lg bg-blue-600/20 px-2.5 py-1 text-xs font-semibold text-blue-300">Test R2</button>
                  <button type="button" onClick={() => handleReconcileBucket(b.id)} className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold">Reconcile</button>
                  <button type="button" onClick={() => handleToggleBucket(b.id, b.status)} className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold">
                    {b.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <form onSubmit={handleAddBucket} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <h2 className="font-bold">Connect Cloudflare R2 Bucket (9.5 GiB Default)</h2>
              <div className="grid gap-2 sm:grid-cols-2">
                <input required placeholder="Display Name (e.g. R2 Primary 01)" value={bucketForm.displayName} onChange={(e) => setBucketForm({ ...bucketForm, displayName: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs" />
                <input required placeholder="Cloudflare Account ID" value={bucketForm.cloudflareAccountId} onChange={(e) => setBucketForm({ ...bucketForm, cloudflareAccountId: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs" />
                <input required placeholder="Bucket Name" value={bucketForm.bucketName} onChange={(e) => setBucketForm({ ...bucketForm, bucketName: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs" />
                <input required placeholder="Endpoint (https://<acct>.r2.cloudflarestorage.com)" value={bucketForm.endpoint} onChange={(e) => setBucketForm({ ...bucketForm, endpoint: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs" />
                <input required placeholder="Access Key ID" value={bucketForm.accessKeyId} onChange={(e) => setBucketForm({ ...bucketForm, accessKeyId: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs" />
                <input required type="password" placeholder="Secret Access Key" value={bucketForm.secretAccessKey} onChange={(e) => setBucketForm({ ...bucketForm, secretAccessKey: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs" />
                <input placeholder="Capacity Bytes (default 10200547328 = 9.5 GiB)" value={bucketForm.capacityBytes} onChange={(e) => setBucketForm({ ...bucketForm, capacityBytes: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs" />
                <input type="number" placeholder="Priority (lower = first)" value={bucketForm.priority} onChange={(e) => setBucketForm({ ...bucketForm, priority: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs" />
              </div>
              <button type="submit" className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white">Connect & Verify Bucket</button>
            </form>

            <form onSubmit={handleMigrateSeller} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <h2 className="font-bold">Controlled Seller Storage Migration</h2>
              <p className="text-xs text-slate-400">
                Preserves the 1-bucket-per-seller rule: verifies destination capacity, copies objects, verifies checksums, atomically updates PostgreSQL, and cleans up source only after verification.
              </p>
              <select required value={migrateForm.shopId} onChange={(e) => setMigrateForm({ ...migrateForm, shopId: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs">
                <option value="">Select Seller Shop...</option>
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.storageAssignments[0]?.bucket?.bucketName || 'Unassigned'})</option>
                ))}
              </select>
              <select required value={migrateForm.targetBucketId} onChange={(e) => setMigrateForm({ ...migrateForm, targetBucketId: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs">
                <option value="">Select Target Bucket...</option>
                {dash.storage.buckets.map((b) => (
                  <option key={b.id} value={b.id}>{b.displayName} ({b.bucketName})</option>
                ))}
              </select>
              <button type="submit" className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white">Execute Verified Migration</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'sellers' && (
        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h2 className="font-bold">Seller Shops & Auto-Storage Allocation</h2>
          {shops.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 p-4 text-sm">
              <div>
                <p className="font-bold">{s.name}</p>
                <p className="text-xs text-slate-400">
                  Owner: {s.owner.fullName} ({s.owner.email}) • Status: <strong>{s.status}</strong> • Bucket:{' '}
                  {s.storageAssignments[0]?.bucket?.bucketName || s.storageAssignments[0]?.status || 'Not allocated'}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => handleShopStatus(s.id, 'APPROVED')} className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Allocate R2
                </button>
                <button type="button" onClick={() => handleShopStatus(s.id, 'SUSPENDED')} className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-bold text-white">
                  Suspend
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h2 className="font-bold">Security & Governance Audit Trail</h2>
          {logs.map((log) => (
            <div key={log.id} className="flex items-center justify-between border-b border-slate-800 py-2 text-xs">
              <span>
                <strong className="text-blue-400">{log.action}</strong> on {log.entityType}
                {log.actor?.email ? ` by ${log.actor.email}` : ''}
              </span>
              <span className="text-slate-500">{new Date(log.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
