import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/manrope';
import { Toaster } from "@/components/ui/toaster"
import './globals.css';
import { ClientOnly } from '@/components/client-only';
import { CookieBanner } from '@/components/cookie-banner';
import { InstallProvider } from '@/components/install-app';
import { AuthProvider } from '@/contexts/auth-context';



export const metadata: Metadata = {
  title: 'BarBoss · Инвентаризация',
  description: 'Калькулятор инвентаризации для баров',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'BarBoss',
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: '/icons/icon-192x192.png?v=2',
    apple: '/icons/apple-touch-icon.png?v=2',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#09090b',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" className="h-full">
      <body className={`font-sans antialiased h-full bg-background flex flex-col`}>
        <InstallProvider>
          <AuthProvider>
            <div className="flex-1">
              {children}
            </div>
            <ClientOnly>
              <Toaster />
              <CookieBanner />
            </ClientOnly>
          </AuthProvider>
        </InstallProvider>
      </body>
    </html>
  );
}
