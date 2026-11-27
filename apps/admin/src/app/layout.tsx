import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'VK Shop — Super Admin & R2 Control Console',
  description: 'Marketplace governance, multi-bucket Cloudflare R2 storage manager, and telemetry.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">{children}</body>
    </html>
  );
}
