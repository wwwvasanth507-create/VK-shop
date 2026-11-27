'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/context';
import { formatInrFromPaise } from '@vkshop/shared';

interface CustomerOrder {
  id: string;
  orderNumber: string;
  status: string;
  totalPaise: number;
  createdAt: string;
  sellerOrders: Array<{
    id: string;
    subOrderNumber: string;
    status: string;
    shop: { name: string };
    items: Array<{ id: string; productTitle: string; variantTitle: string; quantity: number; lineTotalPaise: number }>;
    shipments: Array<{ carrier: string; trackingNumber: string; status: string }>;
  }>;
}

export default function OrdersPage() {
  const { user, t, lastRealtimeEvent } = useApp();
  const [orders, setOrders] = useState<CustomerOrder[]>([]);

  const load = async () => {
    const data = await apiFetch<CustomerOrder[]>('/orders/my');
    setOrders(data);
  };

  useEffect(() => {
    if (user) void load();
  }, [user, lastRealtimeEvent]);

  if (!user) {
    return <p className="p-8 text-sm">Please sign in to view your orders.</p>;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold">{t('orders')}</h1>
      {orders.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500 dark:border-slate-700">
          No orders yet.
        </p>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div
              key={order.id}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                <div>
                  <p className="font-bold">{order.orderNumber}</p>
                  <p className="text-xs text-slate-500">{new Date(order.createdAt).toLocaleString()}</p>
                </div>
                <div className="text-right">
                  <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-bold text-blue-800 dark:bg-blue-950 dark:text-blue-200">
                    {order.status}
                  </span>
                  <p className="mt-1 font-extrabold">{formatInrFromPaise(order.totalPaise)}</p>
                </div>
              </div>

              {order.sellerOrders.map((so) => (
                <div key={so.id} className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-950">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      {so.shop.name} • {so.subOrderNumber}
                    </span>
                    <span className="text-xs font-bold text-vk-blue">{so.status}</span>
                  </div>
                  <ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {so.items.map((item) => (
                      <li key={item.id}>
                        {item.productTitle} ({item.variantTitle}) × {item.quantity} — {formatInrFromPaise(item.lineTotalPaise)}
                      </li>
                    ))}
                  </ul>
                  {so.shipments[0] && (
                    <p className="mt-2 text-xs text-emerald-600">
                      Shipment: {so.shipments[0].carrier} ({so.shipments[0].trackingNumber})
                    </p>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
