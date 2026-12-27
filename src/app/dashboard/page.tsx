'use client';

import { workspaceFetch } from '@/lib/workspace-fetch';
import * as React from 'react';
import { Button } from "@/components/ui/button";
import { PlusCircle, Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SessionsList } from "@/components/dashboard/sessions-list";
import { useRouter } from 'next/navigation';
import type { InventorySession } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { useAuthSession, getWorkingBarId, canMutateWorkspace } from '@/contexts/auth-context';
import { useSessions } from '@/contexts/sessions-context';
import { ImportBlankInventory } from '@/components/dashboard/import-blank-inventory';


export default function SessionsPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { user } = useAuthSession();
  const [isCreating, setIsCreating] = React.useState(false);

  const barId = getWorkingBarId(user); 
  const allowMutate = canMutateWorkspace(user);

  // Использовать контекст сессий вместо прямой загрузки
  const { sessions, isLoading: isLoadingSessions, error: sessionsError, addSession } = useSessions();


  const handleCreateSession = async () => {
    if (!user || !barId) {
      toast({
        variant: "destructive",
        title: "Ошибка",
        description: "Не удалось загрузить данные для создания инвентаризации.",
      });
      return;
    }
    
    setIsCreating(true);

    try {
      const name = `Инвентаризация от ${new Date().toLocaleDateString('ru-RU')}`;
      const res = await workspaceFetch('/api/sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ session: { name, status: 'in_progress' } }),
      });
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || 'Failed');

      const created = json.session as InventorySession | undefined;
      const sessionId = created?.id;
      if (!sessionId || !created) throw new Error('Session not created');
      addSession(created);

      if (typeof window !== 'undefined') {
        const sessionDataForCache = {
          ...json.session,
          createdAt: new Date().toISOString(),
          isNew: true,
        };
        sessionStorage.setItem(`session_${sessionId}`, JSON.stringify(sessionDataForCache));
      }

      toast({
        title: "Инвентаризация создана",
        description: "Новая инвентаризация была успешно создана.",
      });

      router.push(`/dashboard/sessions/${sessionId}`);
    } catch (serverError: unknown) {
        const errorMessage = serverError instanceof Error ? serverError.message : 'Не удалось создать инвентаризацию';
        toast({
            variant: "destructive",
            title: "Ошибка",
            description: errorMessage,
        });
    } finally {
        setIsCreating(false);
    }
  };

  const isLoading = isLoadingSessions;
  const hasDataLoadingError = sessionsError;

  return (
    <>
      <section className="mb-8 rounded-2xl bg-sidebar p-6 text-white md:p-9">
        <p className="mb-3 text-xs font-bold uppercase tracking-[.17em] text-sidebar-primary">
          {user?.barAccess === 'owner' ? user.profile?.establishment || 'Мой бар' : 'Команда бара'}
        </p>
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">Инвентаризации</h1>
        {allowMutate && <div className="mt-6 flex flex-wrap gap-3">
          <Button className="h-11 bg-sidebar-primary font-bold text-sidebar-primary-foreground hover:bg-yellow-300" onClick={handleCreateSession}
            disabled={isLoading || isCreating || !!hasDataLoadingError || !barId}>
            {isCreating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PlusCircle className="mr-2 h-4 w-4" />}
            Начать инвентаризацию
          </Button>
          <div className="text-foreground [&_button]:h-11"><ImportBlankInventory /></div>
        </div>}
      </section>
      <h2 className="mb-4 text-xl font-semibold">История пересчётов</h2>
      {isLoading ? (
         <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[...Array(3)].map((_, i) => (
              <Card key={i} className="flex flex-col">
                <CardHeader>
                  <Skeleton className="h-6 w-3/4 mb-2" />
                  <Skeleton className="h-4 w-1/2" />
                </CardHeader>
                <div className="flex-grow" />
                <CardContent>
                  <Skeleton className="h-9 w-full" />
                </CardContent>
              </Card>
            ))}
         </div>
      ) : hasDataLoadingError ? (
         <div className="text-center text-destructive bg-destructive/10 p-4 rounded-md">
            <p>Не удалось загрузить данные.</p>
            <p className="text-xs">{sessionsError?.message || 'Возможно, у вас нет прав на просмотр или данные еще не созданы.'}</p>
         </div>
      ) : (
        <SessionsList sessions={sessions || []} barId={barId!} />
      )}
    </>
  );
}
