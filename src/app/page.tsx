'use client';
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppLogo } from "@/components/app-logo";
import { useForm, type SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuthSession } from "@/contexts/auth-context";
import { useRouter } from "next/navigation";
import { useToast } from "@/hooks/use-toast";
import { useEffect, useState } from "react";
import { Loader2, Eye, EyeOff } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LoginAnimation } from '@/components/login-animation';
import { RunningManLoader } from "@/components/running-man-loader";
import { Footer } from "@/components/footer";
import { InstallApp } from "@/components/install-app";

const loginSchema = z.object({
  email: z.string().email({ message: "Неверный формат электронной почты" }),
  password: z.string().min(6, { message: "Пароль должен содержать не менее 6 символов" }),
});

const resetPasswordSchema = z.object({
  email: z.string().email({ message: "Неверный формат электронной почты" }),
});

type LoginFormInputs = z.infer<typeof loginSchema>;
type ResetPasswordFormInputs = z.infer<typeof resetPasswordSchema>;

export default function LoginPage() {
  const [visible, setVisible] = useState(false);
  const router = useRouter();
  const { toast } = useToast();
  const { user, isLoading: isUserLoading, refresh } = useAuthSession();
  const [isResetDialogOpen, setIsResetDialogOpen] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormInputs>({
    resolver: zodResolver(loginSchema),
  });

  const {
    register: registerReset,
    handleSubmit: handleSubmitReset,
    formState: { errors: resetErrors, isSubmitting: isResetting },
    reset: resetResetForm,
  } = useForm<ResetPasswordFormInputs>({
    resolver: zodResolver(resetPasswordSchema),
  });

  useEffect(() => {
    if (!isUserLoading && user) {
      router.push('/dashboard');
    }
  }, [user, isUserLoading, router]);

  const onSubmit: SubmitHandler<LoginFormInputs> = async (data) => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: data.email, password: data.password }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast({ variant: 'destructive', title: 'Ошибка входа',
          description: res.status === 401 ? 'Неверный email или пароль.' :
            res.status === 403 ? 'Доступ к аккаунту ограничен.' : 'Сервис временно недоступен.' });
        return;
      }
      await refresh();
    } catch(e: any) {
        toast({
            variant: "destructive",
            title: "Ошибка входа",
            description: "Проверьте подключение и повторите попытку.",
        });
    }
  };

  const onResetPassword: SubmitHandler<ResetPasswordFormInputs> = async (data) => {
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: data.email }),
      });
      const response = await res.json().catch(() => null);
      if (!res.ok || !response?.ok) {
        toast({ variant: 'destructive', title: 'Восстановление недоступно',
          description: response?.error ?? 'Попробуйте ещё раз позже.' });
        return;
      }
      toast({ title: 'Запрос принят', description: 'Проверьте почту и папку «Спам». Ссылка действует один час.' });
      setIsResetDialogOpen(false);
      resetResetForm();
    } catch (e: any) {
      const errorMessage = "Произошла ошибка при отправке письма.";
      toast({
        variant: "destructive",
        title: "Ошибка",
        description: errorMessage,
      });
    }
  };
  
  if (isUserLoading || isSubmitting) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center bg-background p-4">
        <RunningManLoader />
      </div>
    );
  }
  
  if (user) {
     return (
      <div className="flex min-h-svh items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }


  return (
    <div className="w-full min-h-svh bg-background">
      <div className="grid min-h-svh grid-rows-[auto_1fr] bg-background lg:grid-rows-1 lg:grid-cols-[1.05fr_1fr]">
        <aside className="flex items-center justify-between bg-sidebar px-6 py-4 text-sidebar-foreground lg:flex-col lg:items-start lg:px-[5vw] lg:py-12">
          <AppLogo className="text-2xl text-sidebar-primary" />
          <div className="w-24 lg:mx-auto lg:my-auto lg:w-full lg:max-w-lg lg:pb-16">
            <p className="mb-12 hidden text-[clamp(2.5rem,4.2vw,4.25rem)] font-extrabold leading-[1.07] tracking-[-.045em] lg:block">
              Каждая капля<br /><span className="text-sidebar-primary">на счету.</span>
            </p>
            <LoginAnimation />
          </div>
        </aside>
        <main className="flex items-center px-6 pb-44 pt-8 lg:pb-24 lg:pt-12">
          <div className="mx-auto flex w-full max-w-sm flex-col justify-center space-y-6">
            <div className="space-y-3">
              <h1 className="text-4xl font-extrabold tracking-tight">Вход в BarBoss</h1>
              <p className="text-sm text-muted-foreground">Инвентаризации, заготовки и закупки вашего бара</p>
            </div>
                    <form className="space-y-5" onSubmit={handleSubmit(onSubmit)}>
                    <div className="space-y-2">
                        <Label htmlFor="email">Электронная почта</Label>
                        <Input
                            id="email"
                            type="email"
                            autoComplete="email"
                            required
                            placeholder="you@example.com"
                            className="h-12 bg-card pr-12"
                            {...register("email")}
                        />
                        {errors.email && <p className="text-xs text-destructive mt-1 animate-slide-in">{errors.email.message}</p>}
                    </div>

                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                        <Label htmlFor="password">Пароль</Label>
                        <button
                            type="button"
                            onClick={() => setIsResetDialogOpen(true)}
                            className="text-sm font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:decoration-foreground transition-colors"
                        >
                            Забыли пароль?
                        </button>
                        </div>
                        <div className="relative">
                        <Input
                            id="password"
                            type={visible ? 'text' : 'password'}
                            autoComplete="current-password"
                            required
                            className="h-12 bg-card pr-12"
                             {...register("password")}
                        />
                        <button type="button" className="absolute inset-y-0 right-0 px-3 text-muted-foreground"
                          aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'} onClick={() => setVisible(!visible)}>
                          {visible ? <EyeOff size={19}/> : <Eye size={19}/>}
                        </button>
                        </div>
                         {errors.password && <p className="text-xs text-destructive mt-1 animate-slide-in">{errors.password.message}</p>}
                    </div>

                    <div>
                        <Button type="submit" className="h-12 w-full text-base font-semibold" disabled={isSubmitting}>
                           {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          Войти
                        </Button>
                    </div>
                    </form>

            <p className="text-center text-xs text-muted-foreground">
              У вас нет аккаунта?{" "}
              <Link
                href="/signup"
                className="underline underline-offset-4 hover:text-foreground hover:decoration-primary"
              >
                Создать
              </Link>
              .
            </p>
            <div className="flex justify-center"><InstallApp /></div>
            <p className="text-center text-xs text-muted-foreground">
              Продолжая, вы соглашаетесь с нашей{" "}
              <Link
                href="https://docs.google.com/document/d/1v8xS6_m7dttEcfDEqSkVh3Z9byYx3HxCbt4zQMSTxzg/edit?tab=t.0"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-4 hover:text-foreground hover:decoration-primary"
              >
                Политикой конфиденциальности
              </Link>
              .
            </p>
          </div>
        </main>
      </div>

      {/* Dialog для восстановления пароля */}
      <Dialog open={isResetDialogOpen} onOpenChange={setIsResetDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Восстановление пароля</DialogTitle>
            <DialogDescription>
              Введите ваш email, и мы отправим вам ссылку для сброса пароля.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitReset(onResetPassword)}>
            <div className="space-y-4 py-4">
              <div>
                <Label htmlFor="reset-email">Электронная почта</Label>
                <Input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  className="mt-1"
                  {...registerReset("email")}
                />
                {resetErrors.email && (
                  <p className="text-xs text-destructive mt-1">
                    {resetErrors.email.message}
                  </p>
                )}
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsResetDialogOpen(false);
                  resetResetForm();
                }}
                disabled={isResetting}
              >
                Отмена
              </Button>
              <Button type="submit" disabled={isResetting}>
                {isResetting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Отправить
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Footer />
    </div>
  );
}
