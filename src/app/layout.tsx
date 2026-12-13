import type { Metadata, Viewport } from "next";
import "./globals.css";
import { dirOf } from "@/i18n";
import { getLocale } from "@/lib/locale";
import { RegisterServiceWorker } from "@/components/RegisterServiceWorker";
import { cookies } from "next/headers";
import { readZoom } from "@/lib/zoom";

export const metadata: Metadata = {
  title: "بوابة الموظفين | Staff Portal",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Alhisan POS", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#0f6b4f" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  // page size chosen on this computer (side menu)
  const zoom = readZoom((await cookies()).get("zoom")?.value);
  return (
    <html lang={locale} dir={dirOf(locale)} style={zoom === 100 ? undefined : { fontSize: `${zoom}%` }}>
      <body className="min-h-screen">
        <RegisterServiceWorker />
        {children}
      </body>
    </html>
  );
}
