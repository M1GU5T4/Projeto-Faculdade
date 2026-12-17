'use client';

import { useEffect, useState } from 'react';
import { adminService } from '@/services/api';
import { type TenantApproval } from '@/types';
import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  ShieldCheck, ShieldOff, Clock, Users,
  RefreshCw, CheckCircle2, XCircle,
} from 'lucide-react';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function StatusBadge({ isApproved }: { isApproved: boolean }) {
  return isApproved ? (
    <Badge className="bg-green-100 text-green-800 border-green-200 hover:bg-green-100">
      <CheckCircle2 className="mr-1 h-3 w-3" />
      Aprovado
    </Badge>
  ) : (
    <Badge className="bg-yellow-100 text-yellow-800 border-yellow-200 hover:bg-yellow-100">
      <Clock className="mr-1 h-3 w-3" />
      Pendente
    </Badge>
  );
}

function formatDate(iso: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}

// ─── Page ─────────────────────────────────────────────────────────────────────

type Tab = 'pending' | 'all';

export default function AprovacoesPage() {
  const { isAdmin, loading: authLoading } = useAuth();
  const router = useRouter();

  const [tab, setTab]           = useState<Tab>('pending');
  const [tenants, setTenants]   = useState<TenantApproval[]>([]);
  const [loading, setLoading]   = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [error, setError]       = useState('');

  // Redireciona se não for ADMIN
  useEffect(() => {
    if (!authLoading && !isAdmin) router.replace('/dashboard');
  }, [authLoading, isAdmin, router]);

  const fetchTenants = async (currentTab: Tab) => {
    setLoading(true);
    setError('');
    try {
      const data = currentTab === 'pending'
        ? await adminService.getPendingTenants()
        : await adminService.getTenants();
      setTenants(data);
    } catch {
      setError('Erro ao carregar prestadores. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading && isAdmin) fetchTenants(tab);
  }, [tab, authLoading, isAdmin]);

  const handleApprove = async (id: string) => {
    setActionId(id);
    try {
      await adminService.approveTenant(id);
      await fetchTenants(tab);
    } catch {
      setError('Erro ao aprovar prestador.');
    } finally {
      setActionId(null);
    }
  };

  const handleReject = async (id: string) => {
    setActionId(id);
    try {
      await adminService.rejectTenant(id);
      await fetchTenants(tab);
    } catch {
      setError('Erro ao suspender prestador.');
    } finally {
      setActionId(null);
    }
  };

  if (authLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  const pendingCount = tab === 'all' ? tenants.filter((t) => !t.isApproved).length : tenants.length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-primary" />
            Aprovação de Prestadores
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gerencie o acesso dos prestadores ao sistema
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => fetchTenants(tab)}
          disabled={loading}
          className="flex items-center gap-2 self-start sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </Button>
      </div>

      {/* Stats rápidas */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-yellow-100">
              <Clock className="h-5 w-5 text-yellow-700" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Pendentes</p>
              <p className="text-xl font-bold">{pendingCount}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-green-100">
              <CheckCircle2 className="h-5 w-5 text-green-700" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Aprovados</p>
              <p className="text-xl font-bold">
                {tab === 'all' ? tenants.filter((t) => t.isApproved).length : '—'}
              </p>
            </div>
          </CardContent>
        </Card>
        <Card className="col-span-2 sm:col-span-1">
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
              <Users className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Total</p>
              <p className="text-xl font-bold">{tab === 'all' ? tenants.length : '—'}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 rounded-lg bg-muted p-1 w-fit">
        {(['pending', 'all'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === t
                ? 'bg-background shadow-sm text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t === 'pending' ? 'Pendentes' : 'Todos'}
          </button>
        ))}
      </div>

      {/* Erro */}
      {error && (
        <div className="rounded-md bg-destructive/10 border border-destructive/20 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Lista */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {tab === 'pending' ? 'Prestadores aguardando aprovação' : 'Todos os prestadores'}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <div className="h-6 w-6 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            </div>
          ) : tenants.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center gap-2 text-muted-foreground">
              <CheckCircle2 className="h-10 w-10 text-green-500" />
              <p className="text-sm font-medium">
                {tab === 'pending' ? 'Nenhum prestador pendente.' : 'Nenhum prestador cadastrado.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {tenants.map((tenant) => {
                const prestador = tenant.users?.[0];
                const isActing  = actionId === tenant.id;
                return (
                  <div
                    key={tenant.id}
                    className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    {/* Info */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium truncate">
                          {tenant.tradeName ?? tenant.name}
                        </span>
                        <StatusBadge isApproved={tenant.isApproved} />
                      </div>
                      {prestador && (
                        <p className="text-sm text-muted-foreground truncate">
                          {prestador.name} — {prestador.email}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        Cadastrado em {formatDate(tenant.createdAt)}
                        {tenant.approvedAt && (
                          <> · Aprovado em {formatDate(tenant.approvedAt)}</>
                        )}
                      </p>
                    </div>

                    {/* Ações */}
                    <div className="flex gap-2 shrink-0">
                      {!tenant.isApproved ? (
                        <Button
                          size="sm"
                          onClick={() => handleApprove(tenant.id)}
                          disabled={isActing}
                          className="bg-green-600 hover:bg-green-700 text-white"
                        >
                          <CheckCircle2 className="mr-1.5 h-4 w-4" />
                          {isActing ? 'Aprovando...' : 'Aprovar'}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleReject(tenant.id)}
                          disabled={isActing}
                          className="border-red-200 text-red-700 hover:bg-red-50 hover:border-red-300"
                        >
                          <ShieldOff className="mr-1.5 h-4 w-4" />
                          {isActing ? 'Suspendendo...' : 'Suspender'}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
