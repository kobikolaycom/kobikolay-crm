"use client";

import { messagingEnabled } from "@/lib/messaging";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { saveReportCategoryAction } from "./report-category-actions";

export function ReportCategorySettings({ categories, selectedId }: {
  categories: { id: string; name: string }[];
  selectedId: string;
}) {
  const [categoryId, setCategoryId] = useState(selectedId);
  const [pending, startTransition] = useTransition();

  function saveCategory() {
    startTransition(async () => {
      try {
        const result = await saveReportCategoryAction(categoryId);
        if (result.error) {
          toast.error(result.error);
          return;
        }
        toast.success("Rapor ayarı kaydedildi.");
      } catch {
        toast.error("Rapor ayarı kaydedilemedi.");
      }
    });
  }

  return (
    <section className="glass-card rounded-2xl p-6 border shadow-sm space-y-4" aria-labelledby="report-settings-title">
      <h2 id="report-settings-title" className="font-semibold">Haftalık ve aylık raporlar</h2>
      <form onSubmit={event => { event.preventDefault(); saveCategory(); }} className="space-y-3">
        <Label htmlFor="report-business-category">Haftalık ve aylık rapor kategorisi</Label>
        <select
          id="report-business-category"
          className="block w-full sm:max-w-sm rounded-lg border bg-background px-3 py-2 text-sm"
          value={categoryId}
          disabled={pending || !categories.length}
          onChange={event => setCategoryId(event.target.value)}
          aria-describedby="report-category-help"
        >
          <option value="">Kategori seçilmedi</option>
          {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
        <p id="report-category-help" className="text-sm text-muted-foreground">
          {categoryId
            ? `Haftalık ve aylık raporlarda yalnızca bu kategorinin sıcak fırsatları${messagingEnabled ? ", geciken görevleri ve yanıtsız mesajları" : " ve geciken görevleri"} listelenir.`
            : `Kategori seçilmediğinde haftalık ve aylık raporlara sıcak fırsatlar${messagingEnabled ? ", geciken görevler ve yanıtsız mesajlar" : " ve geciken görevler"} eklenmez.`}
        </p>
        <Button type="submit" disabled={pending || categoryId === selectedId}>Rapor ayarını kaydet</Button>
      </form>
    </section>
  );
}
