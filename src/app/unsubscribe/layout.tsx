import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "E-posta Tercihleri | Kobi Kolay",
  description: "Kobi Kolay e-posta abonelik tercihlerinizi yönetin.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function UnsubscribeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
