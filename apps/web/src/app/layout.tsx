import type { Metadata } from 'next';
import './globals.css';
import { AppProvider } from '@/lib/context';
import { Navbar } from '@/components/Navbar';

export const metadata: Metadata = {
  title: 'VK Shop — Premium Multi-Vendor Marketplace',
  description: 'Shop verified sellers across India in English & Tamil on VK Shop.',
  manifest: '/manifest.json',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <AppProvider>
          <Navbar />
          <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
        </AppProvider>
      </body>
    </html>
  );
}
