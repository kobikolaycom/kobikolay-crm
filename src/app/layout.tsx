import type { Metadata, Viewport } from "next";
import "./inter.css";
import "./globals.css";
import { Providers } from "./providers";


export const metadata: Metadata = {
  title: "KobiKolay CRM",
  description: "İşletmeler için profesyonel müşteri ilişkileri yönetim sistemi.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr" suppressHydrationWarning>
      <body className="crm-font">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
