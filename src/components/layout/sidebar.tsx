"use client";

import { messagingEnabled } from "@/lib/messaging";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { 
  LayoutDashboard, 
  Mail, 
  Briefcase, 
  Settings, 
  ChevronLeft, 
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Building2,
  Menu,
  MessageSquare,
  LogOut,
  FileText,
  ClipboardList,
  CalendarDays,
  Search
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { signOut } from "next-auth/react";
import { useReportCategory } from "@/components/reports/ReportCategoryProvider";
import { reportHref } from "@/lib/report-params";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ConnectionStatus } from "@/components/layout/MobileViewport";

const navItems = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { name: "İşletmeler", href: "/agents", icon: Building2, isDropdown: true },
  { name: "İşletme Keşfi", href: "/business-discovery", icon: Search },
  { name: "Mailing denetimi", href: "/offers", icon: Mail },
  ...(messagingEnabled ? [{ name: "Mesajlar", href: "/inbox", icon: MessageSquare }] : []),
  { name: "Mail Şablonları", href: "/mail-sablonlari", icon: FileText },
  { name: "İşlem Geçmişi", href: "/activities", icon: ClipboardList },
  { name: "Takvim", href: "/calendar", icon: CalendarDays },
  { name: "Kategoriler", href: "/categories", icon: Briefcase },
  { name: "Ayarlar", href: "/settings", icon: Settings },
];

export function Sidebar({ logoUrl: defaultLogo, categories = [], canDiscover = false }: { logoUrl?: string | null; categories?: { id: string; name: string; logoUrl?: string | null }[]; canDiscover?:boolean }) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isIsletmelerOpen, setIsIsletmelerOpen] = useState(true);
  const [mobileCategoriesOpen, setMobileCategoriesOpen] = useState(false);
  const pathname = usePathname();
  const [menuPath,setMenuPath]=useState(pathname);
  if(menuPath!==pathname){setMenuPath(pathname);setIsMobileOpen(false);}
  const categoryId = useSearchParams().get("categoryId");
  const reportCategoryId = useReportCategory();
  const selectedId = pathname === "/agents" ? categoryId : ["/dashboard", "/activities", "/calendar"].includes(pathname) ? reportCategoryId : null;
  const logoUrl = categories.find(category => category.id === selectedId)?.logoUrl || defaultLogo;
  const navigationHref = (path: string) => path === "/dashboard" || path === "/activities" || path === "/calendar" ? reportHref(path, reportCategoryId) : path;
  const visibleNavItems=navItems.filter(item=>item.href!=="/business-discovery"||canDiscover);

  const toggleSidebar = () => setIsCollapsed(!isCollapsed);
  const primaryNav = [
    { href: "/dashboard", name: "Ana ekran", icon: LayoutDashboard },
    { href: "/agents", name: "İşletmeler", icon: Building2 },
    { href: "/activities", name: "İşlemler", icon: ClipboardList },
    { href: "/offers", name: "Mailing", icon: Mail },
  ];
  const isCurrent = (href: string) => pathname === href || pathname.startsWith(href + "/");

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1280px)");
    const closeOnDesktop = (event: MediaQueryListEvent) => { if (event.matches) setIsMobileOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  if (pathname === "/") return null;

  return (
    <>
      <header className="crm-mobile-header xl:hidden" aria-label="KobiKolay CRM">
        <div className="flex min-w-0 items-center gap-3">
          {logoUrl ? (
            <Image unoptimized width={120} height={24} src={logoUrl} alt="Logo" className="h-6 w-auto max-w-[120px] object-contain" />
          ) : (
            <span className="text-base font-bold tracking-tight text-primary">KobiKolay <span className="text-slate-500 font-medium text-xs">CRM</span></span>
          )}
        </div>
        <ConnectionStatus />
      </header>

      {/* Top-right Logout */}
      <div className={cn("fixed top-4 right-4 z-40 hidden",pathname!=="/agents"&&"xl:flex")}>
        <button
          onClick={() => signOut({ callbackUrl: "/" })}
          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/80 backdrop-blur border shadow-sm text-sm font-medium text-slate-500 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-all"
        >
          <LogOut className="h-4 w-4" />
          <span className="hidden sm:inline">Çıkış</span>
        </button>
      </div>

      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden xl:flex shrink-0 flex-col h-full bg-background border-r transition-all duration-300 sticky top-0",
          isCollapsed ? "w-[80px]" : "w-[260px]"
        )}
      >
        {/* Brand / Logo */}
        <div className="flex items-center justify-between p-6 border-b">
          {!isCollapsed && (
            logoUrl ? (
              <Image unoptimized width={160} height={32} src={logoUrl} alt="Logo" className="h-8 w-auto max-w-[160px] object-contain" />
            ) : (
              <span className="text-xl font-bold bg-gradient-to-r from-primary to-primary/60 bg-clip-text text-transparent">
                KobiKolay
              </span>
            )
          )}
          {isCollapsed && logoUrl && (
            <Image unoptimized width={24} height={24} src={logoUrl} alt="Logo" className="h-6 w-auto object-contain mx-auto" />
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleSidebar}
            className={cn("mx-auto", !isCollapsed && "ml-auto")}
          >
            {isCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </Button>
        </div>

        {/* Navigation Items */}
        <nav className="min-h-0 flex-1 overflow-y-auto space-y-1 p-4">
          {visibleNavItems.map((item) => {
            if (item.isDropdown) {
              const isActive = pathname.startsWith("/agents");
              return (
                <div key={item.name} className="flex flex-col space-y-1">
                  <button
                    type="button"
                    aria-expanded={isIsletmelerOpen}
                    onClick={() => setIsIsletmelerOpen(!isIsletmelerOpen)}
                    className={cn(
                      "flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-all hover:bg-accent hover:text-accent-foreground cursor-pointer",
                      isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <item.icon className="h-4 w-4" />
                      {!isCollapsed && <span>{item.name}</span>}
                    </div>
                    {!isCollapsed && (
                      isIsletmelerOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                  {!isCollapsed && isIsletmelerOpen && (
                    <div className="flex flex-col ml-6 space-y-1 mt-1 border-l pl-2">
                      {categories.map(cat => (
                        <Link key={cat.id} href={`/agents?categoryId=${cat.id}`}>
                          <div className={cn("px-3 py-2 rounded-lg text-sm transition-all hover:bg-accent hover:text-accent-foreground", pathname === "/agents" && categoryId === cat.id ? "bg-accent/50 text-accent-foreground font-medium" : "text-muted-foreground")}>
                            {cat.name}
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            }

            const isActive = item.href === "/settings"
              ? pathname === "/settings" || pathname.startsWith("/settings/")
              : pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link key={item.name} href={navigationHref(item.href)} prefetch={false}>
                <div
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all hover:bg-accent hover:text-accent-foreground",
                    isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground"
                  )}
                >
                  <item.icon className="h-4 w-4" />
                  {!isCollapsed && <span>{item.name}</span>}
                </div>
              </Link>
            );
          })}
        </nav>
        {pathname==="/agents"&&<div className="shrink-0 border-t p-3"><Button variant="ghost" className="w-full justify-center text-slate-500 hover:text-red-700" aria-label="Çıkış" onClick={()=>signOut({callbackUrl:"/"})}><LogOut className="size-4"/>{!isCollapsed&&<span>Çıkış</span>}</Button></div>}
      </aside>

      <nav className="crm-mobile-nav xl:hidden" aria-label="Alt gezinme menüsü" data-testid="mobile-navigation">
        {primaryNav.map(item => <Link
          key={item.href}
          href={navigationHref(item.href)}
          prefetch={false}
          aria-current={isCurrent(item.href) ? "page" : undefined}
          className={cn("crm-nav-item", isCurrent(item.href) && "crm-nav-active")}
        >
          <item.icon aria-hidden="true" className="size-5 shrink-0" />
          <span>{item.name}</span>
        </Link>)}
        <Dialog open={isMobileOpen} onOpenChange={setIsMobileOpen}>
          <DialogTrigger asChild><button
            type="button"
            className={cn("crm-nav-item", isMobileOpen || !primaryNav.some(item => isCurrent(item.href)) ? "crm-nav-active" : "")}
            aria-label="Tüm menüler"
          >
            <Menu aria-hidden="true" className="size-5" />
            <span>Menü</span>
          </button></DialogTrigger>
          <DialogContent className="crm-menu-sheet xl:hidden">
            <DialogHeader>
              <DialogTitle>Menü</DialogTitle>
              <DialogDescription>CRM bölümleri ve işletme kategorileri</DialogDescription>
            </DialogHeader>
            <nav className="grid grid-cols-2 gap-2" aria-label="CRM bölümleri">
              {visibleNavItems.map(item => <Link
                key={item.href} href={navigationHref(item.href)} prefetch={false} onClick={() => setIsMobileOpen(false)}
                aria-current={isCurrent(item.href) ? "page" : undefined}
                className={cn("flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-3 text-sm font-medium",
                  isCurrent(item.href) ? "bg-blue-50 border-blue-200 text-blue-700" : "border-slate-200 text-slate-700")}
              >
                <item.icon className="size-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{item.name}</span>
              </Link>)}
            </nav>
            {categories.length > 0 && <section className="space-y-2 border-t pt-3">
              <button type="button" className="flex w-full items-center justify-between text-sm font-semibold text-slate-700" onClick={() => setMobileCategoriesOpen(open => !open)} aria-expanded={mobileCategoriesOpen}>
                İşletme kategorileri {mobileCategoriesOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>
              {mobileCategoriesOpen && <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {categories.map(category => <Link
                  key={category.id} href={`/agents?categoryId=${category.id}`} prefetch={false} onClick={() => setIsMobileOpen(false)}
                  className={cn("min-w-0 rounded-lg border px-3 py-3 text-sm break-words", pathname === "/agents" && categoryId === category.id ? "bg-blue-50 text-blue-700 border-blue-200" : "text-slate-700")}
                >{category.name}</Link>)}
              </div>}
            </section>}
            <div className="crm-dialog-actions border-t pt-3">
              <Button variant="ghost" className="justify-start gap-3 text-red-700" onClick={() => signOut({ callbackUrl: "/" })}>
                <LogOut className="size-5" /> Çıkış yap
              </Button>
              <DialogClose asChild><Button variant="outline" aria-label="Menüyü kapat">Kapat</Button></DialogClose>
            </div>
          </DialogContent>
        </Dialog>
      </nav>
    </>
  );
}
