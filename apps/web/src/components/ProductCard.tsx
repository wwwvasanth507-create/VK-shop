'use client';

import Link from 'next/link';
import { formatInrFromPaise } from '@vkshop/shared';
import { Star } from 'lucide-react';
import { useApp } from '@/lib/context';

export interface ProductCardItem {
  id: string;
  slug: string;
  titleEn: string;
  titleTa?: string | null;
  ratingAvg: string | number;
  shop?: { name: string };
  variants: Array<{
    id: string;
    pricePaise: number;
    mrpPaise: number;
    discountPaise: number;
    inventory?: { stockOnHand: number; stockReserved: number } | null;
  }>;
  images: Array<{ url: string; altText?: string | null }>;
}

export function ProductCard({ item }: { item: ProductCardItem }) {
  const { locale, t } = useApp();
  const variant = item.variants[0];
  const price = variant ? variant.pricePaise - (variant.discountPaise || 0) : 0;
  const available = variant?.inventory
    ? variant.inventory.stockOnHand - variant.inventory.stockReserved
    : 0;

  return (
    <Link
      href={`/products/${item.slug}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:-translate-y-0.5 hover:shadow-lg dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
        <img
          src={item.images[0]?.url || '/logo.jpg'}
          alt={item.titleEn}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
        />
        {available <= 0 && (
          <span className="absolute left-2 top-2 rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
            {t('outOfStock')}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col justify-between p-4">
        <div>
          <p className="text-[11px] font-medium text-vk-blue">{item.shop?.name || 'Verified Seller'}</p>
          <h3 className="mt-1 line-clamp-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {locale === 'ta' && item.titleTa ? item.titleTa : item.titleEn}
          </h3>
        </div>
        <div className="mt-3 flex items-center justify-between">
          <div>
            <span className="text-base font-bold text-slate-900 dark:text-white">
              {formatInrFromPaise(price)}
            </span>
            {variant && variant.mrpPaise > price && (
              <span className="ml-2 text-xs text-slate-400 line-through">
                {formatInrFromPaise(variant.mrpPaise)}
              </span>
            )}
          </div>
          <span className="flex items-center gap-0.5 rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            <Star className="h-3 w-3 fill-current" />
            {Number(item.ratingAvg || 0).toFixed(1)}
          </span>
        </div>
      </div>
    </Link>
  );
}
