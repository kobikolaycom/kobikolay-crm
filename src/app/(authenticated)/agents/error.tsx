"use client";
import { Button } from "@/components/ui/button";
export default function AgencyError({retry}:{retry:()=>void}) {
  return <div className="p-6 space-y-3"><h1 className="text-xl font-semibold">İşletmeler</h1>
    <p role="alert">İşletme verileri alınamadı.</p><Button onClick={retry}>Tekrar dene</Button></div>;
}
