'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/context';
import { formatBytes, formatInrFromPaise } from '@vkshop/shared';
import { AlertTriangle, HardDrive, PackagePlus, RefreshCw } from 'lucide-react';

interface SellerDashboardData {
  shop: { id: string; name: string; status: string; slug: string };
  metrics: {
    productCount: number;
    totalOrders: number;
    grossSalesPaise: number;
    netPayoutPaise: number;
    lowStockCount: number;
  };
  storage: {
    status: string;
    prefix?: string;
    usedByShopBytes: string;
    objectCount?: number;
    bucket: null | {
      id: string;
      displayName: string;
      bucketName: string;
      usagePercent: number;
      capacityBytes: string;
      availableBytes: string;
    };
  };
}

interface SellerProduct {
  id: string;
  titleEn: string;
  status: string;
  variants: Array<{
    id: string;
    sku: string;
    pricePaise: number;
    inventory?: { stockOnHand: number; stockReserved: number };
  }>;
}

interface SellerOrderItem {
  id: string;
  subOrderNumber: string;
  status: string;
  sellerPayoutPaise: number;
  items: Array<{ productTitle: string; quantity: number }>;
}

export default function SellerHubPage() {
  const { user, t, lastRealtimeEvent } = useApp();
  const [dashboard, setDashboard] = useState<SellerDashboardData | null>(null);
  const [products, setProducts] = useState<SellerProduct[]>([]);
  const [orders, setOrders] = useState<SellerOrderItem[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; nameEn: string }>>([]);
  const [newProd, setNewProd] = useState({
    categoryId: '',
    titleEn: '',
    titleTa: '',
    descriptionEn: '',
    sku: '',
    priceRupees: '999',
    stock: '25',
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [dash, prods, ords, home] = await Promise.all([
        apiFetch<SellerDashboardData>('/seller/dashboard'),
        apiFetch<SellerProduct[]>('/seller/products'),
        apiFetch<SellerOrderItem[]>('/seller/orders'),
        apiFetch<{ categories: Array<{ id: string; nameEn: string }> }>('/catalog/home'),
      ]);
      setDashboard(dash);
      setProducts(prods);
      setOrders(ords);
      setCategories(home.categories);
      if (!newProd.categoryId && home.categories[0]) {
        setNewProd((prev) => ({ ...prev, categoryId: home.categories[0].id }));
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to load Seller Hub');
    }
  };

  useEffect(() => {
    if (user) void loadAll();
  }, [user, lastRealtimeEvent]);

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const images: Array<{ objectKey: string; url: string; isPrimary: boolean }> = [];
      if (imageFile) {
        const fd = new FormData();
        fd.append('file', imageFile);
        fd.append('category', 'products');
        fd.append('visibility', 'PUBLIC');
        fd.append('idempotencyKey', crypto.randomUUID());
        const uploaded = await apiFetch<{ objectKey: string; publicUrl: string }>('/storage/seller/uploads/direct', {
          method: 'POST',
          body: fd,
        });
        images.push({ objectKey: uploaded.objectKey, url: uploaded.publicUrl, isPrimary: true });
      }

      const pricePaise = Math.round(Number(newProd.priceRupees) * 100);
      await apiFetch('/seller/products', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: newProd.categoryId,
          titleEn: newProd.titleEn,
          titleTa: newProd.titleTa || undefined,
          descriptionEn: newProd.descriptionEn,
          variants: [
            {
              sku: newProd.sku,
              title: 'Standard',
              pricePaise,
              mrpPaise: pricePaise,
              initialStock: Number(newProd.stock),
            },
          ],
          images,
        }),
      });
      setFeedback('Product published & synced in real-time!');
      setNewProd((prev) => ({ ...prev, titleEn: '', titleTa: '', descriptionEn: '', sku: '' }));
      await loadAll();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create product');
    }
  };

  const handleQuickPriceBump = async (variantId: string, currentPricePaise: number) => {
    await apiFetch(`/seller/variants/${variantId}/price`, {
      method: 'PATCH',
      body: JSON.stringify({ pricePaise: currentPricePaise + 1000 }),
    });
    await loadAll();
  };

  const handleFulfillOrder = async (sellerOrderId: string, status: string) => {
    await apiFetch(`/seller/orders/${sellerOrderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        ...(status === 'SHIPPED' ? { carrier: 'VK Express', trackingNumber: `TRK-${Date.now()}` } : {}),
      }),
    });
    await loadAll();
  };

  if (!user) {
    return <p className="p-8 text-sm">Please sign in with a Seller account to access Seller Hub.</p>;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold">
            {t('sellerDashboard')} — {dashboard?.shop.name || 'Loading...'}
          </h1>
          <p className="text-xs text-slate-500">
            Status: <strong>{dashboard?.shop.status}</strong> • Isolated Tenant Workspace
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold dark:border-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {feedback && (
        <div className="rounded-xl bg-blue-50 p-3 text-xs font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-200">
          {feedback}
        </div>
      )}

      {dashboard && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500">Products</p>
              <p className="mt-1 text-2xl font-extrabold">{dashboard.metrics.productCount}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500">Orders</p>
              <p className="mt-1 text-2xl font-extrabold">{dashboard.metrics.totalOrders}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500">Net Payout</p>
              <p className="mt-1 text-2xl font-extrabold">{formatInrFromPaise(dashboard.metrics.netPayoutPaise)}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="flex items-center gap-1 text-xs text-slate-500">
                <HardDrive className="h-3.5 w-3.5 text-vk-blue" /> R2 Storage Allocation
              </p>
              <p className="mt-1 text-sm font-bold">
                {dashboard.storage.bucket
                  ? `${dashboard.storage.bucket.bucketName} (${dashboard.storage.bucket.usagePercent.toFixed(1)}%)`
                  : dashboard.storage.status}
              </p>
              <p className="text-xs text-slate-500">
                Used by shop: {formatBytes(Number(dashboard.storage.usedByShopBytes))}
              </p>
            </div>
          </div>

          {dashboard.storage.status === 'PENDING_BUCKET' && (
            <div className="flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {t('pendingAllocation')}
            </div>
          )}
        </>
      )}

      {/* Create Product */}
      <form
        onSubmit={handleCreateProduct}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <PackagePlus className="h-5 w-5 text-vk-blue" /> Publish New Product
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <select
            value={newProd.categoryId}
            onChange={(e) => setNewProd({ ...newProd, categoryId: e.target.value })}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.nameEn}</option>
            ))}
          </select>
          <input required placeholder="SKU (e.g. VK-1001)" value={newProd.sku} onChange={(e) => setNewProd({ ...newProd, sku: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          <input required placeholder="Product Title (English)" value={newProd.titleEn} onChange={(e) => setNewProd({ ...newProd, titleEn: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          <input placeholder="Product Title (தமிழ்)" value={newProd.titleTa} onChange={(e) => setNewProd({ ...newProd, titleTa: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          <input required type="number" placeholder="Price (INR ₹)" value={newProd.priceRupees} onChange={(e) => setNewProd({ ...newProd, priceRupees: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          <input required type="number" placeholder="Initial Stock" value={newProd.stock} onChange={(e) => setNewProd({ ...newProd, stock: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
        </div>
        <textarea required placeholder="Product Description" value={newProd.descriptionEn} onChange={(e) => setNewProd({ ...newProd, descriptionEn: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setImageFile(e.target.files?.[0] || null)} className="text-xs" />
          <button type="submit" className="rounded-xl bg-vk-blue px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700">
            Publish Product
          </button>
        </div>
      </form>

      {/* Products & Orders */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-bold">My Shop Catalog ({products.length})</h2>
          {products.map((p) => (
            <div key={p.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
              <div>
                <p className="font-semibold">{p.titleEn}</p>
                {p.variants[0] && (
                  <p className="text-xs text-slate-500">
                    {p.variants[0].sku} • {formatInrFromPaise(p.variants[0].pricePaise)} • Stock:{' '}
                    {p.variants[0].inventory?.stockOnHand ?? 0}
                  </p>
                )}
              </div>
              {p.variants[0] && (
                <button
                  type="button"
                  onClick={() => handleQuickPriceBump(p.variants[0].id, p.variants[0].pricePaise)}
                  className="rounded-lg border border-vk-blue px-2.5 py-1 text-xs font-semibold text-vk-blue"
                >
                  +₹10 Live
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-bold">Incoming Suborders ({orders.length})</h2>
          {orders.map((o) => (
            <div key={o.id} className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
              <div className="flex justify-between">
                <span className="font-bold">{o.subOrderNumber}</span>
                <span className="text-xs font-bold text-vk-blue">{o.status}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {['CONFIRMED', 'PACKED', 'SHIPPED', 'DELIVERED'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleFulfillOrder(o.id, st)}
                    className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold hover:border-vk-blue dark:border-slate-700"
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
