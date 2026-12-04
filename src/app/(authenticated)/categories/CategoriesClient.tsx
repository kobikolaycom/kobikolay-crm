"use client";

import { errorMessage } from "@/lib/utils";
import { useState } from "react";
import { Plus, Edit2, Trash2, Building2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import { useLockedTransition } from "@/components/ui/use-locked-transition";
import { createCategoryAction, updateCategoryAction, deleteCategoryAction, migrateAgenciesAction } from "./actions";
import { businessForms, businessFormTypes, isBusinessFormType, type BusinessFormType } from "@/lib/business-forms";
import type { categoryManagementPermissions } from "@/lib/agency-access";
import { smtpPath } from "@/lib/integrations/fields";
import { notificationEmail } from "@/lib/activity-notification";
import { categoryMailBrand,defaultMailBrand,normalizeMailBrand } from "@/lib/category-mail-brand";

const NEW_SENDER = "__new_sender__";

interface Category {
  id: string;
  name: string;
  formType: BusinessFormType;
  description: string | null;
  createdAt: Date;
  smtpAccountId: string|null;
  notificationEmail:string|null;
  mailBrand:string|null;
}

type SenderAccount = {id:string;name:string;fromEmail:string;active:boolean};

export function CategoriesClient({ initialCategories: categories, permissions, unassignedCount, canManageSender, senderAccounts }: {
  initialCategories: Category[];
  unassignedCount: number | null;
  permissions: ReturnType<typeof categoryManagementPermissions>;
  canManageSender:boolean;
  senderAccounts:SenderAccount[];
}) {
  const { pending: isPending, run: startTransition, lock } = useLockedTransition(() => toast.error("Bağlantı yok. Girdiğiniz bilgiler korundu. Tekrar deneyin."));

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showMigrateModal, setShowMigrateModal] = useState(false);
  const [migrateTargetId, setMigrateTargetId] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);

  // Form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formType, setFormType] = useState("");
  const [senderId,setSenderId] = useState("");
  const [managerEmail,setManagerEmail]=useState("");
  const [mailBrand,setMailBrand]=useState("");

  const openCreate = () => { setName(""); setDescription(""); setFormType(""); setSenderId(""); setManagerEmail(""); setMailBrand(""); setShowCreateModal(true); };
  const openSenderSetup=(categoryId:string)=>window.location.assign(smtpPath+"?categoryId="+encodeURIComponent(categoryId));

  const handleCreate = () => {
    if (!name.trim()) return toast.error("Kategori adı zorunludur.");
    if (!isBusinessFormType(formType)) return toast.error("Form tipi seçin.");
    if(canManageSender&&managerEmail.trim()&&!notificationEmail(managerEmail))return toast.error("Geçerli kategori yöneticisi e-posta adresi girin.");
    if(canManageSender&&mailBrand.trim()&&!normalizeMailBrand(mailBrand))return toast.error("Geçerli bir marka alan adı girin.");
    startTransition(async () => {
      try {
        const category=await createCategoryAction(name, formType, description, canManageSender && senderId && senderId!==NEW_SENDER ? senderId : undefined,canManageSender?managerEmail.trim()||null:undefined,canManageSender?mailBrand.trim()||null:undefined);
        toast.success("Kategori eklendi.");
        setShowCreateModal(false);
        // In a real app we might rely on router.refresh() but let's just trigger a reload to update Sidebar too
        if(canManageSender && senderId===NEW_SENDER)openSenderSetup(category.id);
        else window.location.reload();
      } catch (err) {
        toast.error(errorMessage(err, "Ekleme başarısız."));
      }
    });
  };

  const handleEdit = () => {
    if (!selectedCategory) return;
    if (!name.trim()) return toast.error("Kategori adı zorunludur.");
    if(canManageSender&&managerEmail.trim()&&!notificationEmail(managerEmail))return toast.error("Geçerli kategori yöneticisi e-posta adresi girin.");
    if(canManageSender&&mailBrand.trim()&&!normalizeMailBrand(mailBrand))return toast.error("Geçerli bir marka alan adı girin.");
    startTransition(async () => {
      try {
        const senderChanged=canManageSender && senderId!==NEW_SENDER && senderId!==(selectedCategory.smtpAccountId||"");
        const managerChanged=canManageSender&&managerEmail.trim()!==(selectedCategory.notificationEmail||"");
        const brandChanged=canManageSender&&mailBrand.trim()!==(selectedCategory.mailBrand||"");
        await updateCategoryAction(selectedCategory.id, name, description,senderChanged?senderId||null:undefined,managerChanged?managerEmail.trim()||null:undefined,brandChanged?mailBrand.trim()||null:undefined);
        toast.success("Kategori güncellendi.");
        setShowEditModal(false);
        if(canManageSender && senderId===NEW_SENDER)openSenderSetup(selectedCategory.id);
        else window.location.reload();
      } catch (err) {
        toast.error(errorMessage(err, "Güncelleme başarısız."));
      }
    });
  };

  
  const handleMigrate = () => {
    if (!migrateTargetId) return toast.error("Lütfen aktarılacak kategoriyi seçin.");
    startTransition(async () => {
      try {
        const count = await migrateAgenciesAction(migrateTargetId);
        toast.success(count + " adet kayıt seçilen kategoriye taşındı.");
        setShowMigrateModal(false);
        window.location.reload();
      } catch (err) {
        toast.error("Taşıma başarısız: " + errorMessage(err, "Beklenmeyen hata."));
      }
    });
  };
  const handleDelete = () => {
    if (!selectedCategory) return;
    startTransition(async () => {
      try {
        await deleteCategoryAction(selectedCategory.id);
        toast.success("Kategori silindi.");
        setShowDeleteModal(false);
        window.location.reload();
      } catch (err) {
        toast.error(errorMessage(err, "Silme başarısız. Kategori kullanımda olabilir."));
      }
    });
  };

  return (
    <div className="min-w-0 space-y-4 xl:space-y-6">
      <div className="flex flex-col items-start gap-3 bg-white p-4 rounded-xl shadow-sm border sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 text-slate-700">
          <div className="bg-primary/10 p-2 rounded-lg text-primary">
            <Building2 size={20} />
          </div>
          <div>
            <h3 className="font-semibold">Toplam Kategori</h3>
            <p className="text-sm text-slate-500">{categories.length} adet kategori mevcut</p>
          </div>
        </div>
        
        <div className="hidden max-w-full flex-wrap gap-2 xl:flex">
          {permissions.migrate && <Button variant="outline" className="border-blue-200 text-blue-700 hover:bg-blue-50" onClick={() => setShowMigrateModal(true)}>
            Eski Kayıtları Aktar
          </Button>}
          {permissions.create && <Button onClick={openCreate}>
            <Plus size={16} className="mr-2" />
            Yeni Ekle
          </Button>}
        </div>

      </div>

      <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3 xl:gap-6">
        {!categories.length && <p className="text-sm text-muted-foreground">Henüz işletme kategorisi oluşturulmadı.</p>}
        {categories.map((cat) => (
          <div key={cat.id} className="min-w-0 bg-white p-4 xl:p-5 rounded-xl border shadow-sm flex flex-col justify-between group hover:shadow-md transition-shadow">
            <div>
              <div className="flex justify-between items-start gap-2 mb-2">
                <h4 className="min-w-0 break-words font-bold text-lg text-slate-800 [overflow-wrap:anywhere]">{cat.name}</h4>
                <div className="flex shrink-0 gap-1">
                  {permissions.edit && <Button
                    aria-label={cat.name + " kategorisini düzenle"}
                    variant="ghost" 
                    size="icon" 
                    className="h-8 w-8 text-slate-500 hover:text-primary"
                    onClick={() => {
                      setSelectedCategory(cat);
                      setName(cat.name);
                      setDescription(cat.description || "");
                      setSenderId(cat.smtpAccountId||"");
                      setManagerEmail(cat.notificationEmail||"");
                      setMailBrand(cat.mailBrand||"");
                      setShowEditModal(true);
                    }}
                  >
                    <Edit2 size={14} />
                  </Button>}
                  {permissions.remove && <Button
                    aria-label={cat.name + " kategorisini sil"}
                    variant="ghost" 
                    size="icon" 
                    className="h-8 w-8 text-slate-500 hover:text-red-500"
                    onClick={() => {
                      setSelectedCategory(cat);
                      setShowDeleteModal(true);
                    }}
                  >
                    <Trash2 size={14} />
                  </Button>}
                </div>
              </div>
              <p className="break-words text-sm text-slate-500 line-clamp-2 [overflow-wrap:anywhere]">
                {cat.description || "Açıklama bulunmuyor."}
              </p>
              <p className="mt-2 text-sm font-medium">{businessForms[cat.formType].label}</p>
              {canManageSender && <div className="mt-3 flex items-start gap-2 text-xs text-slate-600"><Mail size={15} className="shrink-0 mt-0.5 text-primary"/><div className="min-w-0"><span className="font-medium">Gönderici: </span>{senderAccounts.find(a=>a.id===cat.smtpAccountId)?.fromEmail||"Atanmamış"}{senderAccounts.some(a=>a.id===cat.smtpAccountId&&!a.active)&&" (pasif)"}</div></div>}
              {canManageSender&&<p className="mt-2 text-xs text-slate-600 break-all"><span className="font-medium">Görüşme bildirimi: </span>{cat.notificationEmail||"Alıcı atanmadı"}</p>}
              {canManageSender&&<p className="mt-2 text-xs text-slate-600 break-all"><span className="font-medium">Mail üst başlığı: </span>{categoryMailBrand(cat).title}</p>}
            </div>
            <div className="mt-4 pt-4 border-t text-xs text-slate-400">
              Eklenme: {new Date(cat.createdAt).toLocaleDateString("tr-TR")}
            </div>
          </div>
        ))}
      </div>

      {(permissions.create || permissions.migrate) && <div className="crm-page-actions flex flex-wrap gap-2 xl:hidden">
        {permissions.migrate && <Button variant="outline" className="flex-1 whitespace-normal border-blue-200 text-blue-700" onClick={() => setShowMigrateModal(true)}>Eski Kayıtları Aktar</Button>}
        {permissions.create && <Button className="flex-1 gap-2" onClick={openCreate}><Plus size={16}/> Yeni Ekle</Button>}
      </div>}

      {/* Create Modal */}
      <Dialog open={showCreateModal} onOpenChange={open => { if (!lock.current) setShowCreateModal(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Yeni Kategori Ekle</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="new-category-name">Kategori Adı *</Label>
              <Input id="new-category-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Örn: Oteller" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="category-form-type">Form tipi *</Label>
              <ResponsiveSelect id="category-form-type" label="Form tipi" required layerClassName="z-[70]" className="w-full rounded-md border p-2 text-sm"
                value={formType} onChange={setFormType} choices={[{value:"",label:"Form tipi seçin"},...businessFormTypes.map(type=>({value:type,label:businessForms[type].label}))]} />
              <p className="text-xs text-muted-foreground">Kategori kaydedildikten sonra form tipi değiştirilemez.</p>
            </div>
            <div className="space-y-2">
              <Label>Açıklama</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="İsteğe bağlı açıklama..." />
            </div>
            {canManageSender&&<div className="space-y-2">
              <Label htmlFor="new-category-smtp">E-posta (SMTP) hesabı</Label>
              <ResponsiveSelect id="new-category-smtp" label="E-posta (SMTP) hesabı" disabled={isPending} layerClassName="z-[70]" value={senderId} onChange={setSenderId} className="w-full rounded-md border p-2 text-sm" choices={[{value:"",label:"Daha sonra ata"},...senderAccounts.map(a=>({value:a.id,label:`${a.name} · ${a.fromEmail}${a.active?"":" (pasif)"}`})),{value:NEW_SENDER,label:"+ Yeni SMTP hesabı tanımla"}]}/>
              <p className="text-xs text-muted-foreground">Her kategori tek gönderici kullanır. Bir SMTP hesabı birden fazla kategoriye bağlanabilir.</p>
              {senderId===NEW_SENDER&&<p className="text-xs text-primary">Kaydettikten sonra yeni SMTP hesabı formu bu kategori seçili olarak açılır.</p>}
            </div>}
            {canManageSender&&<div className="space-y-2"><Label htmlFor="new-category-manager">Kategori yöneticisi e-posta adresi</Label><Input id="new-category-manager" type="email" value={managerEmail} onChange={e=>setManagerEmail(e.target.value)} disabled={isPending} placeholder="yonetici@firma.com" maxLength={254}/><p className="text-xs text-muted-foreground">Bu kategoriye kaydedilen tüm görüşme açıklamaları bu adrese gönderilir. Boşsa görüşme bildirimi gönderilmez.</p></div>}
            {canManageSender&&<div className="space-y-2"><Label htmlFor="new-category-brand">Mail üst başlığı · Marka alan adı</Label><Input id="new-category-brand" value={mailBrand} onChange={e=>setMailBrand(e.target.value)} disabled={isPending} placeholder={defaultMailBrand(name)||"marka.com"} maxLength={253}/><p className="text-xs text-muted-foreground">Mail başlığında gösterilir. Boş bırakılırsa {defaultMailBrand(name)||name.trim()||"kategori adı"} kullanılır.</p></div>}
          </div>
          <DialogFooter>
            <Button disabled={isPending} variant="outline" onClick={() => setShowCreateModal(false)}>İptal</Button>
            <Button onClick={handleCreate} disabled={isPending || !name.trim() || !isBusinessFormType(formType)}>{isPending?"Kaydediliyor…":"Kaydet"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Modal */}
      <Dialog open={showEditModal} onOpenChange={open => { if (!lock.current) setShowEditModal(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Kategoriyi Düzenle</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="edit-category-name">Kategori Adı *</Label>
              <Input id="edit-category-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            {selectedCategory && <div className="space-y-2">
              <Label htmlFor="saved-category-form-type">Form tipi</Label>
              <Input id="saved-category-form-type" readOnly value={businessForms[selectedCategory.formType].label} />
              <p className="text-xs text-muted-foreground">Form tipi değiştirilemez.</p>
            </div>}
            <div className="space-y-2">
              <Label>Açıklama</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            {canManageSender&&<div className="space-y-2">
              <Label htmlFor="edit-category-smtp">E-posta (SMTP) hesabı</Label>
              <ResponsiveSelect id="edit-category-smtp" label="E-posta (SMTP) hesabı" disabled={isPending} layerClassName="z-[70]" value={senderId} onChange={setSenderId} className="w-full rounded-md border p-2 text-sm" choices={[{value:"",label:"Atama yok · Gönderime kapalı"},...senderAccounts.map(a=>({value:a.id,label:`${a.name} · ${a.fromEmail}${a.active?"":" (pasif)"}`})),...(!selectedCategory?.smtpAccountId?[{value:NEW_SENDER,label:"+ Yeni SMTP hesabı tanımla"}]:[])]}/>
              <p className="text-xs text-muted-foreground">Atama değişikliği yalnızca bu kategoriyi etkiler. Devam eden mailing varsa değişiklik yapılamaz.</p>
            </div>}
            {canManageSender&&<div className="space-y-2"><Label htmlFor="edit-category-manager">Kategori yöneticisi e-posta adresi</Label><Input id="edit-category-manager" type="email" value={managerEmail} onChange={e=>setManagerEmail(e.target.value)} disabled={isPending} placeholder="yonetici@firma.com" maxLength={254}/><p className="text-xs text-muted-foreground">Görüşme açıklamaları bu adrese gönderilir. SMTP gönderici hesabından bağımsızdır.</p></div>}
            {canManageSender&&<div className="space-y-2"><Label htmlFor="edit-category-brand">Mail üst başlığı · Marka alan adı</Label><Input id="edit-category-brand" value={mailBrand} onChange={e=>setMailBrand(e.target.value)} disabled={isPending} placeholder={defaultMailBrand(name)||"marka.com"} maxLength={253}/><p className="text-xs text-muted-foreground">Mail başlığında gösterilir. Boş bırakılırsa {defaultMailBrand(name)||name.trim()||"kategori adı"} kullanılır.</p></div>}
          </div>
          <DialogFooter>
            <Button disabled={isPending} variant="outline" onClick={() => setShowEditModal(false)}>İptal</Button>
            <Button onClick={handleEdit} disabled={isPending}>Güncelle</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Modal */}
      <Dialog open={showDeleteModal} onOpenChange={open => { if (!lock.current) setShowDeleteModal(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Kategoriyi Sil</DialogTitle>
            <DialogDescription>
              Bu kategoriyi silmek istediğinize emin misiniz? Kategoriyi silerseniz, bu kategoriye bağlı kayıtların kategori bilgisi boşalacaktır (kayıtlar silinmez).
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button disabled={isPending} variant="outline" onClick={() => setShowDeleteModal(false)}>İptal</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={isPending}>Sil</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    
      {/* Migrate Modal */}
      <Dialog open={showMigrateModal} onOpenChange={open => { if (!lock.current) setShowMigrateModal(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eski Kayıtları Aktar</DialogTitle>
            <DialogDescription>
              Kategorisiz işletme kaydı: {unassignedCount?.toLocaleString("tr-TR")}. Sistemdeki <strong>Kategorisiz</strong> tüm işletmeleri (eski kayıtları) aşağıdaki kategoriye aktarmak üzeresiniz. Lütfen hedef kategoriyi seçin.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Label htmlFor="migrate-target-category" className="mb-2 block">Hedef Kategori</Label>
            <ResponsiveSelect id="migrate-target-category" label="Hedef Kategori" layerClassName="z-[70]" value={migrateTargetId} onChange={setMigrateTargetId} className="w-full rounded-md border p-2 text-sm" choices={[{value:"",label:"Kategori Seçin"},...categories.map(c=>({value:c.id,label:c.name}))]} />
          </div>
          <DialogFooter>
            <Button disabled={isPending} variant="outline" onClick={() => setShowMigrateModal(false)}>İptal</Button>
            <Button onClick={handleMigrate} disabled={isPending || !migrateTargetId}>Aktarımı Başlat</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
