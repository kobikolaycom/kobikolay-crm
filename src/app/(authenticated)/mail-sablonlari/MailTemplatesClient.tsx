"use client";

import { useState, useTransition, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  AlertTriangle,
  Mail,
  Eye,
  Code2,
  Copy,
  CheckCircle2,
  Circle,
} from "lucide-react";
import {
  createTemplateAction,
  createMailingTemplateAction,
  updateTemplateAction,
  deleteTemplateAction,
  setDefaultTemplateAction,
  duplicateTemplateAction,
} from "./actions";

// ─── Tipler ───
interface EmailTemplate {
  id: string;
  name: string;
  category: string;
  categoryId: string | null;
  subject?: string | null;
  content: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

// ─── Örnek veriler (önizleme için) ───
const SAMPLE_DATA: Record<string, string> = {
  companyName: "ABC Turizm Ltd.",
  authorizedPerson: "Ahmet Bey",
  documentNo: "12345",
  sectorNames: "Yazılım, Turizm",
  currentDate: new Date().toLocaleDateString("tr-TR"),
  unsubscribeUrl: "#",
};

const PLACEHOLDERS = [
  "{{companyName}}",
  "{{authorizedPerson}}",
  "{{documentNo}}",
  "{{sectorNames}}",
  "{{currentDate}}",
  "{{unsubscribeUrl}}",
];

// ─── Yardımcı: placeholder'ları değiştir ───
function parseTemplate(content: string): string {
  let parsed = content;
  for (const [key, value] of Object.entries(SAMPLE_DATA)) {
    parsed = parsed.replace(new RegExp(`\\{\\{${key}\\}\\}`, "g"), value);
  }
  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  parsed = parsed.replace(/\{\{baseUrl\}\}/g, origin);
  return parsed;
}

// ─── Ana Bileşen ───
export function MailTemplatesClient({
  templates, categories, initialCategoryId,initialCreate=false,
}: {
  templates: EmailTemplate[];
  categories: { id: string; name: string }[];
  initialCategoryId: string;
  initialCreate?:boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const actionLock = useRef(false);
  function runAction(action: () => Promise<void>) {
    if(actionLock.current)return;
    if(!navigator.onLine){toast.error("Bağlantı yok. Şablon bilgileri korundu. Tekrar deneyin.");return;}
    actionLock.current=true;
    startTransition(async()=>{try{await action();}finally{actionLock.current=false;}});
  }
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [activeField, setActiveField] = useState<"subject" | "content">("content");

  const insertPlaceholder = (placeholder: string, targetField = activeField) => {
    if (targetField === "subject") {
      const input = document.getElementById("form-subject") as HTMLInputElement;
      if (!input) {
        setFormSubject((prev) => prev + placeholder);
        return;
      }

      const start = input.selectionStart ?? 0;
      const end = input.selectionEnd ?? 0;
      const text = input.value;
      const before = text.substring(0, start);
      const after = text.substring(end, text.length);

      const newSubject = before + placeholder + after;
      setFormSubject(newSubject);

      setTimeout(() => {
        input.focus();
        input.setSelectionRange(start + placeholder.length, start + placeholder.length);
      }, 0);
    } else {
      const textarea = textareaRef.current;
      if (!textarea) {
        setFormContent((prev) => prev + placeholder);
        return;
      }

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const text = textarea.value;
      const before = text.substring(0, start);
      const after = text.substring(end, text.length);

      const newContent = before + placeholder + after;
      setFormContent(newContent);

      // Maintain selection and focus
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(start + placeholder.length, start + placeholder.length);
      }, 0);
    }
  };

  // Dialog durumları
  const [showEditDialog, setShowEditDialog] = useState(initialCreate);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<EmailTemplate | null>(null);

  // Form durumları
  const [formName, setFormName] = useState("");
  const [formCategoryId, setFormCategoryId] = useState(initialCreate?initialCategoryId:"");
  const [formSubject, setFormSubject] = useState("");
  const [formContent, setFormContent] = useState("");
  const [formIsDefault, setFormIsDefault] = useState(false);

  const categoryNames = new Map(categories.map(c => [c.id, c.name]));
  const hasUnassignedTemplates = templates.some(t => !t.categoryId);
  function closeEditor() {
    if(actionLock.current)return;
    const changed=editingTemplate
      ? formName!==editingTemplate.name||formCategoryId!==(editingTemplate.categoryId||"")||formSubject!==(editingTemplate.subject||"")||formContent!==editingTemplate.content||formIsDefault!==editingTemplate.isDefault
      : !!(formName.trim()||formSubject.trim()||formContent.trim()||formIsDefault);
    if(!changed||window.confirm("Kaydedilmemiş şablon bilgileri var. Vazgeçmek istiyor musunuz?"))setShowEditDialog(false);
  }

  // Önizleme
  const previewContent = useMemo(() => parseTemplate(formContent), [formContent]);

  // ─── Form işlemleri ───
  const openCreate = () => {
    setEditingTemplate(null);
    setFormName("");
    setFormCategoryId(initialCategoryId);
    setFormSubject("");
    setFormContent("");
    setFormIsDefault(false);
    setShowEditDialog(true);
  };

  const openEdit = (template: EmailTemplate) => {
    setEditingTemplate(template);
    setFormName(template.name);
    setFormCategoryId(template.categoryId || "");
    setFormSubject(template.subject || "");
    setFormContent(template.content);
    setFormIsDefault(template.isDefault);
    setShowEditDialog(true);
  };

  const handleSave = () => {
    if (!formName.trim() || !formContent.trim()) {
      toast.error("Ad ve içerik alanları zorunludur");
      return;
    }
    if (!categoryNames.has(formCategoryId)) {
      toast.error("İşletme kategorisi seçin.");
      return;
    }

    runAction(async () => {
      try {
        const fd = new FormData();
        fd.set("name", formName.trim());
        fd.set("category", editingTemplate?.category ?? "offer_intro");
        fd.set("categoryId", formCategoryId);
        fd.set("subject", formSubject.trim());
        fd.set("content", formContent);
        fd.set("isDefault", String(formIsDefault));

        if (editingTemplate) {
          fd.set("id", editingTemplate.id);
          const result = await updateTemplateAction(fd);
          if (!result.success) throw new Error(result.error);
          toast.success("Şablon güncellendi");
        } else {
          const result = await (initialCreate?createMailingTemplateAction:createTemplateAction)(fd);
          if (!result.success) throw new Error(result.error);
          toast.success("Şablon oluşturuldu");
        }
        setShowEditDialog(false);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "İşlem başarısız");
      }
    });
  };

  const handleDelete = (template: EmailTemplate) => {
    setEditingTemplate(template);
    setShowDeleteDialog(true);
  };

  const confirmDelete = () => {
    if (!editingTemplate) return;
    runAction(async () => {
      try {
        await deleteTemplateAction(editingTemplate.id);
        toast.success("Şablon silindi");
        setShowDeleteDialog(false);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Silme başarısız");
      }
    });
  };

  const handleSetDefault = (template: EmailTemplate) => {
    if (template.isDefault || !template.categoryId) return;
    runAction(async () => {
      try {
        await setDefaultTemplateAction(template.id);
        toast.success(`"${template.name}" varsayılan şablon olarak işaretlendi`);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Varsayılan şablon ayarlanamadı");
      }
    });
  };

  const handleDuplicate = (template: EmailTemplate) => {
    if (!template.categoryId) {
      toast.error("Önce şablona bir işletme kategorisi atayın.");
      return;
    }
    runAction(async () => {
      try {
        await duplicateTemplateAction(template.id);
        toast.success(`"${template.name}" şablonu kopyalandı`);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Şablon kopyalanamadı");
      }
    });
  };

  return (
    <>
      {/* ─── ÜST BÖLÜM: Tanıtım Maili Şablonları ─── */}
      <div className="bg-white rounded-2xl border shadow-sm overflow-hidden">
        <div className="px-4 xl:px-6 py-4 xl:py-5 border-b flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-blue-500/10 flex items-center justify-center text-xl">
              📢
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-slate-900">
                  Tanıtım Maili Şablonları
                </h3>
                <Badge
                  variant="outline"
                  className="text-[10px] font-semibold bg-blue-100 text-blue-700 border-blue-200"
                >
                  {templates.length} şablon
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                İşletme kategorisine göre tanıtım şablonları. Tek şablon otomatik seçilir, birden fazla şablonda gönderim sırasında seçim yapılır.
              </p>
            </div>
          </div>
          <Button onClick={openCreate} className="hidden xl:inline-flex gap-2 rounded-xl">
            <Plus size={16} /> Yeni Şablon
          </Button>
        </div>

        {hasUnassignedTemplates && (
          <p className="px-6 py-3 border-b text-sm text-amber-800 bg-amber-50">
            Kategori atanmamış şablonlar gönderimde kullanılamaz. Düzenle düğmesiyle bu şablonları bir işletme kategorisine atayın.
          </p>
        )}
        {templates.length === 0 ? (
          <div className="text-center py-16">
            <Mail
              size={40}
              className="mx-auto text-muted-foreground/30 mb-3"
            />
            <p className="text-sm text-muted-foreground">
              Henüz tanıtım şablonu eklenmemiş
            </p>
            <Button
              variant="outline"
              className="mt-4 gap-2 rounded-xl"
              onClick={openCreate}
            >
              <Plus size={16} /> İlk Şablonu Oluştur
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 xl:gap-4 p-3 xl:p-6">
            {templates.map((template) => (
              <div
                key={template.id}
                className={`relative min-w-0 border-2 rounded-xl p-4 transition-all group ${
                  template.categoryId && template.isDefault
                    ? "border-emerald-400 bg-emerald-50/40 shadow-sm shadow-emerald-100"
                    : "border-slate-200 hover:border-slate-300 hover:shadow-md"
                }`}
              >
                {/* Varsayılan şablon göstergesi */}
                <div className="flex items-start justify-between mb-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {template.categoryId && template.isDefault ? (
                      <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                    ) : (
                      <Circle size={18} className="text-slate-300 shrink-0" />
                    )}
                    <h4 className="font-semibold text-slate-900 text-sm overflow-wrap-anywhere break-words xl:truncate">
                      {template.name}
                    </h4>
                  </div>
                  {template.categoryId && template.isDefault && (
                    <Badge className="bg-emerald-600 text-white text-[10px] shrink-0 ml-2">
                      Varsayılan
                    </Badge>
                  )}
                </div>

                <p className={`text-xs mb-2 pl-[26px] font-medium ${template.categoryId ? "text-slate-600" : "text-amber-700"}`}>
                  {categoryNames.get(template.categoryId || "") || "Kategori atanmamış"}
                </p>

                {/* Konu */}
                {template.subject && (
                  <p className="text-xs text-muted-foreground mb-1.5 line-clamp-1 pl-[26px]">
                    Konu: {template.subject}
                  </p>
                )}

                {/* İçerik Önizleme */}
                <p className="text-xs text-slate-500 leading-relaxed whitespace-pre-wrap line-clamp-3 pl-[26px]">
                  {template.content.slice(0, 200)}
                  {template.content.length > 200 && "..."}
                </p>

                {/* Aksiyonlar */}
                <div className="flex flex-wrap items-center gap-2 xl:gap-1.5 mt-3 pt-3 border-t border-slate-100 xl:pl-[26px]">
                  {template.categoryId && !template.isDefault && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs gap-1.5 rounded-lg border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                      onClick={() => handleSetDefault(template)}
                      disabled={isPending}
                    >
                      <CheckCircle2 size={12} />
                      Varsayılan Yap
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 rounded-lg text-muted-foreground hover:text-primary"
                    onClick={() => openEdit(template)}
                    disabled={isPending}
                    title="Düzenle" aria-label="Düzenle"
                  >
                    <Pencil size={13} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 rounded-lg text-muted-foreground hover:text-blue-600"
                    onClick={() => handleDuplicate(template)}
                    disabled={isPending || !template.categoryId}
                    title="Kopyala" aria-label="Kopyala"
                  >
                    <Copy size={13} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 rounded-lg text-muted-foreground hover:text-red-600"
                    onClick={() => handleDelete(template)}
                    disabled={isPending}
                    title="Sil" aria-label="Sil"
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ─── PLACEHOLDER REFERANS KUTUSU ─── */}
      <div className="bg-slate-50 border rounded-2xl px-4 xl:px-6 py-4">
        <div className="flex items-center gap-2 mb-3">
          <Code2 size={16} className="text-muted-foreground" />
          <h4 className="text-sm font-semibold text-slate-700">
            Kullanılabilir Değişkenler
          </h4>
        </div>
        <div className="flex flex-wrap gap-2">
          {PLACEHOLDERS.map((p) => (
            <code
              key={p}
              className="max-w-full break-all text-xs bg-white border rounded-lg px-2.5 py-1 text-slate-600 font-mono"
            >
              {p}
            </code>
          ))}
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          Bu değişkenler e-posta gönderilirken otomatik olarak gerçek verilerle
          değiştirilir.
        </p>
      </div>
      <div className="crm-page-actions xl:hidden"><Button onClick={openCreate} disabled={isPending} className="w-full gap-2"><Plus size={18}/>Yeni Şablon</Button></div>

      {/* ─── DÜZENLE / OLUŞTUR DİALOG ─── */}
      <Dialog open={showEditDialog} onOpenChange={open=>{if(open)setShowEditDialog(true);else closeEditor();}}>
        <DialogContent className="crm-template-editor sm:max-w-4xl max-h-[85vh] overflow-hidden flex flex-col rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Mail size={20} className="text-primary" />
              {editingTemplate ? "Şablonu Düzenle" : "Yeni Şablon Oluştur"}
            </DialogTitle>
            <DialogDescription>
              {editingTemplate
                ? "Şablon içeriğini güncelleyin. Değişkenler otomatik doldurulacaktır."
                : "Yeni bir e-posta şablonu oluşturun. Önizleme alanında sonucu görebilirsiniz."}
            </DialogDescription>
          </DialogHeader>

          <div className="min-w-0 min-h-0 flex-1 overflow-y-auto overscroll-contain py-2 xl:py-4" aria-busy={isPending}>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 xl:gap-6">
              {/* Sol: Form Alanları */}
              <div className="space-y-4">
                {/* Ad */}
                <div className="space-y-2">
                  <Label htmlFor="form-name">Şablon Adı *</Label>
                  <Input
                    id="form-name"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Örn: Acentelere Tanıtım"
                    className="rounded-xl"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="form-business-category">İşletme kategorisi *</Label>
                  <ResponsiveSelect id="form-business-category" label="İşletme kategorisi" value={formCategoryId}
                    disabled={isPending||(initialCreate&&!editingTemplate)} onChange={setFormCategoryId} required
                    className="h-10 w-full border border-input bg-background rounded-xl px-3 py-2 text-sm"
                    choices={[{value:"",label:"İşletme kategorisi seçin"},...categories.map(category=>({value:category.id,label:category.name}))]}/>
                  {!categories.length && (
                    <p className="text-xs text-muted-foreground">
                      Önce <Link href="/categories" className="underline">bir işletme kategorisi</Link> oluşturun.
                    </p>
                  )}
                </div>

                {/* Konu */}
                <div className="space-y-2">
                  <Label htmlFor="form-subject">Konu (opsiyonel)</Label>
                  <Input
                    id="form-subject"
                    value={formSubject}
                    onChange={(e) => setFormSubject(e.target.value)}
                    onFocus={() => setActiveField("subject")}
                    onClick={() => setActiveField("subject")}
                    placeholder="Örn: {{companyName}} için çözüm önerimiz"
                    className="rounded-xl"
                  />
                </div>

                {/* İçerik */}
                <div className="space-y-2">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <Label htmlFor="form-content">İçerik *</Label>
                      <span className="text-[10px] text-slate-400">Metne eklemek istediğiniz değişkene tıklayın:</span>
                    </div>
                    <div className="flex flex-wrap gap-1 bg-slate-50 border p-2 rounded-xl">
                      <button
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => insertPlaceholder("Merhaba {{companyName}} Ekibi,\n\n", "content")}
                        className="text-[11px] font-semibold bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 transition-all rounded-lg px-2.5 py-1 flex items-center gap-1 cursor-pointer"
                        title="Şirket adını kullanarak karşılama satırı ekler"
                      >
                        👋 Karşılama (Şirket Ekibi)
                      </button>
                      <button
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => insertPlaceholder("{{companyName}}")}
                        className="text-[11px] bg-white hover:bg-primary/10 hover:text-primary border hover:border-primary/30 transition-all rounded-lg px-2 py-1 text-slate-600 font-medium cursor-pointer"
                      >
                        🏢 Şirket Adı
                      </button>
                      <button
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => insertPlaceholder("{{authorizedPerson}}")}
                        className="text-[11px] bg-white hover:bg-primary/10 hover:text-primary border hover:border-primary/30 transition-all rounded-lg px-2 py-1 text-slate-600 font-medium cursor-pointer"
                      >
                        👤 Yetkili Kişi
                      </button>
                      <button
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => insertPlaceholder("{{documentNo}}")}
                        className="text-[11px] bg-white hover:bg-primary/10 hover:text-primary border hover:border-primary/30 transition-all rounded-lg px-2 py-1 text-slate-600 font-medium cursor-pointer"
                      >
                        📄 TÜRSAB No
                      </button>
                      <button
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => insertPlaceholder("{{sectorNames}}")}
                        className="text-[11px] bg-white hover:bg-primary/10 hover:text-primary border hover:border-primary/30 transition-all rounded-lg px-2 py-1 text-slate-600 font-medium cursor-pointer"
                      >
                        💼 Sektörler
                      </button>
                      <button
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => insertPlaceholder("{{currentDate}}")}
                        className="text-[11px] bg-white hover:bg-primary/10 hover:text-primary border hover:border-primary/30 transition-all rounded-lg px-2 py-1 text-slate-600 font-medium cursor-pointer"
                      >
                        📅 Tarih
                      </button>
                      <button
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => insertPlaceholder("{{unsubscribeUrl}}")}
                        className="text-[11px] bg-white hover:bg-primary/10 hover:text-primary border hover:border-primary/30 transition-all rounded-lg px-2 py-1 text-slate-600 font-medium cursor-pointer"
                      >
                        🔕 Ayrılma Linki
                      </button>
                    </div>
                  </div>
                  <Textarea
                    id="form-content"
                    ref={textareaRef}
                    value={formContent}
                    onChange={(e) => setFormContent(e.target.value)}
                    onFocus={() => setActiveField("content")}
                    onClick={() => setActiveField("content")}
                  className="rounded-xl min-h-[180px] xl:min-h-[220px] font-mono text-sm leading-relaxed"
                    placeholder="Merhaba {{companyName}} Ekibi,&#10;&#10;Şablon içeriğinizi buraya yazın..."
                  />
                </div>

                {/* Varsayılan Checkbox */}
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="isDefault"
                    checked={formIsDefault}
                    onCheckedChange={(checked) =>
                      setFormIsDefault(checked === true)
                    }
                  />
                  <Label htmlFor="isDefault" className="text-sm cursor-pointer">
                    Varsayılan şablon olarak işaretle
                  </Label>
                </div>
              </div>

              {/* Sağ: Önizleme Paneli */}
              <div className="min-w-0 space-y-3">
                <div className="flex items-center gap-2">
                  <Eye size={16} className="text-muted-foreground" />
                  <Label className="text-sm font-semibold">
                    Canlı Önizleme
                  </Label>
                </div>
                <div className="bg-slate-50 border rounded-xl p-4">
                  {formSubject && (
                    <p className="text-xs text-muted-foreground mb-3">
                      Konu:{" "}
                      <strong>{parseTemplate(formSubject)}</strong>
                    </p>
                  )}
                  {/<[a-z/][\s\S]*>/i.test(previewContent) ? (
                    <iframe
                      title="E-posta şablonu önizlemesi"
                      sandbox=""
                      referrerPolicy="no-referrer"
                      className="w-full h-[250px] rounded-lg border bg-white"
                      srcDoc={`<!doctype html><html lang="tr"><head><meta charset="utf-8">
                        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
                        <style>body { margin: 16px; font: 14px/1.6 system-ui, sans-serif; overflow-wrap: anywhere; } img { max-width: 100%; } a { pointer-events: none; }</style>
                        </head><body>${previewContent}</body></html>`}
                    />
                  ) : (
                    <div className="whitespace-pre-wrap break-words bg-white border rounded-lg p-4 text-sm leading-relaxed min-h-[200px] max-h-[350px] overflow-y-auto">
                      {previewContent || <span className="text-slate-400 italic">İçerik yazdıkça önizleme burada görünecek...</span>}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-widest">
                      Örnek Veriler (Metne eklemek için tıkla):
                    </span>
                    {Object.entries(SAMPLE_DATA).map(([key, val]) => (
                      <button
                        key={key}
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => insertPlaceholder(`{{${key}}}`)}
                        className="text-[10px] bg-white hover:bg-primary/[0.04] hover:text-primary border hover:border-primary/30 rounded px-1.5 py-0.5 text-slate-500 font-medium cursor-pointer transition-all active:scale-95 flex items-center"
                        title={`Metne {{${key}}} eklemek için tıklayın`}
                      >
                        {key}: {val}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="border-t pt-4">
            <Button
              variant="outline"
              onClick={closeEditor}
              disabled={isPending}
              className="rounded-xl"
            >
              İptal
            </Button>
            <Button
              onClick={handleSave}
              disabled={isPending || !formName.trim() || !formContent.trim() || !categoryNames.has(formCategoryId)}
              className="gap-2 rounded-xl"
            >
              {isPending ? (
                <RefreshCw className="animate-spin" size={16} />
              ) : (
                <Pencil size={16} />
              )}
              {isPending
                ? "Kaydediliyor..."
                : editingTemplate
                ? "Güncelle"
                : "Oluştur"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── SİL DİALOG ─── */}
      <Dialog open={showDeleteDialog} onOpenChange={open=>{if(!actionLock.current)setShowDeleteDialog(open);}}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <AlertTriangle size={20} /> Şablonu Sil
            </DialogTitle>
            <DialogDescription>
              &quot;{editingTemplate?.name}&quot; şablonunu silmek istediğinize
              emin misiniz? Bu işlem geri alınamaz.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowDeleteDialog(false)}
              disabled={isPending}
              className="rounded-xl"
            >
              Vazgeç
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={isPending}
              className="gap-2 rounded-xl"
            >
              {isPending ? (
                <RefreshCw className="animate-spin" size={16} />
              ) : (
                <Trash2 size={16} />
              )}
              Evet, Sil
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
