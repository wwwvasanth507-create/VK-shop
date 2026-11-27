'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { t as translate, I18nKey } from '@vkshop/shared';
import { RealtimeEventEnvelope } from '@vkshop/types';
import { apiFetch, WEBSOCKET_URL } from './api';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  preferredLocale: string;
  roles: string[];
  shops?: Array<{ id: string; name: string; slug: string; status: string }>;
}

interface AppContextValue {
  locale: 'en' | 'ta';
  setLocale: (loc: 'en' | 'ta') => void;
  t: (key: I18nKey) => string;
  dark: boolean;
  toggleDark: () => void;
  user: AuthUser | null;
  loadingAuth: boolean;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  lastRealtimeEvent: RealtimeEventEnvelope | null;
  cartCount: number;
  setCartCount: (n: number) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<'en' | 'ta'>('en');
  const [dark, setDark] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [lastRealtimeEvent, setLastRealtimeEvent] = useState<RealtimeEventEnvelope | null>(null);
  const [cartCount, setCartCount] = useState(0);

  useEffect(() => {
    const savedLocale = localStorage.getItem('vk_locale');
    if (savedLocale === 'ta' || savedLocale === 'en') setLocaleState(savedLocale);

    const savedTheme = localStorage.getItem('vk_theme');
    const isDark = savedTheme === 'dark';
    setDark(isDark);
    document.documentElement.classList.toggle('dark', isDark);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }

    void refreshUser();
  }, []);

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('vk_access_token') : null;
    const socket: Socket = io(`${WEBSOCKET_URL}/ws`, {
      auth: token ? { token } : undefined,
      transports: ['websocket', 'polling'],
      reconnection: true,
    });
    socket.on('vkshop.event', (env: RealtimeEventEnvelope) => {
      setLastRealtimeEvent(env);
    });
    return () => {
      socket.disconnect();
    };
  }, [user?.id]);

  const setLocale = (loc: 'en' | 'ta') => {
    setLocaleState(loc);
    localStorage.setItem('vk_locale', loc);
  };

  const toggleDark = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      localStorage.setItem('vk_theme', next ? 'dark' : 'light');
      return next;
    });
  };

  const refreshUser = async () => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('vk_access_token') : null;
    if (!token) {
      setUser(null);
      setLoadingAuth(false);
    } else {
      try {
        const me = await apiFetch<AuthUser>('/auth/me');
        setUser(me);
      } catch {
        localStorage.removeItem('vk_access_token');
        localStorage.removeItem('vk_refresh_token');
        setUser(null);
      } finally {
        setLoadingAuth(false);
      }
    }

    try {
      const cart = await apiFetch<{ items: Array<{ quantity: number }> }>('/cart');
      setCartCount(cart.items.reduce((sum, i) => sum + i.quantity, 0));
    } catch {
      setCartCount(0);
    }
  };

  const logout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore if already expired
    }
    localStorage.removeItem('vk_access_token');
    localStorage.removeItem('vk_refresh_token');
    setUser(null);
  };

  return (
    <AppContext.Provider
      value={{
        locale,
        setLocale,
        t: (key) => translate(locale, key),
        dark,
        toggleDark,
        user,
        loadingAuth,
        refreshUser,
        logout,
        lastRealtimeEvent,
        cartCount,
        setCartCount,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
