"use client";

import { errorMessage } from "@/lib/utils";
import { staffPasswordSchema, passwordLengthMessage } from "@/lib/validations";

import { useState } from "react";
import { useLockedTransition } from "@/components/ui/use-locked-transition";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import { effectiveCategoryIds } from "@/lib/agency-role";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Users, Mail, ShieldCheck, CheckCircle2, XCircle,
  Plus, Trash2, Eye, EyeOff, KeyRound, UserPlus
} from "lucide-react";
import { toast } from "sonner";
import {
  createUserAction,
  updateUserAction,
  toggleUserStatusAction,
  deleteUserAction,
  updateUserPasswordAction,
} from "./actions";

type StaffRole = Pick<import("@prisma/client").Role, "id" | "name" | "description" | "permissions" | "reportAllCategories" | "reportCategoryIds">;
type StaffUser = Pick<import("@prisma/client").User,
  "id" | "name" | "email" | "isActive" | "roleId" | "categoryAllCategories" | "categoryIds"
> & { createdAt: string; role: StaffRole | null };

interface UsersClientProps {
  users: StaffUser[];
  roles: StaffRole[];
  categories:{id:string;name:string}[];
}

export function UsersClient({ users, roles, categories }: UsersClientProps) {
  const router = useRouter();
  const {pending:isPending,run:startTransition,lock}=useLockedTransition(()=>toast.error("Bağlantı yok. Girdiğiniz bilgiler korundu. Tekrar deneyin."));

  // New/Edit user dialog
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingUserId, setEditingUserId] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRoleId, setNewRoleId] = useState("");
  const [allCategories,setAllCategories]=useState(false);
  const [categoryIds,setCategoryIds]=useState<string[]>([]);
  const selectedRole=roles.find(role=>role.id===newRoleId);
  const roleScope=selectedRole?effectiveCategoryIds(selectedRole):[];
  const permittedCategories=categories.filter(category=>roleScope===undefined||roleScope.includes(category.id));
  const isSuperAdmin=selectedRole?.name==="Super Admin";
  const selectedCategoryIds=categoryIds.filter(id=>permittedCategories.some(category=>category.id===id));
  const categorySummary=(user:StaffUser)=>{
    if(!user.role)return "Kategori erişimi yok";
    const ids=effectiveCategoryIds(user.role,user);
    if(ids===undefined)return "Tüm kategoriler";
    return categories.filter(category=>ids.includes(category.id)).map(category=>category.name).join(", ")||"Kategori erişimi yok";
  };
  const [showPassword, setShowPassword] = useState(false);

  // Password reset dialog
  const [showPasswordDialog, setShowPasswordDialog] = useState(false);
  const [passwordUserId, setPasswordUserId] = useState("");
  const [passwordUserName, setPasswordUserName] = useState("");
  const [resetPassword, setResetPassword] = useState("");

  // Delete dialog
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteUserId, setDeleteUserId] = useState("");
  const [deleteUserName, setDeleteUserName] = useState("");

  const handleOpenCreate = () => {
    setIsEditing(false);
    setEditingUserId("");
    setNewName("");
    setNewEmail("");
    setNewPassword("");
    setNewRoleId("");
    setAllCategories(false);
    setCategoryIds([]);
    setShowNewDialog(true);
  };

  const handleOpenEdit = (user: StaffUser) => {
    setIsEditing(true);
    setEditingUserId(user.id);
    setNewName(user.name || "");
    setNewEmail(user.email || "");
    setNewPassword(""); // Left empty for edit, meaning don't change if not provided
    setNewRoleId(user.roleId || "");
    setAllCategories(user.categoryAllCategories);
    setCategoryIds(user.categoryIds);
    setShowNewDialog(true);
  };

  const handleSaveUser = () => {
    if (!newName.trim() || !newEmail.trim() || !newRoleId) {
      toast.error("Ad, e-posta ve rol zorunludur");
      return;
    }
    if (!isEditing && (!newPassword.trim() || !staffPasswordSchema.safeParse(newPassword).success)) {
      toast.error(passwordLengthMessage);
      return;
    }
    
    startTransition(async () => {
      try {
        if (isEditing) {
          await updateUserAction(editingUserId, {
            name: newName.trim(),
            email: newEmail.trim().toLowerCase(),
            roleId: newRoleId,
            categoryAllCategories: isSuperAdmin||allCategories,
            categoryIds: selectedCategoryIds,
          });
          // Note: If they want to change password, they use the key icon separately
          toast.success("Personel güncellendi");
        } else {
          await createUserAction({
            name: newName.trim(),
            email: newEmail.trim().toLowerCase(),
            password: newPassword,
            roleId: newRoleId,
            categoryAllCategories: isSuperAdmin||allCategories,
            categoryIds: selectedCategoryIds,
          });
          toast.success("Personel başarıyla oluşturuldu");
        }
        setShowNewDialog(false);
        router.refresh();
      } catch (error) {
        toast.error(errorMessage(error, "İşlem başarısız"));
      }
    });
  };

  const handleToggleStatus = (userId: string) => {
    startTransition(async () => {
      try {
        await toggleUserStatusAction(userId);
        toast.success("Durum güncellendi");
        router.refresh();
      } catch (error) {
        toast.error(errorMessage(error, "Durum güncellenemedi"));
      }
    });
  };

  const handleDelete = () => {
    startTransition(async () => {
      try {
        await deleteUserAction(deleteUserId);
        toast.success("Personel silindi");
        setShowDeleteDialog(false);
        router.refresh();
      } catch (error) {
        toast.error(errorMessage(error, "Personel silinemedi"));
      }
    });
  };

  const handlePasswordReset = () => {
    if (!resetPassword.trim() || !staffPasswordSchema.safeParse(resetPassword).success) {
      toast.error(passwordLengthMessage);
      return;
    }
    startTransition(async () => {
      try {
        await updateUserPasswordAction(passwordUserId, resetPassword);
        toast.success("Şifre güncellendi");
        setShowPasswordDialog(false);
        setResetPassword("");
      } catch (error) {
        toast.error(errorMessage(error, "Şifre güncellenemedi"));
      }
    });
  };

  return (
    <>
      {/* Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Users size={16} />
          <span>Toplam <strong className="text-slate-900">{users.length}</strong> personel</span>
        </div>
        <Button
          onClick={handleOpenCreate}
          className="gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white shadow-md w-full sm:w-auto"
        >
          <UserPlus size={16} /> Yeni Personel Ekle
        </Button>
      </div>


      {/* Mobile Card View */}
      <div className="xl:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
        {users.length === 0 ? (
          <div className="text-center py-16 bg-white rounded-2xl border">
            <Users size={32} className="mx-auto text-muted-foreground/30 mb-3" />
            <p className="text-muted-foreground">Personel bulunamadı</p>
          </div>
        ) : (
          users.map((user) => (
            <div key={user.id} className="min-w-0 bg-white rounded-2xl border shadow-sm p-4">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center text-white font-bold text-sm shadow-sm shrink-0">
                    {user.name?.[0]?.toUpperCase() || "?"}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-900 break-words">{user.name || "—"}</p>
                    <p className="text-xs text-slate-500 break-all">{user.email}</p>
                  </div>
                </div>
                {user.isActive ? (
                  <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 text-[10px] gap-1 shrink-0">
                    <CheckCircle2 size={10} /> Aktif
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-[10px] gap-1 text-red-600 shrink-0">
                    <XCircle size={10} /> Pasif
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <Badge variant="outline" className="gap-1 text-[10px]">
                  <ShieldCheck size={10} /> {user.role?.name || "—"}
                </Badge>
              </div>
              <p className="mb-3 text-xs leading-relaxed text-slate-600 break-words"><strong>Kategoriler:</strong> {categorySummary(user)}</p>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
                <Button variant="outline" size="sm" className="mr-auto" disabled={isPending} onClick={()=>handleToggleStatus(user.id)}>{user.isActive?"Pasif yap":"Aktif yap"}</Button>
                <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg text-slate-500 hover:text-indigo-600" title="Düzenle" aria-label="Personeli düzenle" disabled={isPending} onClick={() => handleOpenEdit(user)}>
                  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>
                </Button>
                <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg text-slate-500 hover:text-amber-600" title="Şifre Sıfırla" aria-label="Şifre sıfırla" disabled={isPending}
                  onClick={() => { setPasswordUserId(user.id); setPasswordUserName(user.name || user.email); setResetPassword(""); setShowPasswordDialog(true); }}>
                  <KeyRound size={15} />
                </Button>
                <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg text-slate-500 hover:text-red-600" title="Sil" aria-label="Personeli sil" disabled={isPending}
                  onClick={() => {setDeleteUserId(user.id);setDeleteUserName(user.name||user.email);setShowDeleteDialog(true);}}>
                  <Trash2 size={15} />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden xl:block bg-white rounded-2xl border shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-slate-50/50">
                <th className="text-left px-6 py-3 font-semibold text-slate-600">Ad Soyad</th>
                <th className="text-left px-6 py-3 font-semibold text-slate-600">E-posta</th>
                <th className="text-left px-6 py-3 font-semibold text-slate-600">Rol</th>
                <th className="text-left px-6 py-3 font-semibold text-slate-600">Durum</th>
                <th className="text-left px-6 py-3 font-semibold text-slate-600">Kayıt Tarihi</th>
                <th className="text-right px-6 py-3 font-semibold text-slate-600">İşlemler</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-20">
                    <Users size={32} className="mx-auto text-muted-foreground/30 mb-3" />
                    <p className="text-muted-foreground">Personel bulunamadı</p>
                  </td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr key={user.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center text-white font-bold text-sm shadow-sm">
                          {user.name?.[0]?.toUpperCase() || "?"}
                        </div>
                        <span className="font-medium text-slate-900">{user.name || "—"}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <Mail size={14} />
                        {user.email}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant="outline" className="gap-1 text-[10px]">
                        <ShieldCheck size={10} /> {user.role?.name || "—"}
                      </Badge>
                      <p className="mt-1 max-w-64 break-words text-xs text-muted-foreground">{categorySummary(user)}</p>
                    </td>
                    <td className="px-6 py-4">
                      {user.isActive ? (
                        <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 text-[10px] gap-1">
                          <CheckCircle2 size={10} /> Aktif
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] gap-1 text-red-600">
                          <XCircle size={10} /> Pasif
                        </Badge>
                      )}
                    </td>
                    <td className="px-6 py-4 text-muted-foreground text-xs">
                      {new Date(user.createdAt).toLocaleDateString("tr-TR", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                          title="Düzenle"
                          onClick={() => handleOpenEdit(user)}
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50"
                          title="Şifre Sıfırla"
                          onClick={() => {
                            setPasswordUserId(user.id);
                            setPasswordUserName(user.name || user.email);
                            setResetPassword("");
                            setShowPasswordDialog(true);
                          }}
                        >
                          <KeyRound size={15} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className={`h-8 w-8 rounded-lg ${
                            user.isActive
                              ? "text-slate-500 hover:text-orange-600 hover:bg-orange-50"
                              : "text-slate-500 hover:text-emerald-600 hover:bg-emerald-50"
                          }`}
                          title={user.isActive ? "Pasife Al" : "Aktif Et"}
                          onClick={() => handleToggleStatus(user.id)}
                          disabled={isPending}
                        >
                          {user.isActive ? <EyeOff size={15} /> : <Eye size={15} />}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50"
                          title="Sil"
                          onClick={() => {
                            setDeleteUserId(user.id);
                            setDeleteUserName(user.name || user.email);
                            setShowDeleteDialog(true);
                          }}
                          disabled={isPending}
                        >
                          <Trash2 size={15} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* New/Edit User Dialog */}
      <Dialog open={showNewDialog} onOpenChange={open=>{if(!lock.current)setShowNewDialog(open);}}>
        <DialogContent className="sm:max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus size={20} className="text-indigo-600" />
              {isEditing ? "Personeli Düzenle" : "Yeni Personel Ekle"}
            </DialogTitle>
            <DialogDescription>
              {isEditing ? "Personel bilgilerini güncelleyin." : "Sisteme yeni bir personel ekleyin. Personel bu bilgilerle giriş yapabilecek."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-600">Ad Soyad *</Label>
              <Input
                placeholder="Örn: Ahmet Yılmaz"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-600">E-posta *</Label>
              <Input
                type="email"
                placeholder="personel@kobikolay.com"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="rounded-xl"
              />
            </div>
            {!isEditing && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-600">Şifre *</Label>
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    placeholder="En az 6 karakter"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="rounded-xl pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword?"Şifreyi gizle":"Şifreyi göster"}
                    className="absolute right-0 top-1/2 -translate-y-1/2 grid place-items-center text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-600">Rol *</Label>
              <ResponsiveSelect label="Rol" value={newRoleId} onChange={id=>{setNewRoleId(id);const role=roles.find(r=>r.id===id);const allowed=role?effectiveCategoryIds(role):[];setCategoryIds(current=>allowed===undefined?current:current.filter(c=>allowed.includes(c)));}} required disabled={isPending}
                className="w-full h-10 rounded-xl border px-3 text-sm"
                choices={[{value:"",label:"Rol seçin"},...roles.map(role=>({value:role.id,label:role.name+(role.description?" — "+role.description:"")}))]}/>
            </div>
            <fieldset disabled={isPending||!selectedRole||isSuperAdmin} className="rounded-xl border border-slate-200 p-3 space-y-2">
              <legend className="px-1 text-sm font-semibold text-slate-700">Kategori erişimi</legend>
              <p className="text-xs text-muted-foreground">Personel yalnızca belirtilen kategorileri görebilir. Rolün kategori yetkileri aşılmaz.</p>
              <label className="flex min-h-11 items-center gap-3 rounded-lg bg-slate-50 px-3 text-sm font-medium cursor-pointer">
                <input type="checkbox" className="size-5 accent-primary shrink-0" checked={!!isSuperAdmin||allCategories} onChange={e=>setAllCategories(e.target.checked)}/>
                {roleScope===undefined?"Tüm kategoriler":"Rolün izin verdiği tüm kategoriler"}
              </label>
              <div className="max-h-52 overflow-y-auto space-y-1">
                {categories.map(category=>{
                  const allowed=roleScope===undefined||roleScope.includes(category.id);
                  return <label key={category.id} className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm ${allowed?"cursor-pointer":"text-slate-400 bg-slate-50"}`}>
                    <input type="checkbox" className="size-5 accent-primary shrink-0" disabled={!allowed||allCategories||!!isSuperAdmin} checked={allowed&&(!!isSuperAdmin||allCategories||categoryIds.includes(category.id))} onChange={e=>setCategoryIds(ids=>e.target.checked?[...new Set([...ids,category.id])]:ids.filter(id=>id!==category.id))}/>
                    <span className="min-w-0 break-words">{category.name}{!allowed&&<span className="block text-xs">Rolün izni yok</span>}</span>
                  </label>;
                })}
                {!categories.length&&<p className="text-xs text-muted-foreground">Henüz kategori yok.</p>}
              </div>
              {!!selectedRole&&!allCategories&&!isSuperAdmin&&!selectedCategoryIds.length&&<p className="text-xs text-amber-700">Hiçbir kategori seçilmedi; bu personel işletme kategorisi göremez.</p>}
            </fieldset>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNewDialog(false)} disabled={isPending} className="rounded-xl">
              İptal
            </Button>
            <Button
              onClick={handleSaveUser}
              disabled={isPending}
              className="rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white gap-2"
            >
              <Plus size={16} /> {isEditing ? "Kaydet" : "Personel Oluştur"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Password Reset Dialog */}
      <Dialog open={showPasswordDialog} onOpenChange={open=>{if(!lock.current)setShowPasswordDialog(open);}}>
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound size={20} className="text-amber-600" />
              Şifre Sıfırla
            </DialogTitle>
            <DialogDescription>
              <strong>{passwordUserName}</strong> için yeni şifre belirleyin.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 py-2">
            <Label className="text-xs font-semibold text-slate-600">Yeni Şifre</Label>
            <Input
              type="text"
              placeholder="Yeni şifre girin"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              className="rounded-xl"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPasswordDialog(false)} disabled={isPending} className="rounded-xl">
              İptal
            </Button>
            <Button
              onClick={handlePasswordReset}
              disabled={isPending}
              className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white"
            >
              Şifreyi Güncelle
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={open=>{if(!lock.current)setShowDeleteDialog(open);}}>
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <Trash2 size={20} />
              Personeli Sil
            </DialogTitle>
            <DialogDescription>
              <strong>{deleteUserName}</strong> personelini silmek istediğinize emin misiniz? Bu işlem geri alınamaz.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteDialog(false)} disabled={isPending} className="rounded-xl">
              İptal
            </Button>
            <Button
              onClick={handleDelete}
              disabled={isPending}
              variant="destructive"
              className="rounded-xl"
            >
              Evet, Sil
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
