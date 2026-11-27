'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Globe,
  Moon,
  Package,
  Search,
  ShoppingCart,
  Store,
  Sun,
  User,
} from 'lucide-react';
import { useApp } from '@/lib/context';

export function Navbar() {
  const { locale, setLocale, t, dark, toggleDark, user, logout, cartCount } = useApp();
  const [query, setQuery] = useState('');
  const router = useRouter();

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    router.push(`/search?q=${encodeURIComponent(query.trim())}`);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/" className="flex items-center gap-2.5 shrink-0">
          <img
            src="/logo.jpg"
            alt="VK Shop Logo"
            className="h-9 w-9 rounded-lg object-cover shadow-sm"
          />
          <div>
            <span className="bg-gradient-to-r from-vk-blue via-vk-cyan to-vk-amber bg-clip-text text-lg font-extrabold tracking-tight text-transparent">
              VK Shop
            </span>
            <p className="hidden text-[11px] text-slate-500 dark:text-slate-400 sm:block">
              {t('tagline')}
            </p>
          </div>
        </Link>

        <form onSubmit={handleSearch} className="hidden flex-1 max-w-xl md:flex">
          <div className="relative w-full">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-4 pr-10 text-sm outline-none transition focus:border-vk-blue dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="submit"
              aria-label="Search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:text-vk-blue"
            >
              <Search className="h-4 w-4" />
            </button>
          </div>
        </form>

        <nav className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setLocale(locale === 'en' ? 'ta' : 'en')}
            className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            title="Switch Language"
          >
            <Globe className="h-3.5 w-3.5 text-vk-blue" />
            <span>{locale === 'en' ? 'தமிழ்' : 'EN'}</span>
          </button>

          <button
            type="button"
            onClick={toggleDark}
            aria-label="Toggle theme"
            className="rounded-lg border border-slate-200 p-2 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {dark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>

          <Link
            href="/seller"
            className="hidden items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:border-vk-blue hover:text-vk-blue dark:border-slate-700 sm:flex"
          >
            <Store className="h-3.5 w-3.5" />
            <span>{t('sellerDashboard')}</span>
          </Link>

          <Link
            href="/orders"
            className="hidden items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 sm:flex"
          >
            <Package className="h-4 w-4" />
            <span>{t('orders')}</span>
          </Link>

          <Link
            href="/cart"
            className="relative flex items-center gap-1.5 rounded-xl bg-vk-blue px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            <ShoppingCart className="h-4 w-4" />
            <span className="hidden sm:inline">{t('cart')}</span>
            {cartCount > 0 && (
              <span className="rounded-full bg-vk-amber px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                {cartCount}
              </span>
            )}
          </Link>

          {user ? (
            <button
              type="button"
              onClick={logout}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <User className="h-3.5 w-3.5" />
              <span className="max-w-[90px] truncate">{user.fullName}</span>
            </button>
          ) : (
            <Link
              href="/auth/login"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {t('login')}
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
