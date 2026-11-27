'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/context';

interface Address {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
}

export default function CheckoutPage() {
  const { user, setCartCount } = useApp();
  const router = useRouter();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [method, setMethod] = useState<'UPI' | 'CARD' | 'NETBANKING' | 'WALLET'>('UPI');
  const [deliveryMethod, setDeliveryMethod] = useState<'STANDARD' | 'EXPRESS'>('STANDARD');
  const [form, setForm] = useState({
    label: 'Home',
    fullName: '',
    phone: '',
    addressLine1: '',
    city: '',
    state: 'Tamil Nadu',
    pincode: '',
  });
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAddresses = async () => {
    const list = await apiFetch<Address[]>('/addresses');
    setAddresses(list);
    if (list[0]) setSelectedAddressId(list[0].id);
  };

  useEffect(() => {
    if (user) void loadAddresses();
  }, [user]);

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const created = await apiFetch<Address>('/addresses', {
      method: 'POST',
      body: JSON.stringify({ ...form, isDefault: true }),
    });
    setAddresses((prev) => [created, ...prev]);
    setSelectedAddressId(created.id);
  };

  const handlePlaceOrder = async () => {
    if (!selectedAddressId) {
      setStatusMsg('Please select or add a delivery address');
      return;
    }
    try {
      const order = await apiFetch<{ id: string; orderNumber: string }>('/orders', {
        method: 'POST',
        body: JSON.stringify({
          addressId: selectedAddressId,
          deliveryMethod,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setCartCount(0);

      try {
        const pay = await apiFetch<{ gatewayConfig: { providerOrderId: string } }>('/payments/initiate', {
          method: 'POST',
          body: JSON.stringify({
            orderId: order.id,
            method,
            idempotencyKey: crypto.randomUUID(),
          }),
        });
        setStatusMsg(
          `Order ${order.orderNumber} created. Gateway Order ${pay.gatewayConfig.providerOrderId} ready for payment.`,
        );
      } catch (payErr) {
        setStatusMsg(
          `Order ${order.orderNumber} created (PENDING_PAYMENT). Gateway note: ${
            payErr instanceof Error ? payErr.message : 'Unavailable'
          }`,
        );
        setTimeout(() => router.push('/orders'), 1500);
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Checkout failed');
    }
  };

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm">Please sign in to proceed with checkout.</p>
      </div>
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="space-y-6">
        <h1 className="text-2xl font-extrabold">Checkout & Delivery</h1>
        {addresses.length > 0 && (
          <div className="space-y-2">
            {addresses.map((addr) => (
              <label
                key={addr.id}
                className={`block cursor-pointer rounded-2xl border p-4 text-sm ${
                  selectedAddressId === addr.id
                    ? 'border-vk-blue bg-blue-50/40 dark:bg-blue-950/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <input
                  type="radio"
                  name="address"
                  checked={selectedAddressId === addr.id}
                  onChange={() => setSelectedAddressId(addr.id)}
                  className="mr-2"
                />
                <strong>{addr.label}</strong> — {addr.fullName}, {addr.addressLine1}, {addr.city}, {addr.state} - {addr.pincode}
              </label>
            ))}
          </div>
        )}

        <form onSubmit={handleSaveAddress} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-bold">Add New Address</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input required placeholder="Full Name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            <input required placeholder="Phone (+91...)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <input required placeholder="Address Line 1" value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          <div className="grid gap-3 sm:grid-cols-3">
            <input required placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            <input required placeholder="State" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            <input required placeholder="PIN Code" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <button type="submit" className="rounded-xl border border-vk-blue px-4 py-2 text-xs font-bold text-vk-blue">
            Save Address
          </button>
        </form>
      </div>

      <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-bold">Delivery & India Payment Options</h2>
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase text-slate-500">Delivery Method</p>
          <div className="flex gap-3">
            {(['STANDARD', 'EXPRESS'] as const).map((dm) => (
              <button
                key={dm}
                type="button"
                onClick={() => setDeliveryMethod(dm)}
                className={`flex-1 rounded-xl border py-2.5 text-xs font-bold ${
                  deliveryMethod === dm ? 'border-vk-blue bg-blue-50 text-vk-blue dark:bg-blue-950/30' : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                {dm === 'STANDARD' ? 'Standard (₹49)' : 'Express (₹99)'}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase text-slate-500">Payment Method</p>
          <div className="grid grid-cols-2 gap-3">
            {(['UPI', 'CARD', 'NETBANKING', 'WALLET'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`rounded-xl border py-2.5 text-xs font-bold ${
                  method === m ? 'border-vk-blue bg-blue-50 text-vk-blue dark:bg-blue-950/30' : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={handlePlaceOrder}
          className="w-full rounded-xl bg-vk-blue py-3 text-sm font-bold text-white hover:bg-blue-700"
        >
          Confirm Order & Initiate Payment
        </button>

        {statusMsg && (
          <p className="rounded-xl bg-slate-100 p-3 text-xs font-medium dark:bg-slate-800">{statusMsg}</p>
        )}
      </div>
    </div>
  );
}
