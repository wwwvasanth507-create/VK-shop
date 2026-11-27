'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { ProductCard, ProductCardItem } from '@/components/ProductCard';
import { useApp } from '@/lib/context';

function SearchContent() {
  const searchParams = useSearchParams();
  const { locale } = useApp();
  const [q, setQ] = useState(searchParams.get('q') || '');
  const [sort, setSort] = useState('newest');
  const [inStock, setInStock] = useState(false);
  const [items, setItems] = useState<ProductCardItem[]>([]);
  const [loading, setLoading] = useState(true);

  const category = searchParams.get('category') || '';
  const shopId = searchParams.get('shopId') || '';

  const runSearch = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q) qs.set('q', q);
      if (category) qs.set('category', category);
      if (shopId) qs.set('shopId', shopId);
      if (sort) qs.set('sort', sort);
      if (inStock) qs.set('inStock', 'true');
      const res = await apiFetch<{ items: ProductCardItem[] }>(`/catalog/products?${qs.toString()}`);
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runSearch();
  }, [category, shopId, sort, inStock]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-1 gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={locale === 'ta' ? 'தேடுக...' : 'Search products...'}
            className="w-full max-w-md rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="button"
            onClick={runSearch}
            className="rounded-xl bg-vk-blue px-4 py-2 text-sm font-semibold text-white"
          >
            {locale === 'ta' ? 'தேடு' : 'Search'}
          </button>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs font-medium">
            <input
              type="checkbox"
              checked={inStock}
              onChange={(e) => setInStock(e.target.checked)}
            />
            {locale === 'ta' ? 'கையிருப்பு மட்டும்' : 'In Stock Only'}
          </label>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="newest">{locale === 'ta' ? 'புதியவை' : 'Newest'}</option>
            <option value="price_asc">{locale === 'ta' ? 'விலை: குறைவு → அதிகம்' : 'Price: Low to High'}</option>
            <option value="price_desc">{locale === 'ta' ? 'விலை: அதிகம் → குறைவு' : 'Price: High to Low'}</option>
            <option value="rating">{locale === 'ta' ? 'மதிப்பீடு' : 'Top Rated'}</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-60 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500 dark:border-slate-700">
          {locale === 'ta' ? 'பொருட்கள் எதுவும் கிடைக்கவில்லை.' : 'No matching products found.'}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {items.map((item) => (
            <ProductCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm">Loading search...</div>}>
      <SearchContent />
    </Suspense>
  );
}
