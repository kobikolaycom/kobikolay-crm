"use client";

import { useState, useEffect, type SetStateAction } from "react";
import { MailingComposer } from "@/components/mailings/MailingComposer";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { CustomDateRangePicker } from "@/components/ui/custom-date-picker";
import { CustomInteractionPicker, interactionOptions } from "@/components/ui/custom-interaction-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MoreHorizontal, Send, X, RefreshCw, AlertCircle,
  Search, ChevronLeft, ChevronRight, Users, Mail, MailX,
  Upload, FileSpreadsheet, CheckCircle2, FileText,
  Trash2, AlertTriangle, Plus, Building2, Phone,
  Pencil, Eye, ArrowUpDown, ArrowUp, ArrowDown, Clock, MapPin
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { deleteAgencyAction, bulkDeleteAgenciesAction, createAgencyAction, resetBatchImportedAgenciesAction, updateAgencyAction } from "./actions";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useDebouncedCallback } from "use-debounce";
import { businessForms, fieldHeader, formValues, missingRequiredFields, type BusinessFormType, type BusinessFormValues } from "@/lib/business-forms";
import { foldTurkish } from "@/lib/report-params";

interface AgentsTableClientProps {
  agencies: any[];
  categories: { id: string; name: string; formType: BusinessFormType }[];
  users: any[];
  btkZones: string[];
  sectors: string[];
  provinces: string[];
  districts: string[];
  mailInteractions: string[];
  canResetTestData: boolean;
  callStatuses?: string[];
  total: number;
  currentPage: number;
  pageSize: number;
  initialCampaignFilter?: string;
  initialDateFrom?: string;
  initialDateTo?: string;
  initialMailInteraction?: string;
  initialRepresentativeId?: string;
  initialCallStatusFilter?: string;
  initialBtkZone?: string;
  initialProvince?: string;
  initialDistrict?: string;
  initialSector?: string;
  initialSortBy?: string;
  initialSortOrder?: string;
  initialCategoryId: string;
}

function BusinessFormFields({ formType, prefix, values, onChange }: {
  formType: BusinessFormType;
  prefix: string;
  values: BusinessFormValues;
  onChange: (values: BusinessFormValues) => void;
}) {
  return <div className="grid grid-cols-1 gap-4 py-2 sm:grid-cols-2">
    {businessForms[formType].fields.map(field => (
      <div key={field.key} className={field.fullWidth ? "space-y-2 sm:col-span-2" : "space-y-2"}>
        <Label htmlFor={prefix + "-" + field.key}>{fieldHeader(field)}</Label>
        <Input id={prefix + "-" + field.key} type={field.inputType || "text"}
          value={values[field.key] || ""} required={field.required} placeholder={field.placeholder}
          onChange={event => onChange({ ...values, [field.key]: event.target.value })}
          className="rounded-xl" />
      </div>
    ))}
  </div>;
}

function statusBadge(status: string) {
  const map: Record<string, { label: string; cls: string }> = {
    ACTIVE:   { label: "Aktif", cls: "bg-emerald-100 text-emerald-700 border-emerald-200" },
    PASSIVE:  { label: "Pasif", cls: "bg-slate-100 text-slate-600 border-slate-200" },
    LEAD:     { label: "Lead", cls: "bg-blue-100 text-blue-700 border-blue-200" },
    BLOCKED:  { label: "Engelli", cls: "bg-red-100 text-red-700 border-red-200" },
    REJECTED: { label: "Reddedildi", cls: "bg-orange-100 text-orange-700 border-orange-200" },
  };
  const v = map[status] || { label: status, cls: "bg-muted text-muted-foreground" };
  return <Badge variant="outline" className={`text-[10px] font-semibold ${v.cls}`}>{v.label}</Badge>;
}

const callStatusStyles: Record<string, { label: string; cls: string }> = {
    REACHED:      { label: "Ulaşıldı", cls: "bg-emerald-100 text-emerald-700 border-emerald-200" },
    NO_ANSWER:    { label: "Cevap Yok", cls: "bg-amber-100 text-amber-700 border-amber-200" },
    BUSY:         { label: "Meşgul", cls: "bg-orange-100 text-orange-700 border-orange-200" },
    WRONG_NUMBER: { label: "Yanlış Numara", cls: "bg-red-100 text-red-700 border-red-200" },
    GOOD:         { label: "İyi", cls: "bg-emerald-50 text-emerald-700" },
    BAD:          { label: "Olumsuz", cls: "bg-red-50 text-red-700" },
    NORMAL:       { label: "Tekrar aranacak", cls: "bg-blue-100 text-blue-700 border-blue-200" },
};
function callStatusLabel(status: string) {
  if (status === "none") return "Hiç Aranmadı";
  return callStatusStyles[status]?.label || "Sonuç kaydedilmedi";
}
function engagementBadge(engagement: string, isUnsubscribed: boolean, lastMail?: { openedAt?: string; clickedAt?: string }) {
  const option = interactionOptions.find(opt => opt.id === engagement);
  const date = engagement === "clicked" ? lastMail?.clickedAt : engagement === "opened" ? lastMail?.openedAt : null;
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <Badge variant="outline" className="text-[10px]">{option?.label || "—"}</Badge>
      {isUnsubscribed && <Badge variant="outline" className="text-[10px]">Abonelikten Ayrıldı</Badge>}
      {date && <span className="text-[9px] text-muted-foreground">{new Date(date).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</span>}
    </span>
  );
}
function callStatusBadge(status: string) {
  const v = callStatusStyles[status] || { label: callStatusLabel(status), cls: "bg-muted text-muted-foreground" };
  return <Badge variant="outline" className={`text-[10px] font-semibold ${v.cls}`}>{v.label}</Badge>;
}

export function AgentsTableClient({ agencies, categories, users, btkZones, sectors, provinces, districts, mailInteractions, canResetTestData, callStatuses = ["none", ...Object.keys(callStatusStyles)], total, currentPage, pageSize, initialCampaignFilter = "all", initialDateFrom = "", initialDateTo = "", initialMailInteraction = "all", initialRepresentativeId = "", initialCallStatusFilter = "all", initialBtkZone = "all", initialProvince = "all", initialDistrict = "all", initialSector = "", initialSortBy = "", initialSortOrder = "", initialCategoryId }: AgentsTableClientProps) {
  const { data: session } = useSession();
  const user = session?.user;
  const canExport = user && user.isActive !== false && (
    user.role === "Super Admin" || user.permissions?.includes("*") || user.permissions?.includes("agents:export")
  );
  const canDelete = user?.role === "Super Admin" && user.isActive !== false;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // A change of filters must not carry mailing recipients from the old result
  // set. Pagination and sorting within the same result set keep selection.
  const scopeParams = new URLSearchParams(searchParams.toString());
  for (const key of ["page", "sortBy", "sortOrder", "mailing"]) scopeParams.delete(key);
  scopeParams.sort();
  const selectionScope = scopeParams.toString();
  const [selection, setSelection] = useState({ scope: selectionScope, ids: [] as string[] });
  const selectedIds = selection.scope === selectionScope ? selection.ids : [];
  const setSelectedIds = (next: SetStateAction<string[]>) => setSelection(previous => ({
    scope: selectionScope,
    ids: typeof next === "function" ? next(previous.scope === selectionScope ? previous.ids : []) : next,
  }));
  const [isModalOpen, setIsModalOpen] = useState(false);
  useEffect(() => {
    if (selection.scope !== selectionScope) {
      setSelection({ scope: selectionScope, ids: [] });
      setIsModalOpen(false);
    }
  }, [selection.scope, selectionScope]);
  const [searchTerm, setSearchTerm] = useState(searchParams.get("search") || "");
  const applySearch = useDebouncedCallback((value: string) => {
    const current = new URL(window.location.href);
    if (current.pathname !== pathname || current.searchParams.get("categoryId") !== initialCategoryId) return;
    if (value) current.searchParams.set("search", value);
    else current.searchParams.delete("search");
    current.searchParams.delete("page");
    router.replace(`${pathname}?${current.searchParams}`);
  }, 400);
  // Cancel pending input before a sidebar link or browser history changes the category.
  useEffect(() => {
    function cancelOnNavigation(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest("a[href]");
      if (link) applySearch.cancel();
    }
    const cancelSearch = () => applySearch.cancel();
    document.addEventListener("click", cancelOnNavigation, true);
    window.addEventListener("popstate", cancelSearch);
    return () => {
      applySearch.cancel();
      document.removeEventListener("click", cancelOnNavigation, true);
      window.removeEventListener("popstate", cancelSearch);
    };
  }, [applySearch]);
  const appliedSearch = searchParams.get("search") || "";
  useEffect(() => { setSearchTerm(appliedSearch); }, [appliedSearch]);
  const exportParams = new URLSearchParams(searchParams.toString());
  exportParams.set("categoryId", initialCategoryId);
  exportParams.delete("page");

  // Excel Import State
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [importCategoryId, setImportCategoryId] = useState("");
  const importCategory = categories.find(category => category.id === importCategoryId);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importError, setImportError] = useState("");
  const [importing, setImporting] = useState(false);
  const [importPercent, setImportPercent] = useState(0);
  const [importProcessed, setImportProcessed] = useState(0);
  const [importTotal, setImportTotal] = useState(0);
  const [importCreatedLive, setImportCreatedLive] = useState(0);
  const [importSkippedLive, setImportSkippedLive] = useState(0);
  const [importResult, setImportResult] = useState<{ created: number; skipped: number; examplesSkipped: number; total: number; errors: string[] } | null>(null);

  // Reset Batch Upload State
  const [showResetConfirmDialog, setShowResetConfirmDialog] = useState(false);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[] | null>(null);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Delete Agency State
  const [showDeleteAgencyDialog, setShowDeleteAgencyDialog] = useState(false);
  const [deletingAgency, setDeletingAgency] = useState<any>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Create Agency State
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newValues, setNewValues] = useState<BusinessFormValues>({});
  const newCategory = categories.find(category => category.id === initialCategoryId);
  const shortForm = newCategory?.formType === "SHORT";
  const selectedSector = sectors.find(sector => foldTurkish(sector) === foldTurkish(initialSector)) || initialSector;
  const canCreate = !!newCategory && !missingRequiredFields(newCategory.formType, newValues).length;

  // Edit Agency State
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingAgency, setEditingAgency] = useState<any>(null);
  const [editValues, setEditValues] = useState<BusinessFormValues>({});
  const [editCategoryId, setEditCategoryId] = useState<string>("");
  const editCategory = categories.find(category => category.id === editCategoryId);
  const canEdit = !!editCategory && !missingRequiredFields(editCategory.formType, editValues).length;

  const openEditDialog = (agency: any) => {
    setEditingAgency(agency);
    const contact = agency.contacts?.[0];
    setEditValues({
      companyName: agency.companyName || "",
      documentNo: agency.documentNo || "",
      authorizedPerson: agency.authorizedPerson || "",
      website: agency.website || "",
      btkZone: agency.btkZone || "",
      sector: agency.sector || "",
      phone: contact?.phone || "",
      email: contact?.email || "",
      address: contact?.address || "",
      province: contact?.province || "",
      district: contact?.district || "",
    });
    
    const catId = agency.categoryId || "none";
    setEditCategoryId(catId);
    
    setShowEditDialog(true);
  };

  const handleUpdateAgency = async () => {
    if (!editingAgency || !editCategory) return;
    if (!canEdit) {
      toast.error("Zorunlu alanlar: " + missingRequiredFields(editCategory.formType, editValues).join(", "));
      return;
    }
    setIsEditing(true);
    try {
      await updateAgencyAction(editingAgency.id, {
        ...formValues(editCategory.formType, editValues),
        categoryId: editCategoryId,
      });
      toast.success(`"${editValues.companyName?.trim()}" başarıyla güncellendi`);
      setShowEditDialog(false);
      setEditingAgency(null);
      router.refresh();
    } catch (err: any) {
      toast.error(err.message || "İşletme güncellenemedi");
    } finally {
      setIsEditing(false);
    }
  };

  // Toggle selection
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectableIds = agencies.filter(a => !a.isUnsubscribed).map(a => a.id as string);
  const allPageSelected = selectableIds.length > 0 && selectableIds.every(id => selectedIds.includes(id));
  const toggleAll = () => {
    setSelectedIds(previous => allPageSelected
      ? previous.filter(id => !selectableIds.includes(id))
      : [...new Set([...previous, ...selectableIds])]);
  };

  // Pagination
  const totalPages = Math.ceil(total / pageSize);
  const goToPage = (page: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(page));
    router.push(`${pathname}?${params.toString()}`);
  };

  // Sort by column
  const toggleSort = (column: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("page");
    if (initialSortBy === column && initialSortOrder === "asc") {
      params.set("sortBy", column);
      params.set("sortOrder", "desc");
    } else if (initialSortBy === column && initialSortOrder === "desc") {
      params.delete("sortBy");
      params.delete("sortOrder");
    } else {
      params.set("sortBy", column);
      params.set("sortOrder", "asc");
    }

    router.push(`${pathname}?${params.toString()}`);
  };

  // Excel Import
  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!importCategory) return;
    const file = e.target.files?.[0];
    if (file) {
      const validTypes = ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel"];
      if (!validTypes.includes(file.type) && !file.name.endsWith(".xlsx") && !file.name.endsWith(".xls")) {
        toast.error("Sadece Excel dosyası (.xlsx, .xls) yüklenebilir");
        return;
      }
      setImportFile(file);
      setImportResult(null);
      setImportError("");
      setImportPercent(0);
    }
  };

  const handleImport = async () => {
    if (!importFile || !importCategory) return;
    setImporting(true);
    setImportResult(null);
    setImportError("");
    setImportPercent(0);
    setImportProcessed(0);
    setImportTotal(0);
    setImportCreatedLive(0);
    setImportSkippedLive(0);

    try {
      const fd = new FormData();
      fd.append("file", importFile);
      fd.append("categoryId", importCategoryId);

      const res = await fetch("/api/agencies/import", { method: "POST", body: fd });

      if (!res.ok) {
        const errData = await res.json();
        setImportError(errData.error || "İçe aktarım başarısız.");
        setImporting(false);
        return;
      }

      // Read streaming response
      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      let finished = false;
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const msg = JSON.parse(line);
              if (msg.type === "start") {
                setImportTotal(msg.total);
              } else if (msg.type === "progress") {
                setImportPercent(msg.percent);
                setImportProcessed(msg.processed);
                setImportCreatedLive(msg.created);
                setImportSkippedLive(msg.skipped);
              } else if (msg.type === "done") {
                finished = true;
                setImportResult(msg);
                const summary = `${msg.created} işletme eklendi, ${msg.skipped} satır atlandı.`;
                if (!msg.created) toast.warning("Yeni işletme eklenmedi. " + summary);
                else if (msg.skipped > msg.examplesSkipped) toast.warning(summary);
                else toast.success(summary);
              } else if (msg.type === "error") {
                finished = true;
                setImportError(msg.error);
              }
            } catch {
              // Skip malformed JSON lines
            }
          }
        }
      }
      if (!finished) setImportError("Aktarım kesildi. Eklenen kayıtları kontrol edin.");
    } catch (err) {
      setImportError("İçe aktarma sırasında hata oluştu.");
    } finally {
      setImporting(false);
    }
  };

  const resetImport = () => {
    setImportCategoryId("");
    setImportFile(null);
    setImportError("");
    setImportResult(null);
    setImportPercent(0);
    setImportProcessed(0);
    setImportTotal(0);
    setImportCreatedLive(0);
    setImportSkippedLive(0);
  };

  const showImportedCategory = () => {
    setShowImportDialog(false);
    window.location.assign(`${pathname}?${new URLSearchParams({ categoryId: importCategoryId })}`);
  };

  const closeImport = () => {
    if (importResult?.created) showImportedCategory();
    else setShowImportDialog(false);
  };

  // Reset Batch Imported Agencies
  const handleResetBatchImport = async () => {
    if (!canResetTestData) return;
    setIsResetting(true);
    try {
      const res = await resetBatchImportedAgenciesAction(initialCategoryId);
      toast.success(`${res.count} adet işlem görmemiş pasif işletme sıfırlandı.`);
      setShowResetConfirmDialog(false);
      router.refresh();
    } catch (err: any) {
      toast.error(err.message || "Sıfırlama başarısız");
    } finally {
      setIsResetting(false);
    }
  };

  // Delete Agency
  const handleDeleteAgency = async () => {
    if (!deletingAgency) return;
    setIsDeleting(true);
    try {
      const result = await deleteAgencyAction(deletingAgency.id, initialCategoryId);
      if (result.deletedCount) toast.success(`"${deletingAgency.companyName}" silindi`);
      else if (result.protectedCount) toast.warning("İşlem geçmişi veya mailing kaydı bulunan işletme silinemez.");
      else toast.info("İşletme artık bu kategoride bulunmuyor.");
      setSelectedIds(ids => ids.filter(id => id !== deletingAgency.id));
      setShowDeleteAgencyDialog(false);
      setDeletingAgency(null);
      router.refresh();
    } catch (err: any) {
      toast.error(err.message || "Silme başarısız");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleBulkDelete = async () => {
    if (!bulkDeleteIds?.length || isBulkDeleting) return;
    setIsBulkDeleting(true);
    try {
      const result = await bulkDeleteAgenciesAction(bulkDeleteIds, initialCategoryId);
      const summary = `${result.deletedCount} işletme silindi.`
        + (result.protectedCount ? ` ${result.protectedCount} işlem geçmişi veya mailing kaydı olan işletme korundu.` : "")
        + (result.missingCount ? ` ${result.missingCount} işletme bu kategoride bulunamadı.` : "");
      if (result.protectedCount || result.missingCount) toast.warning(summary);
      else toast.success(summary);
      setBulkDeleteIds(null);
      setSelectedIds([]);
      router.refresh();
    } catch {
      toast.error("Silme işlemi tamamlanamadı. Tekrar deneyin.");
    } finally {
      setIsBulkDeleting(false);
    }
  };

  // Create Agency
  const handleCreateAgency = async () => {
    if (!newCategory || !canCreate) {
      toast.error(newCategory ? "Zorunlu alanlar: " + missingRequiredFields(newCategory.formType, newValues).join(", ") : "Bir kategori seçin.");
      return;
    }
    setIsCreating(true);
    try {
      await createAgencyAction({
        ...formValues(newCategory.formType, newValues),
        categoryId: initialCategoryId,
      });
      toast.success(`"${newValues.companyName?.trim()}" başarıyla eklendi`);
      setShowCreateDialog(false);
      resetCreateForm();
      router.refresh();
    } catch (err: any) {
      toast.error(err.message || "İşletme eklenemedi");
    } finally {
      setIsCreating(false);
    }
  };

  const resetCreateForm = () => {
    setNewValues({});
  };

  return (
    <>
      {/* Search Bar & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
          <Input
            placeholder={shortForm ? "İşletme ara (isim)..." : "İşletme ara (isim, belge no)..."}
            className="pl-9 rounded-xl"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              applySearch(e.target.value);
            }}
          />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" asChild><Link href="/offers">Mailing geçmişi</Link></Button>
          <Button
            variant="outline"
            onClick={() => { resetCreateForm(); setShowCreateDialog(true); }}
            className="gap-1.5 rounded-xl text-xs sm:text-sm"
          >
            <Plus size={16} /> <span className="hidden sm:inline">Yeni İşletme</span><span className="sm:hidden">Yeni</span>
          </Button>
          <Button
            variant="outline"
            onClick={() => { resetImport(); setShowImportDialog(true); }}
            className="gap-1.5 rounded-xl text-xs sm:text-sm"
          >
            <FileSpreadsheet size={16} /> <span className="hidden sm:inline">Excel Yükle</span><span className="sm:hidden">Yükle</span>
          </Button>
          {canExport && (
            <Button asChild variant="outline" className="gap-1.5 rounded-xl text-xs sm:text-sm">
              <a href={`/api/agencies/export?${exportParams}`}>
                <FileSpreadsheet size={16} /> Excel İndir
              </a>
            </Button>
          )}
          {canResetTestData && <Button
            variant="outline"
            onClick={() => setShowResetConfirmDialog(true)}
            className="gap-1.5 rounded-xl text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 font-bold text-xs sm:text-sm"
          >
            <RefreshCw size={16} /> <span className="hidden sm:inline">Test Verisini Sıfırla</span><span className="sm:hidden">Sıfırla</span>
          </Button>}
          {selectedIds.length > 0 && (
            
            <>
              {canDelete && <Button
                variant="destructive"
                onClick={() => setBulkDeleteIds([...selectedIds])}
                className="gap-1.5 rounded-xl text-xs sm:text-sm"
              >
                <Trash2 size={16} />
                <span>Seçilenleri Sil</span>
              </Button>}
              <Button
                onClick={() => setIsModalOpen(true)}
                className="gap-1.5 rounded-xl text-xs sm:text-sm"
              >
                <Send size={16} />
                {selectedIds.length} <span className="hidden sm:inline">İşletmeye Tanıtım Gönder</span><span className="sm:hidden">Gönder</span>
              </Button>
            </>

          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <CustomDateRangePicker
          initialFilter={initialCampaignFilter}
          initialDateFrom={initialDateFrom}
          initialDateTo={initialDateTo}
          onApply={(filter, from, to) => {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("page");
            if (filter === "all") {
              params.delete("campaignFilter");
            } else {
              params.set("campaignFilter", filter);
            }
            if (from) params.set("dateFrom", from); else params.delete("dateFrom");
            if (to) params.set("dateTo", to); else params.delete("dateTo");
            router.push(`${pathname}?${params.toString()}`);
          }}
          onClear={() => {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("campaignFilter");
            params.delete("dateFrom");
            params.delete("dateTo");
            params.delete("page");
            router.push(`${pathname}?${params.toString()}`);
          }}
        />

        <CustomInteractionPicker
          available={mailInteractions}
          initialFilter={initialMailInteraction}
          onApply={(filter) => {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("page");
            if (filter === "all") {
              params.delete("mailInteraction");
            } else {
              params.set("mailInteraction", filter);
            }
            router.push(`${pathname}?${params.toString()}`);
          }}
        />

        {/* Sector (Kategori) filter */}
        <Select
          value={initialCategoryId}
          onValueChange={(value) => {
            applySearch.cancel();
            setSearchTerm("");
            setSelectedIds([]);
            router.push(`${pathname}?${new URLSearchParams({ categoryId: value })}`);
          }}
        >
          <SelectTrigger aria-label="Kategori" className="w-[180px] rounded-xl text-xs h-9">
            <div className="flex items-center gap-1.5">
              <Building2 size={14} className="text-muted-foreground shrink-0" />
              <SelectValue placeholder="Kategori" />
            </div>
          </SelectTrigger>
          <SelectContent>
            {categories.map((sec: any) => (
              <SelectItem key={sec.id} value={sec.id}>
                {sec.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {shortForm && <Select
          value={selectedSector ? "sector:" + selectedSector : "all"}
          onValueChange={value => {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("page");
            if (value === "all") params.delete("sector");
            else params.set("sector", value.slice("sector:".length));
            setSelectedIds([]);
            setIsModalOpen(false);
            router.push(`${pathname}?${params}`);
          }}
        >
          <SelectTrigger aria-label="Sektör" className="w-[180px] rounded-xl text-xs h-9">
            <SelectValue placeholder="Sektör" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tüm Sektörler</SelectItem>
            {sectors.map(sector => <SelectItem key={sector} value={"sector:" + sector}>{sector}</SelectItem>)}
            {selectedSector && !sectors.includes(selectedSector) && <SelectItem value={"sector:" + selectedSector}>{selectedSector}</SelectItem>}
          </SelectContent>
        </Select>}

        {/* Representative filter */}
        <Select
          value={initialRepresentativeId || "all"}
          onValueChange={(value) => {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("page");
            if (value === "all") {
              params.delete("representativeId");
            } else {
              params.set("representativeId", value);
            }
            router.push(`${pathname}?${params.toString()}`);
          }}
        >
          <SelectTrigger aria-label="Temsilci" className="w-[180px] rounded-xl text-xs h-9">
            <div className="flex items-center gap-1.5">
              <Users size={14} className="text-muted-foreground shrink-0" />
              <SelectValue placeholder="Temsilci" />
            </div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tüm Temsilciler</SelectItem>
            <SelectItem value="unassigned">Atanmamış</SelectItem>
            {users.map((user: any) => (
              <SelectItem key={user.id} value={user.id}>
                {user.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Call status filter */}
        <Select
          value={initialCallStatusFilter || "all"}
          onValueChange={(value) => {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("page");
            if (value === "all") {
              params.delete("callStatusFilter");
            } else {
              params.set("callStatusFilter", value);
            }
            router.push(`${pathname}?${params.toString()}`);
          }}
        >
          <SelectTrigger aria-label="Son arama" className="w-[180px] rounded-xl text-xs h-9">
            <div className="flex items-center gap-1.5">
              <Phone size={14} className="text-muted-foreground shrink-0" />
              <SelectValue placeholder="Arama Durumu" />
            </div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tüm Arama Durumları</SelectItem>
            {callStatuses.map(status => <SelectItem key={status} value={status}>{callStatusLabel(status)}</SelectItem>)}
          </SelectContent>
        </Select>

        {/* BTK Zone filter */}
        <Select
          value={initialBtkZone || "all"}
          onValueChange={(value) => {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("page");
            params.delete("province");
            params.delete("district");
            if (value === "all") {
              params.delete("btkZone");
            } else {
              params.set("btkZone", value);
            }
            router.push(`${pathname}?${params.toString()}`);
          }}
        >
          <SelectTrigger aria-label="BTK bölgesi" className="w-[180px] rounded-xl text-xs h-9">
            <div className="flex items-center gap-1.5">
              <MapPin size={14} className="text-muted-foreground shrink-0" />
              <SelectValue placeholder="BTK Bölgesi" />
            </div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tüm BTK Bölgeleri</SelectItem>
            {btkZones.map((zone) => (
              <SelectItem key={zone} value={zone}>
                {zone}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Province (İl) filter */}
        <Select
          value={initialProvince || "all"}
          onValueChange={(value) => {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("page");
            if (value === "all") {
              params.delete("province");
              params.delete("district");
            } else {
              params.set("province", value);
              params.delete("district");
            }
            router.push(`${pathname}?${params.toString()}`);
          }}
        >
          <SelectTrigger aria-label="İl" className="w-[160px] rounded-xl text-xs h-9">
            <div className="flex items-center gap-1.5">
              <MapPin size={14} className="text-muted-foreground shrink-0" />
              <SelectValue placeholder="İl" />
            </div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tüm İller</SelectItem>
            {provinces.map((prov) => (
              <SelectItem key={prov} value={prov}>
                {prov}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* District (İlçe) filter — only shown when a province is selected */}
        {initialProvince && initialProvince !== "all" && (
          <Select
            value={initialDistrict || "all"}
            onValueChange={(value) => {
              const params = new URLSearchParams(searchParams.toString());
              params.delete("page");
              if (value === "all") {
                params.delete("district");
              } else {
                params.set("district", value);
              }
              router.push(`${pathname}?${params.toString()}`);
            }}
          >
            <SelectTrigger aria-label="İlçe" className="w-[160px] rounded-xl text-xs h-9">
              <div className="flex items-center gap-1.5">
                <MapPin size={14} className="text-muted-foreground shrink-0" />
                <SelectValue placeholder="İlçe" />
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tüm İlçeler</SelectItem>
              {districts.map((dist) => (
                <SelectItem key={dist} value={dist}>
                  {dist}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      <p role="status" className="mb-3 text-sm text-muted-foreground">{total.toLocaleString("tr-TR")} kayıt</p>

      {/* Mobile Pagination & Sort Bar */}
      <div className="md:hidden mb-3">
        {totalPages > 1 && (() => {
          const pages: (number | "...")[] = [];
          const showAround = 1;
          for (let i = 1; i <= totalPages; i++) {
            if (i <= 2 || i > totalPages - 2 || (i >= currentPage - showAround && i <= currentPage + showAround)) {
              pages.push(i);
            } else if (pages[pages.length - 1] !== "...") {
              pages.push("...");
            }
          }
          const buildPageUrl = (page: number) => {
            const params = new URLSearchParams(searchParams.toString());
            params.set("page", String(page));
            return `${pathname}?${params.toString()}`;
          };
          return (
            <div className="bg-white rounded-2xl border shadow-sm p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-muted-foreground">
                  <strong>{total.toLocaleString()}</strong> işletme · Sayfa {currentPage}/{totalPages}
                </span>
                {!shortForm && <button
                  onClick={() => toggleSort("documentNo")}
                  className="flex items-center gap-1 text-xs font-medium text-slate-600 px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors"
                >
                  {initialSortBy === "documentNo" ? (
                    initialSortOrder === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
                  ) : <ArrowUpDown size={12} />}
                  Belge No
                </button>}
              </div>
              <div className="flex items-center gap-1 overflow-x-auto pb-1">
                <Link
                  href={currentPage > 1 ? buildPageUrl(currentPage - 1) : "#"}
                  className={`inline-flex items-center justify-center rounded-lg h-9 w-9 border text-sm transition-colors shrink-0 ${
                    currentPage <= 1 ? "pointer-events-none opacity-40 border-slate-200" : "hover:bg-primary hover:text-white hover:border-primary border-slate-200 active:scale-95"
                  }`}
                >
                  <ChevronLeft size={16} />
                </Link>
                {pages.map((p, i) =>
                  p === "..." ? (
                    <span key={`dots-${i}`} className="px-1 text-muted-foreground select-none text-xs">…</span>
                  ) : (
                    <Link
                      key={p}
                      href={buildPageUrl(p)}
                      className={`inline-flex items-center justify-center rounded-lg h-9 min-w-[36px] px-2 text-xs font-medium border transition-all active:scale-95 shrink-0 ${
                        p === currentPage
                          ? "bg-primary text-white border-primary pointer-events-none shadow-sm"
                          : "border-slate-200 text-slate-700 hover:bg-primary hover:text-white hover:border-primary"
                      }`}
                    >
                      {p}
                    </Link>
                  )
                )}
                <Link
                  href={currentPage < totalPages ? buildPageUrl(currentPage + 1) : "#"}
                  className={`inline-flex items-center justify-center rounded-lg h-9 w-9 border text-sm transition-colors shrink-0 ${
                    currentPage >= totalPages ? "pointer-events-none opacity-40 border-slate-200" : "hover:bg-primary hover:text-white hover:border-primary border-slate-200 active:scale-95"
                  }`}
                >
                  <ChevronRight size={16} />
                </Link>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Mobile Card View */}
      <div className="md:hidden space-y-3 mb-4">
        {agencies.length === 0 ? (
          <div className="text-center py-16 bg-white rounded-2xl border">
            <Users size={32} className="mx-auto text-muted-foreground/30 mb-3" />
            <p className="text-muted-foreground">Bu filtrede kayıt bulunamadı</p>
          </div>
        ) : (
          agencies.map((agency) => {
            const lastMail = agency.mailLogs?.[0];

            return (
              <div key={agency.id} className="bg-white rounded-2xl border shadow-sm p-4">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-start gap-3 min-w-0">
                    <Checkbox
                      checked={selectedIds.includes(agency.id)}
                      onCheckedChange={() => toggleSelect(agency.id)}
                      disabled={agency.isUnsubscribed}
                      className="mt-1"
                    />
                    <div className="min-w-0">
                      <Link href={`/agents/${agency.id}`} className="font-bold text-sm text-slate-900 hover:text-primary transition-colors block truncate">
                        {agency.companyName}
                      </Link>
                      <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                        {shortForm ? agency.sector || "Sektör belirtilmemiş" : agency.documentNo}
                        {agency.contacts?.[0]?.province && (
                          <span className="ml-1.5 font-sans text-slate-500">📍 {agency.contacts[0].province}</span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                    {statusBadge(agency.status)}
                    {agency.isUnsubscribed && (
                      <Badge variant="outline" className="text-[9px] font-semibold bg-red-50 text-red-600 border-red-200 gap-0.5">
                        <MailX size={9} /> Ayrıldı
                      </Badge>
                    )}
                  </div>
                </div>
                {agency.authorizedPerson && (
                  <p className="text-xs text-slate-500 mb-2">👤 {agency.authorizedPerson}</p>
                )}
                <div className="flex flex-wrap gap-1 mb-3">
                  {agency.category ? <Badge variant="secondary" className="text-[10px] bg-indigo-50 text-indigo-700 hover:bg-indigo-100">{agency.category.name}</Badge> : <span className="text-slate-400 text-xs">—</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2 mb-3 text-[10px] text-slate-500">
                  {agency.activities?.[0]?.createdAt && (
                    <span className="flex items-center gap-1">
                      <Phone size={10} className="text-blue-500" />
                      {new Date(agency.activities[0].createdAt).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "short" })}
                    </span>
                  )}
                  {callStatusBadge(agency.activities?.[0] ? agency.activities[0].callStatus || "unknown" : "none")}
                  {agency.representative && (
                    <span className="flex items-center gap-1">👤 {agency.representative.name}</span>
                  )}
                </div>
                <div className="flex items-center justify-between border-t pt-3">
                  <div className="flex flex-wrap gap-1.5">
                    {lastMail?.status === "SENT" && (
                      <Badge variant="outline" className="text-[9px] font-bold bg-emerald-50 text-emerald-700 border-emerald-200 gap-1">
                        <CheckCircle2 size={9} /> Gönderildi
                      </Badge>
                    )}
                    {engagementBadge(agency.mailInteraction, agency.isUnsubscribed, lastMail)}
                  </div>
                  <div className="flex items-center gap-1">
                    <Link href={`/agents/${agency.id}`}>
                      <Button variant="ghost" size="icon" className="h-10 w-10 rounded-lg text-slate-500 hover:text-primary"><Eye size={16} /></Button>
                    </Link>
                    <Button variant="ghost" size="icon" className="h-10 w-10 rounded-lg text-slate-500 hover:text-amber-600" onClick={() => openEditDialog(agency)}><Pencil size={16} /></Button>
                    <Button variant="ghost" size="icon" className="h-10 w-10 rounded-lg text-slate-500 hover:text-red-600" onClick={() => { setDeletingAgency(agency); setShowDeleteAgencyDialog(true); }}><Trash2 size={16} /></Button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-white rounded-2xl border shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-slate-50/50">
                <th className="text-left px-4 py-3 w-10">
                  <Checkbox
                    aria-label="Bu sayfadaki işletmeleri seç"
                    checked={allPageSelected}
                    onCheckedChange={toggleAll}
                  />
                </th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Şirket Adı</th>
                {shortForm ? <th className="text-left px-4 py-3 font-semibold text-slate-600">Sektör</th> : <th
                  className="text-left px-4 py-3 font-semibold text-slate-600 cursor-pointer select-none hover:text-primary transition-colors group"
                  onClick={() => toggleSort("documentNo")}
                  title="Belge No'ya göre sırala"
                >
                  <span className="inline-flex items-center gap-1">
                    Belge No
                    {initialSortBy === "documentNo" ? (
                      initialSortOrder === "asc" ? (
                        <ArrowUp size={14} className="text-primary" />
                      ) : (
                        <ArrowDown size={14} className="text-primary" />
                      )
                    ) : (
                      <ArrowUpDown size={14} className="text-slate-300 group-hover:text-slate-500 transition-colors" />
                    )}
                  </span>
                </th>}
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Yetkili</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Kategoriler</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Durum</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Son Mail</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Etkileşim</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Temsilci</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Son İşlem</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Son Arama</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Arama Detayı</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Şehir</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">İletişim</th>
                <th className="text-right px-4 py-3 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {agencies.length === 0 ? (
                <tr>
                  <td colSpan={15} className="text-center py-20">
                    <Users size={32} className="mx-auto text-muted-foreground/30 mb-3" />
                    <p className="text-muted-foreground">Bu filtrede kayıt bulunamadı</p>
                  </td>
                </tr>
              ) : (
                agencies.map((agency) => {
                  const lastMail = agency.mailLogs?.[0];

                  return (
                  <tr key={agency.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-4 py-3">
                      <Checkbox
                        checked={selectedIds.includes(agency.id)}
                        onCheckedChange={() => toggleSelect(agency.id)}
                        disabled={agency.isUnsubscribed}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/agents/${agency.id}`}
                        className="font-medium text-slate-900 hover:text-primary transition-colors"
                      >
                        {agency.companyName}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground font-mono text-xs">
                      {shortForm ? agency.sector || "—" : agency.documentNo}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {agency.authorizedPerson || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1 flex-wrap">
                        {agency.category ? <Badge variant="secondary" className="text-[10px] bg-indigo-50 text-indigo-700 hover:bg-indigo-100">{agency.category.name}</Badge> : <span className="text-slate-400 text-xs">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {statusBadge(agency.status)}
                        {agency.isUnsubscribed && (
                          <Badge variant="outline" className="text-[10px] font-semibold bg-red-50 text-red-600 border-red-200 gap-1 shrink-0">
                            <MailX size={9} /> Ayrıldı
                          </Badge>
                        )}
                      </div>
                    </td>
                    {/* Son Mail */}
                    <td className="px-4 py-3">
                      {lastMail ? (
                        <div className="flex flex-col gap-0.5">
                          {lastMail.status === "SENT" ? (
                            <Badge variant="outline" className="text-[9px] font-bold bg-emerald-50 text-emerald-700 border-emerald-200 gap-1">
                              <CheckCircle2 size={9} /> Gönderildi
                            </Badge>
                          ) : lastMail.status === "FAILED" ? (
                            <Badge variant="outline" className="text-[9px] font-bold bg-red-50 text-red-700 border-red-200 gap-1">
                              <AlertCircle size={9} /> Başarısız
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[9px] font-bold bg-amber-50 text-amber-700 border-amber-200">
                              Bekliyor
                            </Badge>
                          )}
                          {lastMail.sentAt && (
                            <span className="text-[9px] text-slate-400">
                              {new Date(lastMail.sentAt).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-300">—</span>
                      )}
                    </td>
                    {/* Son e-postanın etkileşimi */}
                    <td className="px-4 py-3">{engagementBadge(agency.mailInteraction, agency.isUnsubscribed, lastMail)}</td>
                    {/* Temsilci */}
                    <td className="px-4 py-3">
                      {agency.representative?.name ? (
                        <span className="text-[10px] text-indigo-600 font-semibold flex items-center gap-1">
                          👤 {agency.representative.name}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-300">Atanmamış</span>
                      )}
                    </td>
                    {/* Son İşlem */}
                    <td className="px-4 py-3">
                      {agency.lastInteractionAt ? (
                        <span className="text-[10px] text-slate-600 flex items-center gap-1">
                          <Clock size={11} />
                          {new Date(agency.lastInteractionAt).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "short", year: "numeric" })}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-300">—</span>
                      )}
                    </td>
                    {/* Son Arama */}
                    <td className="px-4 py-3">
                      {agency.activities?.[0]?.createdAt ? (
                        <span className="text-[10px] text-blue-600 font-medium flex items-center gap-1">
                          <Phone size={11} />
                          {new Date(agency.activities[0].createdAt).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "short", year: "numeric" })}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-300">—</span>
                      )}
                    </td>
                    {/* Arama Detayı */}
                    <td className="px-4 py-3">
                      {callStatusBadge(agency.activities?.[0] ? agency.activities[0].callStatus || "unknown" : "none")}
                    </td>
                    {/* Şehir */}
                    <td className="px-4 py-3">
                      {agency.contacts?.[0]?.province ? (
                        <span className="text-xs text-slate-600">{agency.contacts[0].province}</span>
                      ) : (
                        <span className="text-[10px] text-slate-300">—</span>
                      )}
                    </td>
                    {/* İletişim */}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {agency.contacts?.[0]?.email && (
                          <span className="flex items-center gap-1">
                            <Mail size={12} />
                            {agency.contacts[0].email}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                       <div className="flex items-center justify-end gap-1.5">
                         <Link href={`/agents/${agency.id}`}>
                           <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-slate-500 hover:text-primary hover:bg-slate-100 transition-colors" title="Detayına Git">
                             <Eye size={15} />
                           </Button>
                         </Link>
                         <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 transition-colors" onClick={() => openEditDialog(agency)} title="İşletmeyi Güncelle">
                           <Pencil size={15} />
                         </Button>
                         <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors" onClick={() => { setDeletingAgency(agency); setShowDeleteAgencyDialog(true); }} title="İşletmeyi Sil">
                           <Trash2 size={15} />
                         </Button>
                       </div>
                     </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (() => {
          const pages: (number | "...")[] = [];
          const showAround = 2;
          for (let i = 1; i <= totalPages; i++) {
            if (
              i <= 3 ||
              i > totalPages - 3 ||
              (i >= currentPage - showAround && i <= currentPage + showAround)
            ) {
              pages.push(i);
            } else if (pages[pages.length - 1] !== "...") {
              pages.push("...");
            }
          }

          const buildPageUrl = (page: number) => {
            const params = new URLSearchParams(searchParams.toString());
            params.set("page", String(page));
            return `${pathname}?${params.toString()}`;
          };

          return (
            <div className="border-t px-4 py-3 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                Toplam <strong>{total.toLocaleString()}</strong> işletme, sayfa {currentPage}/{totalPages}
              </span>
              <div className="flex items-center gap-1">
                <Link
                  href={currentPage > 1 ? buildPageUrl(currentPage - 1) : "#"}
                  className={`inline-flex items-center justify-center rounded-lg h-8 w-8 border text-sm transition-colors ${
                    currentPage <= 1
                      ? "pointer-events-none opacity-40 border-slate-200"
                      : "hover:bg-primary hover:text-white hover:border-primary border-slate-200 cursor-pointer active:scale-95"
                  }`}
                >
                  <ChevronLeft size={16} />
                </Link>

                {pages.map((p, i) =>
                  p === "..." ? (
                    <span key={`dots-${i}`} className="px-1 text-muted-foreground select-none">…</span>
                  ) : (
                    <Link
                      key={p}
                      href={buildPageUrl(p)}
                      className={`inline-flex items-center justify-center rounded-lg h-8 min-w-[32px] px-2 text-xs font-medium border transition-all active:scale-95 ${
                        p === currentPage
                          ? "bg-primary text-white border-primary pointer-events-none shadow-sm"
                          : "border-slate-200 text-slate-700 hover:bg-primary hover:text-white hover:border-primary cursor-pointer"
                      }`}
                    >
                      {p}
                    </Link>
                  )
                )}

                <Link
                  href={currentPage < totalPages ? buildPageUrl(currentPage + 1) : "#"}
                  className={`inline-flex items-center justify-center rounded-lg h-8 w-8 border text-sm transition-colors ${
                    currentPage >= totalPages
                      ? "pointer-events-none opacity-40 border-slate-200"
                      : "hover:bg-primary hover:text-white hover:border-primary border-slate-200 cursor-pointer active:scale-95"
                  }`}
                >
                  <ChevronRight size={16} />
                </Link>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Bulk Send Modal */}
      {((isModalOpen && selectedIds.length > 0) || searchParams.get("mailing")) && <MailingComposer
        categoryId={initialCategoryId} ids={selectedIds} runId={searchParams.get("mailing") || undefined}
        onClose={() => {
          setIsModalOpen(false);
          if (searchParams.has("mailing")) {
            const next = new URLSearchParams(searchParams.toString());
            next.delete("mailing");
            router.replace(pathname + "?" + next);
          }
          router.refresh();
        }} />}
      {/* ─── EXCEL IMPORT DIALOG ─── */}
      <Dialog open={showImportDialog} onOpenChange={open => { if (!importing && !open) closeImport(); }}>
        <DialogContent className="sm:max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet size={20} className="text-emerald-600" />
              Excel ile İşletme Aktar
            </DialogTitle>
            <DialogDescription>
              Excel dosyanızı yükleyin, işletmeler otomatik olarak sisteme aktarılır.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="import-category">İşletme kategorisi *</Label>
              <select id="import-category" className="w-full rounded-md border p-2 text-sm" required disabled={importing}
                value={importCategoryId} onChange={event => {
                  resetImport();
                  setImportCategoryId(event.target.value);
                }}>
                <option value="">Kategori seçin</option>
                {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
              {importCategory && <p className="text-sm text-muted-foreground">{businessForms[importCategory.formType].label}</p>}
              {importCategory ? (
                <Button variant="outline" asChild><a href={`/api/agencies/import/template?categoryId=${encodeURIComponent(importCategory.id)}`}>
                  <FileSpreadsheet size={16} /> Örnek dosyayı indir
                </a></Button>
              ) : <Button variant="outline" disabled>Örnek dosyayı indir</Button>}
            </div>
            {/* File Upload */}
            <div className="space-y-2">
              <Label>Excel Dosyası (.xlsx, .xls)</Label>
              <div className="border-2 border-dashed rounded-xl p-5 text-center hover:border-primary/50 transition-colors">
                {importFile ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm">
                      <FileText size={16} className="text-emerald-600" />
                      <span className="font-medium truncate">{importFile.name}</span>
                      <span className="text-muted-foreground text-xs">
                        ({(importFile.size / 1024).toFixed(0)} KB)
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 rounded-lg"
                      disabled={importing}
                      onClick={() => { setImportFile(null); setImportError(""); }}
                    >
                      <X size={14} />
                    </Button>
                  </div>
                ) : (
                  <label className="cursor-pointer block">
                    <Upload size={28} className="mx-auto text-muted-foreground/50 mb-2" />
                    <p className="text-sm text-muted-foreground">
                      Excel dosyasını seçin veya sürükleyin
                    </p>
                    <p className="text-xs text-muted-foreground/70 mt-1">
                      {importCategory ? "İndirilen örnekteki sütun başlıklarını koruyun." : "Önce işletme kategorisini seçin."}
                    </p>
                    <input
                      type="file"
                      accept=".xlsx,.xls"
                      className="hidden"
                      disabled={!importCategory || importing}
                      onChange={handleImportFileChange}
                    />
                  </label>
                )}
              </div>
            </div>

            {importError && <p role="alert" className="text-sm text-red-700 whitespace-pre-line">{importError}</p>}

            {/* Loading Animation with Progress */}
            {importing && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-5 space-y-4">
                {/* Progress Header */}
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-blue-800 flex items-center gap-2">
                    <FileSpreadsheet size={18} className="text-blue-600" />
                    Excel İçe Aktarılıyor...
                  </p>
                  <span className="text-2xl font-bold text-blue-700">{importPercent}%</span>
                </div>

                {/* Progress Bar */}
                <div className="h-3 w-full bg-blue-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-blue-500 to-blue-600 rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${importPercent}%` }}
                  />
                </div>

                {/* Stats Row */}
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="bg-white rounded-lg p-2">
                    <div className="text-lg font-bold text-slate-700">{importProcessed.toLocaleString()}</div>
                    <div className="text-[10px] text-muted-foreground">İşlenen</div>
                  </div>
                  <div className="bg-white rounded-lg p-2">
                    <div className="text-lg font-bold text-slate-500">{importTotal.toLocaleString()}</div>
                    <div className="text-[10px] text-muted-foreground">Toplam</div>
                  </div>
                  <div className="bg-white rounded-lg p-2">
                    <div className="text-lg font-bold text-emerald-600">{importCreatedLive.toLocaleString()}</div>
                    <div className="text-[10px] text-muted-foreground">Eklenen</div>
                  </div>
                  <div className="bg-white rounded-lg p-2">
                    <div className="text-lg font-bold text-amber-600">{importSkippedLive.toLocaleString()}</div>
                    <div className="text-[10px] text-muted-foreground">Atlanan</div>
                  </div>
                </div>

                <p className="text-xs text-blue-500 text-center animate-pulse">
                  &quot;{importFile?.name}&quot; — Lütfen bu pencereyi kapatmayın.
                </p>
              </div>
            )}

            {/* Import Result */}
            {importResult && (
              <div className={cn("border rounded-xl p-4 space-y-2", importResult.created > 0 ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200")}>
                <div className={cn("flex items-center gap-2 font-semibold text-sm", importResult.created > 0 ? "text-emerald-700" : "text-amber-800")}>
                  {importResult.created > 0 ? <><CheckCircle2 size={16} /> İçe aktarma tamamlandı</> : "Yeni işletme eklenmedi"}
                </div>
                <p className="text-sm font-medium">{importCategory?.name}</p>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div>
                    <div className="text-xl font-bold text-emerald-600">{importResult.created}</div>
                    <div className="text-xs text-muted-foreground">Eklendi</div>
                  </div>
                  <div>
                    <div className="text-xl font-bold text-amber-600">{importResult.skipped}</div>
                    <div className="text-xs text-muted-foreground">Atlandı</div>
                  </div>
                  <div>
                    <div className="text-xl font-bold text-slate-600">{importResult.total}</div>
                    <div className="text-xs text-muted-foreground">Toplam Satır</div>
                  </div>
                </div>
                <p className="text-sm font-medium text-emerald-800">{importResult.examplesSkipped} ÖRNEK satırı atlandı.</p>
                {importResult.errors.length > 0 && (
                  <div className="mt-2 text-xs text-red-600 space-y-0.5">
                    {importResult.errors.map((err, i) => <p key={i}>• {err}</p>)}
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeImport} disabled={importing} className="rounded-xl">
              {importResult ? "Kapat" : "İptal"}
            </Button>
            {!importResult && (
              <Button onClick={handleImport} disabled={importing || !importFile || !importCategory} className="gap-2 rounded-xl">
                {importing ? <RefreshCw className="animate-spin" size={16} /> : <Upload size={16} />}
                {importing ? "İçe aktarılıyor..." : "İçe Aktar"}
              </Button>
            )}
            {importResult && (
              <Button onClick={showImportedCategory} className="gap-2 rounded-xl">
                <RefreshCw size={16} /> İşletmeleri Gör
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ─── ACENTE SİL DİALOG ─── */}
      <Dialog open={!!bulkDeleteIds} onOpenChange={open => { if (!open && !isBulkDeleting) setBulkDeleteIds(null); }}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <AlertTriangle size={20} /> Seçilen İşletmeleri Sil
            </DialogTitle>
            <DialogDescription>
              {newCategory?.name} kategorisindeki {bulkDeleteIds?.length || 0} seçili işletmeden
              yalnızca işlem geçmişi ve mailing kaydı bulunmayanlar kalıcı olarak silinecek.
              Bu işlem geri alınamaz.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={isBulkDeleting} onClick={() => setBulkDeleteIds(null)}>Vazgeç</Button>
            <Button variant="destructive" disabled={isBulkDeleting || !bulkDeleteIds?.length} onClick={handleBulkDelete}>
              {isBulkDeleting && <RefreshCw className="animate-spin" size={16} />}
              {isBulkDeleting ? "Siliniyor..." : "Evet, Sil"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={showDeleteAgencyDialog} onOpenChange={open => { if (!isDeleting) setShowDeleteAgencyDialog(open); }}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <AlertTriangle size={20} /> İşletmeyi Sil
            </DialogTitle>
            <DialogDescription>
              <strong>&quot;{deletingAgency?.companyName}&quot;</strong> işletmesini silmek istediğinize emin misiniz?
              İşlem geçmişi veya mailing kaydı olan işletmeler silinemez. Bu işlem geri alınamaz.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteAgencyDialog(false)} disabled={isDeleting} className="rounded-xl">
              Vazgeç
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteAgency}
              disabled={isDeleting}
              className="gap-2 rounded-xl"
            >
              {isDeleting ? <RefreshCw className="animate-spin" size={16} /> : <Trash2 size={16} />}
              Evet, Sil
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ─── YENİ ACENTE DİALOG ─── */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent className="sm:max-w-lg rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 size={20} className="text-primary" />
              Yeni İşletme Kaydet
            </DialogTitle>
            <DialogDescription>
              {newCategory?.name} · {newCategory && businessForms[newCategory.formType].label}
              {newCategory?.formType === "TRAVEL_AGENCY" && " — TÜRSAB numarası seçili kategoride mükerrer olamaz."}
            </DialogDescription>
          </DialogHeader>

          {newCategory && <BusinessFormFields formType={newCategory.formType} prefix="new-business"
            values={newValues} onChange={setNewValues} />}

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreateDialog(false)} disabled={isCreating} className="rounded-xl">
              İptal
            </Button>
            <Button
              onClick={handleCreateAgency}
              disabled={isCreating || !canCreate}
              className="gap-2 rounded-xl"
            >
              {isCreating ? <RefreshCw className="animate-spin" size={16} /> : <Plus size={16} />}
              Kaydet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ─── ACENTE GÜNCELLE DIALOG ─── */}
      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <DialogContent className="sm:max-w-lg rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 size={20} className="text-primary" />
              İşletme Bilgilerini Güncelle
            </DialogTitle>
            <DialogDescription>
              İşletme kategorisine ait form alanlarını güncelleyin.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <Label className="text-sm font-semibold">İşletme kategorisi</Label>
            <div className="grid grid-cols-2 gap-2">
              {categories.map(category => (
                <label key={category.id} className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-sm font-medium cursor-pointer transition-all ${editCategoryId === category.id
                  ? "bg-primary/5 border-primary text-primary shadow-sm" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                  <Checkbox checked={editCategoryId === category.id} onCheckedChange={() => setEditCategoryId(category.id)} />
                  <span className="truncate">{category.name}</span>
                </label>
              ))}
            </div>
          </div>
          {editCategory && <BusinessFormFields formType={editCategory.formType} prefix="edit-business"
            values={editValues} onChange={setEditValues} />}

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEditDialog(false)} disabled={isEditing} className="rounded-xl">
              İptal
            </Button>
            <Button
              onClick={handleUpdateAgency}
              disabled={isEditing || !canEdit}
              className="gap-2 rounded-xl"
            >
              {isEditing ? <RefreshCw className="animate-spin" size={16} /> : <Plus size={16} />}
              Güncelle
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ─── TEST SIFIRLAMA DIALOG ─── */}
      {canResetTestData && <Dialog open={showResetConfirmDialog} onOpenChange={setShowResetConfirmDialog}>
        <DialogContent className="sm:max-w-md rounded-2xl border-red-200">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600 font-black">
              <AlertTriangle size={20} /> Test Verilerini Sıfırla
            </DialogTitle>
            <DialogDescription className="text-slate-600 text-sm leading-relaxed mt-2">
              {newCategory?.name} kategorisinde hiçbir işlem görmemiş pasif işletmeler ve bunların iletişim bilgileri kalıcı olarak silinecektir.
              <br /><br />
              <span className="text-red-700 font-extrabold">⚠️ DİKKAT:</span> Bu işlem geri alınamaz. Bu mod test/geliştirme aşaması bittiğinde canlı ortamda kaldırılacaktır.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4">
            <Button variant="outline" onClick={() => setShowResetConfirmDialog(false)} disabled={isResetting} className="rounded-xl">
              Vazgeç
            </Button>
            <Button
              variant="destructive"
              onClick={handleResetBatchImport}
              disabled={isResetting}
              className="gap-2 rounded-xl bg-red-600 hover:bg-red-700"
            >
              {isResetting ? <RefreshCw className="animate-spin" size={16} /> : <Trash2 size={16} />}
              Evet, Sıfırla
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
    </>
  );
}
