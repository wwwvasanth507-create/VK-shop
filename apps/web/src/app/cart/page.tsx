'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/context';
import { formatInrFromPaise } from '@vkshop/shared';
import { Trash2 } from 'lucide-react';

interface CartResponse {
  cartId: string;
  items: Array<{
    id: string;
    variantId: string;
    quantity: number;
    variant: {
      title: string;
      pricePaise: number;
      discountPaise: number;
      product: { titleEn: string; titleTa?: string; shop: { name: string } };
    };
  }>;
  summary: {
    subtotalPaise: number;
    itemDiscountPaise: number;
    couponDiscountPaise: number;
    taxPaise: number;
    shippingPaise: number;
    totalPaise: number;
  };
}

export default function CartPage() {
  const { locale, t, setCartCount } = useApp();
  const [cart, setCart] = useState<CartResponse | null>(null);
  const [coupon, setCoupon] = useState('');

  const load = async (code?: string) => {
    const res = await apiFetch<CartResponse>(
      `/cart${code ? `?couponCode=${encodeURIComponent(code)}` : ''}`,
    );
    setCart(res);
    setCartCount(res.items.reduce((s, i) => s + i.quantity, 0));
  };

  useEffect(() => {
    void load();
  }, []);

  const updateQty = async (variantId: string, quantity: number) => {
    if (quantity <= 0) {
      await apiFetch(`/cart/items/${variantId}`, { method: 'DELETE' });
    } else {
      await apiFetch('/cart/items', {
        method: 'POST',
        body: JSON.stringify({ variantId, quantity }),
      });
    }
    await load(coupon);
  };

  if (!cart) return <div className="p-6 text-sm">Loading cart...</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold">{t('cart')}</h1>
      {cart.items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-12 text-center dark:border-slate-700">
          <p className="text-sm text-slate-500">
            {locale === 'ta' ? 'உங்கள் கூடை காலியாக உள்ளது.' : 'Your cart is empty.'}
          </p>
          <Link href="/search" className="mt-4 inline-block rounded-xl bg-vk-blue px-5 py-2 text-sm font-semibold text-white">
            Browse Products
          </Link>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            {cart.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <p className="text-xs font-semibold text-vk-blue">{item.variant.product.shop.name}</p>
                  <p className="font-bold">
                    {locale === 'ta' && item.variant.product.titleTa
                      ? item.variant.product.titleTa
                      : item.variant.product.titleEn}
                  </p>
                  <p className="text-xs text-slate-500">{item.variant.title}</p>
                  <p className="mt-1 text-sm font-bold">
                    {formatInrFromPaise(item.variant.pricePaise - item.variant.discountPaise)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateQty(item.variantId, item.quantity - 1)}
                    className="h-8 w-8 rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    -
                  </button>
                  <span className="w-6 text-center text-sm font-semibold">{item.quantity}</span>
                  <button
                    type="button"
                    onClick={() => updateQty(item.variantId, item.quantity + 1)}
                    className="h-8 w-8 rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    +
                  </button>
                  <button
                    type="button"
                    onClick={() => updateQty(item.variantId, 0)}
                    className="ml-2 text-rose-600"
                    aria-label="Remove"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-bold">Order Summary (Server Verified)</h2>
            <div className="flex gap-2">
              <input
                value={coupon}
                onChange={(e) => setCoupon(e.target.value)}
                placeholder="Coupon code"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={() => load(coupon)}
                className="rounded-xl border border-vk-blue px-3 py-2 text-xs font-semibold text-vk-blue"
              >
                Apply
              </button>
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt>Subtotal</dt>
                <dd>{formatInrFromPaise(cart.summary.subtotalPaise)}</dd>
              </div>
              <div className="flex justify-between text-emerald-600">
                <dt>Discounts</dt>
                <dd>-{formatInrFromPaise(cart.summary.itemDiscountPaise + cart.summary.couponDiscountPaise)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>GST / Tax</dt>
                <dd>{formatInrFromPaise(cart.summary.taxPaise)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Shipping</dt>
                <dd>{formatInrFromPaise(cart.summary.shippingPaise)}</dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-extrabold dark:border-slate-800">
                <dt>Total</dt>
                <dd>{formatInrFromPaise(cart.summary.totalPaise)}</dd>
              </div>
            </dl>
            <Link
              href={`/checkout${coupon ? `?coupon=${encodeURIComponent(coupon)}` : ''}`}
              className="block w-full rounded-xl bg-vk-blue py-3 text-center text-sm font-bold text-white hover:bg-blue-700"
            >
              {t('checkout')}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
