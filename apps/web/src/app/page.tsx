'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/context';
import { ProductCard, ProductCardItem } from '@/components/ProductCard';
import { Sparkles, Store, Tag } from 'lucide-react';

interface HomeFeed {
  categories: Array<{ id: string; slug: string; nameEn: string; nameTa: string }>;
  banners: Array<{ id: string; titleEn: string; titleTa: string; imageUrl: string; linkUrl?: string }>;
  featuredProducts: ProductCardItem[];
  trendingProducts: ProductCardItem[];
  newArrivals: ProductCardItem[];
  popularShops: Array<{ id: string; name: string; nameTa?: string; slug: string; ratingAvg: string }>;
}

export default function HomePage() {
  const { locale, t, lastRealtimeEvent } = useApp();
  const [feed, setFeed] = useState<HomeFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFeed = async () => {
    try {
      const data = await apiFetch<HomeFeed>('/catalog/home');
      setFeed(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load marketplace');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFeed();
  }, []);

  useEffect(() => {
    if (
      lastRealtimeEvent?.type === 'product.updated' ||
      lastRealtimeEvent?.type === 'product.created' ||
      lastRealtimeEvent?.type === 'inventory.updated'
    ) {
      void loadFeed();
    }
  }, [lastRealtimeEvent]);

  return (
    <div className="space-y-10">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-8 text-white shadow-xl sm:p-12">
        <div className="max-w-2xl space-y-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            {locale === 'ta' ? 'தமிழ் & ஆங்கிலம் • நேரடி விற்பனை' : 'English & தமிழ் • Verified Multi-Vendor'}
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">
            {locale === 'ta'
              ? 'VK Shop — நம்பகமான இந்திய பல-விற்பனையாளர் சந்தை'
              : 'Discover Verified Sellers Across India on VK Shop'}
          </h1>
          <p className="text-sm text-slate-300 sm:text-base">
            {locale === 'ta'
              ? 'சிறந்த தரமான பொருட்கள், உடனடி விலை மற்றும் கையிருப்பு தகவல்கள், பாதுகாப்பான UPI கட்டணம்.'
              : 'Real-time inventory sync, transparent seller ratings, and secure UPI, Card, and NetBanking checkout.'}
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/search"
              className="rounded-xl bg-vk-blue px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-blue-600"
            >
              {locale === 'ta' ? 'பொருட்களைத் தேடு' : 'Explore Marketplace'}
            </Link>
            <Link
              href="/auth/register?role=seller"
              className="rounded-xl border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
            >
              {locale === 'ta' ? 'விற்பனையாளராக இணையுங்கள்' : 'Sell on VK Shop'}
            </Link>
          </div>
        </div>
      </section>

      {loading && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-64 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      {feed && (
        <>
          {/* Categories */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xl font-bold">
                <Tag className="h-5 w-5 text-vk-blue" />
                {t('categories')}
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {feed.categories.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/search?category=${cat.slug}`}
                  className="rounded-2xl border border-slate-200 bg-white p-4 text-center text-sm font-semibold transition hover:border-vk-blue hover:text-vk-blue dark:border-slate-800 dark:bg-slate-900"
                >
                  {locale === 'ta' ? cat.nameTa : cat.nameEn}
                </Link>
              ))}
            </div>
          </section>

          {/* Featured & New Arrivals */}
          {[
            { title: t('featuredProducts'), list: feed.featuredProducts },
            { title: t('newArrivals'), list: feed.newArrivals },
          ].map((section) => (
            <section key={section.title} className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold">{section.title}</h2>
                <Link href="/search" className="text-xs font-semibold text-vk-blue hover:underline">
                  {locale === 'ta' ? 'அனைத்தும் பார்க்க →' : 'View all →'}
                </Link>
              </div>
              {section.list.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700">
                  {locale === 'ta'
                    ? 'பொருட்கள் விரைவில் சேர்க்கப்படும்.'
                    : 'No published products yet. Sellers can publish products from Seller Hub.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                  {section.list.map((p) => (
                    <ProductCard key={p.id} item={p} />
                  ))}
                </div>
              )}
            </section>
          ))}

          {/* Popular Shops */}
          {feed.popularShops.length > 0 && (
            <section className="space-y-4">
              <h2 className="flex items-center gap-2 text-xl font-bold">
                <Store className="h-5 w-5 text-vk-amber" />
                {t('popularShops')}
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {feed.popularShops.map((shop) => (
                  <Link
                    key={shop.id}
                    href={`/search?shopId=${shop.id}`}
                    className="rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-vk-blue dark:border-slate-800 dark:bg-slate-900"
                  >
                    <p className="font-bold">{locale === 'ta' && shop.nameTa ? shop.nameTa : shop.name}</p>
                    <p className="mt-1 text-xs text-slate-500">★ {Number(shop.ratingAvg).toFixed(1)}</p>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
