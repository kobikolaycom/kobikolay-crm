"use client";

import Image from "next/image";
import { errorMessage } from "@/lib/utils";
import { useState, useRef } from "react";
import { useLockedTransition } from "@/components/ui/use-locked-transition";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Upload, Trash2, Image as ImageIcon, RefreshCw, CheckCircle2 } from "lucide-react";
import { uploadLogoAction, deleteLogoAction } from "./actions";

interface CorporateClientProps {
  category?: { id: string; name: string };
  logoUrl: string | null;
}

export function CorporateClient({ logoUrl: initialLogoUrl, category }: CorporateClientProps) {
  const [logoUrl, setLogoUrl] = useState<string | null>(initialLogoUrl);
  const {pending:isPending,run:startTransition}=useLockedTransition(()=>toast.error("Bağlantı yok. Seçtiğiniz dosya korundu. Tekrar deneyin."));
  const [preview, setPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate on client
    const allowed = ["image/png", "image/jpeg", "image/svg+xml", "image/webp"];
    if (!allowed.includes(file.type)) {
      toast.error("Sadece PNG, JPG, SVG veya WebP dosyaları yüklenebilir");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Dosya boyutu en fazla 2MB olabilir");
      return;
    }

    // Show preview
    const reader = new FileReader();
    reader.onload = () => setPreview(reader.result as string);
    reader.readAsDataURL(file);
  };

  const handleUpload = () => {
    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      toast.error("Lütfen bir dosya seçin");
      return;
    }

    const formData = new FormData();
    formData.append("logo", file);

    startTransition(async () => {
      try {
        const result = await uploadLogoAction(formData, category?.id);
        if (result.success && result.url) {
          setLogoUrl(result.url);
          setPreview(null);
          if (fileInputRef.current) fileInputRef.current.value = "";
          toast.success("Logo başarıyla yüklendi!");
        } else {
          toast.error(result.error || "Logo yüklenemedi");
        }
      } catch (err) {
        toast.error(errorMessage(err, "Logo yüklenirken bir hata oluştu"));
      }
    });
  };

  const handleDelete = () => {
    if(!window.confirm("Bu logonun kaldırılmasını onaylıyor musunuz?"))return;
    startTransition(async () => {
      try {
        const result = await deleteLogoAction(category?.id);
        if (result.success) {
          setLogoUrl(null);
          setPreview(null);
          toast.success("Logo silindi");
        } else {
          toast.error(result.error || "Logo silinemedi");
        }
      } catch (err) {
        toast.error(errorMessage(err, "Logo silinirken bir hata oluştu"));
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Logo Card */}
      <div className="bg-white rounded-2xl border shadow-sm overflow-hidden">
        <div className="bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 px-6 py-4">
          <h3 className="text-white font-bold text-lg flex items-center gap-2 break-words">
            <ImageIcon aria-hidden="true" size={20} /> {category ? category.name : "Kurumsal Logo"}
          </h3>
          <p className="text-white/70 text-sm mt-0.5">
            {category ? "Bu kategori seçildiğinde sol menüde bu logo gösterilir." : "Kategoriye logo atanmadığında şirket logosu kullanılır."}
          </p>
        </div>

        <div className="p-4 xl:p-6 space-y-4 xl:space-y-6">
          {/* Current Logo */}
          <div className="flex flex-col items-center gap-4">
            <div className="w-full max-w-sm bg-slate-50 border-2 border-dashed rounded-2xl p-4 xl:p-8 flex flex-col items-center justify-center min-h-[180px] xl:min-h-[200px]">
              {preview ? (
                <>
                  <Image unoptimized width={280} height={128} src={preview} alt="Önizleme" className="h-auto w-auto max-h-32 max-w-[min(280px,100%)] object-contain" />
                  <Badge variant="outline" className="mt-3 text-xs bg-amber-50 text-amber-700 border-amber-200">
                    Önizleme — henüz kaydedilmedi
                  </Badge>
                </>
              ) : logoUrl ? (
                <>
                  <Image unoptimized width={280} height={128} src={logoUrl} alt="Kurumsal Logo" className="h-auto w-auto max-h-32 max-w-[min(280px,100%)] object-contain" />
                  <Badge variant="outline" className="mt-3 text-xs bg-emerald-50 text-emerald-700 border-emerald-200 gap-1">
                    <CheckCircle2 size={10} /> Aktif Logo
                  </Badge>
                </>
              ) : (
                <>
                  <ImageIcon aria-hidden="true" size={48} className="text-slate-200 mb-3" />
                  <p className="text-sm text-slate-400 font-medium">Logo yüklenmemiş</p>
                  <p className="text-xs text-slate-300 mt-1">PNG, JPG, SVG veya WebP • Maks. 2MB</p>
                </>
              )}
            </div>
          </div>

          {/* Upload Controls */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/svg+xml,image/webp"
              onChange={handleFileSelect}
              className="hidden"
            />
            <Button
              variant="outline"
              className="gap-2 rounded-xl"
              onClick={() => fileInputRef.current?.click()}
              disabled={isPending}
            >
              <Upload size={14} /> Dosya Seç
            </Button>

            {preview && (
              <Button
                className="gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700"
                onClick={handleUpload}
                disabled={isPending}
              >
                {isPending ? <RefreshCw size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                {isPending ? "Yükleniyor..." : "Kaydet"}
              </Button>
            )}

            {logoUrl && !preview && (
              <Button
                variant="destructive"
                className="gap-2 rounded-xl"
                onClick={handleDelete}
                disabled={isPending}
              >
                {isPending ? <RefreshCw size={14} className="animate-spin" /> : <Trash2 size={14} />}
                Logoyu Sil
              </Button>
            )}
          </div>

          {/* Guidelines */}
          <div className="bg-slate-50 rounded-xl p-4 text-xs text-slate-500 space-y-1">
            <p className="font-semibold text-slate-600 mb-2">📐 Öneriler</p>
            <p>• Şeffaf arka planlı PNG veya SVG formatı önerilir</p>
            <p>• Minimum 200×60 piksel çözünürlük</p>
            <p>• Yatay (landscape) format en iyi sonucu verir</p>
          </div>
        </div>
      </div>
    </div>
  );
}
