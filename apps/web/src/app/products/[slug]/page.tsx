'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/context';
import { formatInrFromPaise } from '@vkshop/shared';
import { Heart, ShoppingBag, Star } from 'lucide-react';

interface ProductDetailData {
  product: {
    id: string;
    slug: string;
    titleEn: string;
    titleTa?: string;
    descriptionEn: string;
    descriptionTa?: string;
    ratingAvg: string | number;
    shop: { id: string; name: string; slug: string };
    images: Array<{ id: string; url: string }>;
    variants: Array<{
      id: string;
      sku: string;
      title: string;
      size?: string;
      color?: string;
      pricePaise: number;
      mrpPaise: number;
      discountPaise: number;
      inventory?: { stockOnHand: number; stockReserved: number };
    }>;
    reviews: Array<{ id: string; rating: number; title?: string; comment?: string; user: { fullName: string } }>;
  };
}

export default function ProductDetailPage() {
  const params = useParams<{ slug: string }>();
  const { locale, t, setCartCount, lastRealtimeEvent } = useApp();
  const [data, setData] = useState<ProductDetailData | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [message, setMessage] = useState<string | null>(null);

  const load = async () => {
    const res = await apiFetch<ProductDetailData>(`/catalog/products/${params.slug}`);
    setData(res);
    if (!selectedVariantId && res.product.variants[0]) {
      setSelectedVariantId(res.product.variants[0].id);
    }
  };

  useEffect(() => {
    void load();
  }, [params.slug]);

  useEffect(() => {
    if (
      lastRealtimeEvent?.type === 'product.updated' ||
      lastRealtimeEvent?.type === 'inventory.updated'
    ) {
      void load();
    }
  }, [lastRealtimeEvent]);

  if (!data) {
    return <div className="h-96 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />;
  }

  const p = data.product;
  const variant = p.variants.find((v) => v.id === selectedVariantId) || p.variants[0];
  const price = variant ? variant.pricePaise - (variant.discountPaise || 0) : 0;
  const available = variant?.inventory
    ? variant.inventory.stockOnHand - variant.inventory.stockReserved
    : 0;

  const handleAddToCart = async () => {
    if (!variant) return;
    try {
      const cart = await apiFetch<{ items: Array<{ quantity: number }> }>('/cart/items', {
        method: 'POST',
        body: JSON.stringify({ variantId: variant.id, quantity: 1 }),
      });
      setCartCount(cart.items.reduce((s, i) => s + i.quantity, 0));
      setMessage(locale === 'ta' ? 'கூடையில் சேர்க்கப்பட்டது!' : 'Added to cart!');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to add to cart');
    }
  };

  const handleWishlist = async () => {
    try {
      const res = await apiFetch<{ saved: boolean }>(`/wishlist/${p.id}`, { method: 'POST' });
      setMessage(res.saved ? 'Saved to wishlist' : 'Removed from wishlist');
    } catch {
      setMessage('Please sign in to save items to your wishlist');
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <img
          src={p.images[0]?.url || '/logo.jpg'}
          alt={p.titleEn}
          className="aspect-square w-full object-cover"
        />
      </div>

      <div className="space-y-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-vk-blue">{p.shop.name}</p>
          <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
            {locale === 'ta' && p.titleTa ? p.titleTa : p.titleEn}
          </h1>
          <div className="mt-2 flex items-center gap-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              <Star className="h-3.5 w-3.5 fill-current" />
              {Number(p.ratingAvg || 0).toFixed(1)}
            </span>
            {variant && <span>SKU: {variant.sku}</span>}
            <span>{available > 0 ? `${available} in stock` : t('outOfStock')}</span>
          </div>
        </div>

        <div className="rounded-2xl bg-slate-100 p-4 dark:bg-slate-900">
          <div className="flex items-baseline gap-3">
            <span className="text-3xl font-extrabold">{formatInrFromPaise(price)}</span>
            {variant && variant.mrpPaise > price && (
              <span className="text-sm text-slate-400 line-through">
                {formatInrFromPaise(variant.mrpPaise)}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">Inclusive of applicable taxes calculated at checkout</p>
        </div>

        {p.variants.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase text-slate-500">Variants</p>
            <div className="flex flex-wrap gap-2">
              {p.variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelectedVariantId(v.id)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    v.id === variant?.id
                      ? 'border-vk-blue bg-blue-50 text-vk-blue dark:bg-blue-950/40'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {v.title} {v.size ? `• ${v.size}` : ''} {v.color ? `• ${v.color}` : ''}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-3">
          <button
            type="button"
            disabled={available <= 0}
            onClick={handleAddToCart}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-vk-blue px-6 py-3 text-sm font-bold text-white shadow hover:bg-blue-700 disabled:opacity-50"
          >
            <ShoppingBag className="h-4 w-4" />
            {t('addToCart')}
          </button>
          <button
            type="button"
            onClick={handleWishlist}
            className="rounded-xl border border-slate-300 px-4 py-3 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            aria-label="Wishlist"
          >
            <Heart className="h-5 w-5" />
          </button>
        </div>

        {message && (
          <p className="rounded-xl bg-blue-50 p-3 text-xs font-medium text-blue-800 dark:bg-blue-950 dark:text-blue-200">
            {message}
          </p>
        )}

        <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <h2 className="text-sm font-bold">Description</h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {locale === 'ta' && p.descriptionTa ? p.descriptionTa : p.descriptionEn}
          </p>
        </div>
      </div>
    </div>
  );
}
