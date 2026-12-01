"use client";

import { loginReturnPath } from "@/lib/login-return";
import { useRef, useState, Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ShieldCheck, Mail, Lock, ArrowRight, Loader2 } from "lucide-react";
import { signIn, useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useEffect } from "react";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { status } = useSession();
  const callbackUrl = searchParams.get("callbackUrl");

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(loginReturnPath(callbackUrl, window.location.origin));
    }
  }, [status, router, callbackUrl]);

  const [isLoading, setIsLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const submitLock = useRef(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLock.current) return;
    if (!navigator.onLine) {
      setFormMessage("Bağlantı yok. Bilgilerinizi koruduk. Tekrar deneyin.");
      return;
    }
    submitLock.current = true;
    setIsLoading(true);
    setFormMessage("");
    let signedIn = false;

    try {
      const res = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (!res?.ok || res.error) {
        setFormMessage("Giriş başarısız. Bilgilerinizi kontrol edip tekrar deneyin.");
      } else {
        signedIn = true;
        toast.success("Giriş başarılı", {
          description: "Dashboard'a yönlendiriliyorsunuz...",
        });
        router.push(loginReturnPath(callbackUrl, window.location.origin));
      }
    } catch {
      setFormMessage("Giriş yapılamadı. Bağlantınızı kontrol edip tekrar deneyin.");
    } finally {
      if (!signedIn) {
        submitLock.current = false;
        setIsLoading(false);
      }
    }
  };

  return (
    <div className="crm-login min-h-dvh flex items-center justify-center bg-slate-50 dark:bg-slate-900 p-4">
      <div className="crm-login-card w-full max-w-md bg-white dark:bg-slate-800 rounded-2xl border shadow-xl p-5 sm:p-8 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-primary rounded-t-2xl" />
        
        <div className="text-center mb-6 sm:mb-8">
          <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-4">
            <ShieldCheck size={28} />
          </div>
          <h2 className="text-2xl font-bold text-slate-950 dark:text-white">KobiKolay CRM</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">Hesabınıza giriş yapın</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">E-posta</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                className="pl-10 h-12 xl:h-11 bg-background/50"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                spellCheck={false}
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Şifre</Label>
              <button type="button" onClick={() => setFormMessage("Şifrenizi yenilemek için yöneticinizle iletişime geçin.")} className="text-xs text-primary hover:underline font-medium">Şifremi Unuttum</button>
            </div>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                id="password"
                type="password"
                className="pl-10 h-12 xl:h-11 bg-background/50"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
          </div>

          <p aria-live="polite" className="min-h-10 xl:min-h-5 text-sm leading-5 text-red-700">{formMessage}</p>
          <div className="crm-login-submit">
          <Button type="submit" className="w-full h-12 xl:h-11 mt-2 gap-2 text-base font-medium" disabled={isLoading}>
            {isLoading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" /> Giriş Yapılıyor...
              </>
            ) : (
              <>
                Giriş Yap <ArrowRight className="w-4 h-4" />
              </>
            )}
          </Button>
          </div>
        </form>

        <div className="mt-6 sm:mt-8 pt-4 sm:pt-6 border-t text-center text-xs text-slate-500">
          <p>Sisteme erişim yetkiniz yoksa yöneticinizle iletişime geçin.</p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 dark:bg-slate-900" role="status" aria-label="Giriş ekranı yükleniyor">
        <Loader2 className="w-10 h-10 animate-spin text-primary" />
      </div>
    }>
      <LoginFormContent />
    </Suspense>
  );
}
