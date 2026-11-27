'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/context';

function RegisterForm() {
  const params = useSearchParams();
  const router = useRouter();
  const { refreshUser, locale } = useApp();
  const [accountType, setAccountType] = useState<'customer' | 'seller'>(
    params.get('role') === 'seller' ? 'seller' : 'customer',
  );
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    shopName: '',
    shopDescription: '',
    city: '',
    state: 'Tamil Nadu',
    pincode: '',
  });
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const endpoint = accountType === 'seller' ? '/auth/register-seller' : '/auth/register';
      const res = await apiFetch<{ accessToken: string; refreshToken: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ ...form, preferredLocale: locale }),
      });
      localStorage.setItem('vk_access_token', res.accessToken);
      localStorage.setItem('vk_refresh_token', res.refreshToken);
      await refreshUser();
      router.push(accountType === 'seller' ? '/seller' : '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    }
  };

  return (
    <div className="mx-auto max-w-lg space-y-6 rounded-3xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-extrabold">Create VK Shop Account</h1>
      <div className="flex gap-2">
        {(['customer', 'seller'] as const).map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => setAccountType(type)}
            className={`flex-1 rounded-xl border py-2 text-xs font-bold uppercase ${
              accountType === type
                ? 'border-vk-blue bg-blue-50 text-vk-blue dark:bg-blue-950/30'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          >
            {type === 'customer' ? 'Customer' : 'Seller / Shop'}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <input required placeholder="Full Name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" />
        <input required type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" />
        <input placeholder="Phone (+91...)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" />
        <input required minLength={8} type="password" placeholder="Password (min 8 chars)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" />

        {accountType === 'seller' && (
          <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <input required placeholder="Shop Name" value={form.shopName} onChange={(e) => setForm({ ...form, shopName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" />
            <input placeholder="Shop Description" value={form.shopDescription} onChange={(e) => setForm({ ...form, shopDescription: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" />
            <div className="grid grid-cols-3 gap-2">
              <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
              <input placeholder="State" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
              <input placeholder="Pincode" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
            </div>
          </div>
        )}

        {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
        <button type="submit" className="w-full rounded-xl bg-vk-blue py-3 text-sm font-bold text-white hover:bg-blue-700">
          Create Account
        </button>
      </form>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm">Loading...</div>}>
      <RegisterForm />
    </Suspense>
  );
}
