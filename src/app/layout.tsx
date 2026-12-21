import type { Metadata, Viewport } from "next"
import "./globals.css"
import "@/styles/overlays.css"
import "@/styles/shell.css"
import "@/styles/doctor.css"
import "@/styles/tv.css"
import { Toaster } from 'sonner'
import { ConfirmHost } from '@/components/ui/confirm-dialog'
import { PwaRegistrar } from '@/components/pwa/PwaRegistrar'
import { AppVersionGuard } from '@/components/pwa/AppVersionGuard'
import { ThemeProvider } from '@/context/ThemeContext'
import { LanguageProvider } from '@/context/LanguageContext'

export const metadata: Metadata = {
  title: "Yalla Clinic - نظام العيادات الذكي",
  description: "أقوى نظام إدارة العيادات وحجز المواعيد والروشتات الطبية",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Yalla Clinic"
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/brand/yalla-clinic/app-icon.png", type: "image/png", sizes: "512x512" },
      { url: "/favicon.png", type: "image/png", sizes: "192x192" },
      { url: "/favicon-32x32.png", type: "image/png", sizes: "32x32" }
    ],
    shortcut: "/favicon.ico",
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
      { url: "/brand/yalla-clinic/app-icon.png" }
    ]
  }
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  // Android: shrink the layout viewport when the keyboard opens, so sticky
  // save buttons in sheets stay visible (iOS is handled in ui/modal.tsx).
  interactiveWidget: "resizes-content",
  themeColor: "#087CF4"
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <link rel="preload" href="/fonts/cairo-01.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/cairo-02.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/cairo-03.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/inter-07.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
        <link rel="icon" type="image/png" sizes="192x192" href="/favicon.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <link rel="shortcut icon" href="/favicon.ico" />
        <link rel="manifest" href="/manifest.json" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var t = localStorage.getItem('clinic_os_theme');
                  if (t === 'dark') {
                    document.documentElement.classList.add('dark');
                    document.documentElement.style.colorScheme = 'dark';
                  } else {
                    document.documentElement.classList.remove('dark');
                    document.documentElement.style.colorScheme = 'light';
                  }
                  var l = localStorage.getItem('clinic_os_lang');
                  if (l === 'en') {
                    document.documentElement.lang = 'en';
                    document.documentElement.dir = 'ltr';
                    document.documentElement.classList.add('ltr');
                    document.documentElement.classList.remove('rtl');
                  } else {
                    document.documentElement.lang = 'ar';
                    document.documentElement.dir = 'rtl';
                    document.documentElement.classList.add('rtl');
                    document.documentElement.classList.remove('ltr');
                  }
                  // Staff sidebar: apply the compact preference before first
                  // paint. Migrates the old hide/show key once.
                  var sb = localStorage.getItem('yc_sidebar');
                  var legacy = localStorage.getItem('clinic_admin_sidebar_open');
                  if (!sb && legacy !== null) {
                    sb = legacy === 'false' ? 'compact' : 'expanded';
                    localStorage.setItem('yc_sidebar', sb);
                  }
                  if (legacy !== null) localStorage.removeItem('clinic_admin_sidebar_open');
                  // "hidden" (old full hide) now means the icon rail.
                  if (sb === 'hidden') { sb = 'compact'; localStorage.setItem('yc_sidebar', sb); }
                  if (sb === 'compact') document.documentElement.setAttribute('data-yc-sidebar', sb);
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body className="antialiased" suppressHydrationWarning>
        <ThemeProvider>
          <LanguageProvider>
            <PwaRegistrar />
            <AppVersionGuard />
            {children}
            <Toaster
              position="top-center"
              dir="auto"
              richColors
              closeButton
              duration={3500}
              toastOptions={{ className: 'yc-toast' }}
            />
            <ConfirmHost />
          </LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
