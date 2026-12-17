'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import {
  clientService, expenseService, invoiceService,
  projectService, quoteService, adminService,
} from '@/services/api';
import type { Client, Expense, Invoice, Project, Quote, TenantApproval } from '@/types';
import { InvoiceStatus, ProjectStatus, QuoteStatus } from '@/types';
import { useAuth } from '@/hooks/use-auth';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  DollarSign, TrendingDown, TrendingUp, Clock, FileText,
  FolderKanban, AlertCircle, RefreshCw, CheckCircle,
  Building2, ChevronDown, Users, ShieldCheck,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const formatCurrency = (v: number) => fmt.format(v);

const monthFormatter = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: '2-digit' });
const getMonthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()).padStart(2, '0')}`;
const parseSafeDate = (v: string) => { const d = new Date(v); return isNaN(d.getTime()) ? null : d; };

type DataKey = 'clients' | 'quotes' | 'invoices' | 'projects' | 'expenses';
type MonthlyPoint = { key: string; label: string; revenue: number; expenses: number };

const STATUS_LABELS: Record<string, string> = {
  [ProjectStatus.NaoIniciado]: 'Não iniciado',
  [ProjectStatus.EmAndamento]: 'Em andamento',
  [ProjectStatus.Concluido]:   'Concluído',
};

// ─── Sub-componentes ──────────────────────────────────────────────────────────

function StatCard({
  label, value, icon: Icon, variant = 'default',
}: {
  label: string; value: string; icon: React.ElementType;
  variant?: 'default' | 'success' | 'danger' | 'warning';
}) {
  const iconColor = {
    default: 'text-primary bg-primary/10',
    success: 'text-green-600 bg-green-100 dark:text-green-400 dark:bg-green-900/30',
    danger:  'text-red-600 bg-red-100 dark:text-red-400 dark:bg-red-900/30',
    warning: 'text-yellow-600 bg-yellow-100 dark:text-yellow-400 dark:bg-yellow-900/30',
  }[variant];

  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide truncate">{label}</p>
            <p className="mt-1 text-xl font-bold text-foreground truncate">{value}</p>
          </div>
          <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', iconColor)}>
            <Icon className="h-5 w-5" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function BarChart({ data }: { data: MonthlyPoint[] }) {
  const max = Math.max(...data.flatMap((d) => [d.revenue, d.expenses]), 1);
  if (data.every((d) => d.revenue === 0 && d.expenses === 0)) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Sem dados financeiros para exibir.</p>;
  }
  return (
    <div className="space-y-3 mt-2">
      {data.map((item) => (
        <div key={item.key} className="flex items-center gap-3">
          <span className="w-14 shrink-0 text-xs font-semibold text-muted-foreground capitalize">{item.label}</span>
          <div className="flex-1 space-y-1">
            <div className="flex items-center gap-2">
              <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(item.revenue / max) * 100}%` }} />
              </div>
              <span className="w-24 text-right text-[10px] font-semibold text-foreground">{formatCurrency(item.revenue)}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
                <div className="h-full rounded-full bg-red-500 transition-all" style={{ width: `${(item.expenses / max) * 100}%` }} />
              </div>
              <span className="w-24 text-right text-[10px] font-semibold text-muted-foreground">{formatCurrency(item.expenses)}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function StatusBar({ label, count, total }: { label: string; count: number; total: number }) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold">{label}</span>
        <span className="text-xs text-muted-foreground">{count} • {pct}%</span>
      </div>
      <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Pill({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col items-center rounded-lg border bg-muted/50 px-4 py-3 text-center">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="mt-0.5 text-sm font-bold">{value}</span>
    </div>
  );
}

// ─── Seletor de tenant (ADMIN) ────────────────────────────────────────────────

function TenantSelector({
  tenants,
  selected,
  onSelect,
  loading,
}: {
  tenants: TenantApproval[];
  selected: TenantApproval | null;
  onSelect: (t: TenantApproval) => void;
  loading: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        disabled={loading}
        className={cn(
          'flex items-center gap-2 rounded-lg border bg-card px-4 py-2.5 text-sm font-medium shadow-sm transition-colors',
          'hover:bg-accent hover:border-primary/40',
          open && 'border-primary/40 bg-accent',
        )}
      >
        <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
        <span className="max-w-[200px] truncate">
          {selected ? (selected.tradeName ?? selected.name) : 'Selecionar prestador...'}
        </span>
        <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <>
          {/* Overlay para fechar ao clicar fora */}
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-20 mt-1 w-72 rounded-lg border bg-card shadow-lg overflow-hidden">
            <div className="max-h-72 overflow-y-auto">
              {tenants.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">Nenhum prestador cadastrado.</p>
              ) : (
                tenants.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => { onSelect(t); setOpen(false); }}
                    className={cn(
                      'flex w-full items-center gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-accent',
                      selected?.id === t.id && 'bg-primary/5 font-semibold',
                    )}
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary text-xs font-bold">
                      {(t.tradeName ?? t.name).charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{t.tradeName ?? t.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{t.users?.[0]?.email ?? t.email ?? '—'}</p>
                    </div>
                    {t.isApproved
                      ? <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-green-500" />
                      : <Clock className="h-3.5 w-3.5 shrink-0 text-yellow-500" />
                    }
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Painel de métricas de tenant (ADMIN view) ────────────────────────────────

function TenantDashboard({ tenantId }: { tenantId: string }) {
  const [data, setData]       = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await adminService.getTenantDashboard(tenantId);
      setData(result);
    } catch {
      setError('Não foi possível carregar as métricas deste prestador.');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => { void load(); }, [load]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-3">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <span className="text-sm text-muted-foreground">Carregando métricas...</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-4">
        <AlertCircle className="h-10 w-10 text-destructive" />
        <p className="text-sm text-muted-foreground">{error}</p>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
        </Button>
      </div>
    );
  }

  const { metrics, monthlyData } = data;
  const projectStatusData = [
    { status: 'NAO_INICIADO', label: 'Não iniciado', count: metrics.projectsByStatus.NAO_INICIADO },
    { status: 'EM_ANDAMENTO', label: 'Em andamento', count: metrics.projectsByStatus.EM_ANDAMENTO },
    { status: 'CONCLUIDO',    label: 'Concluído',     count: metrics.projectsByStatus.CONCLUIDO    },
  ];
  const totalProjects = Object.values<number>(metrics.projectsByStatus).reduce((s, v) => s + v, 0);

  return (
    <div className="space-y-6">
      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard label="Faturamento Total"    value={formatCurrency(metrics.totalRevenue)}       icon={DollarSign}   variant="success" />
        <StatCard label="Despesas Totais"       value={formatCurrency(metrics.totalExpenses)}      icon={TrendingDown} variant="danger"  />
        <StatCard label="Lucro Líquido"         value={formatCurrency(metrics.netProfit)}          icon={TrendingUp}   variant={metrics.netProfit >= 0 ? 'success' : 'danger'} />
        <StatCard label="Pendente Receber"      value={formatCurrency(metrics.outstandingRevenue)} icon={Clock}        variant="warning" />
        <StatCard label="Faturas Abertas"       value={String(metrics.openInvoices)}               icon={FileText}     variant="warning" />
        <StatCard label="Projetos Ativos"       value={String(metrics.activeProjects)}             icon={FolderKanban} />
      </div>

      {/* Gráfico + Status */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Receita vs. Despesas</CardTitle>
            <CardDescription>Últimos 6 meses</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="mb-3 flex gap-4">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-primary" />
                <span className="text-xs font-semibold text-muted-foreground">Faturamento</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                <span className="text-xs font-semibold text-muted-foreground">Despesas</span>
              </div>
            </div>
            <BarChart data={monthlyData} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Status dos Projetos</CardTitle>
            <CardDescription>Distribuição dos projetos</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {projectStatusData.map((item) => (
              <StatusBar key={item.status} label={item.label} count={item.count} total={totalProjects} />
            ))}
            {totalProjects === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">Nenhum projeto cadastrado.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Indicadores complementares */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Indicadores complementares</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Pill label="Clientes"             value={String(metrics.totalClients)} />
            <Pill label="Recebido"             value={formatCurrency(metrics.totalReceived)} />
            <Pill label="Orçamentos Aprovados" value={String(metrics.approvedQuotes)} />
            <Pill label="Faturas Atrasadas"    value={String(metrics.lateInvoices)} />
          </div>
        </CardContent>
      </Card>

      {/* Resumo financeiro */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-950/30">
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
              <div>
                <p className="text-xs text-green-700 dark:text-green-400 font-medium">Total Recebido</p>
                <p className="text-lg font-bold text-green-800 dark:text-green-300">{formatCurrency(metrics.totalReceived)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-yellow-200 bg-yellow-50 dark:border-yellow-800 dark:bg-yellow-950/30">
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <Clock className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
              <div>
                <p className="text-xs text-yellow-700 dark:text-yellow-400 font-medium">A Receber</p>
                <p className="text-lg font-bold text-yellow-800 dark:text-yellow-300">{formatCurrency(metrics.outstandingRevenue)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950/30">
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
              <div>
                <p className="text-xs text-red-700 dark:text-red-400 font-medium">Faturas Atrasadas</p>
                <p className="text-lg font-bold text-red-800 dark:text-red-300">{metrics.lateInvoices}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Botão atualizar */}
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-4 w-4" /> Atualizar métricas
        </Button>
      </div>
    </div>
  );
}

// ─── Dashboard do PRESTADOR (lógica original) ─────────────────────────────────

function PrestadorDashboard() {
  const [clients,  setClients]  = useState<Client[]>([]);
  const [quotes,   setQuotes]   = useState<Quote[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [failed,   setFailed]   = useState<DataKey[]>([]);
  const [loading,  setLoading]  = useState(true);

  const load = async () => {
    setLoading(true);
    const results = await Promise.allSettled([
      clientService.getAll(),
      quoteService.getAll(),
      invoiceService.getAll(),
      projectService.getAll(),
      expenseService.getAll(),
    ]);
    const keys: DataKey[] = ['clients', 'quotes', 'invoices', 'projects', 'expenses'];
    setFailed(keys.filter((_, i) => results[i].status === 'rejected'));
    if (results[0].status === 'fulfilled') setClients(results[0].value);
    if (results[1].status === 'fulfilled') setQuotes(results[1].value);
    if (results[2].status === 'fulfilled') setInvoices(results[2].value);
    if (results[3].status === 'fulfilled') setProjects(results[3].value);
    if (results[4].status === 'fulfilled') setExpenses(results[4].value);
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  const metrics = useMemo(() => {
    const paid     = invoices.filter((i) => i.status === InvoiceStatus.Pago);
    const open     = invoices.filter((i) => i.status === InvoiceStatus.Pendente || i.status === InvoiceStatus.Atrasado);
    const received = invoices.reduce((s, i) => s + i.amountPaid, 0);
    return {
      totalRevenue:       paid.reduce((s, i) => s + i.total, 0),
      totalExpenses:      expenses.reduce((s, e) => s + e.amount, 0),
      netProfit:          paid.reduce((s, i) => s + i.total, 0) - expenses.reduce((s, e) => s + e.amount, 0),
      outstandingRevenue: open.reduce((s, i) => s + Math.max(i.total - i.amountPaid, 0), 0),
      openInvoices:       open.length,
      activeProjects:     projects.filter((p) => p.status === ProjectStatus.EmAndamento).length,
      approvedQuotes:     quotes.filter((q) => q.status === QuoteStatus.Aprovado).length,
      lateInvoices:       invoices.filter((i) => i.status === InvoiceStatus.Atrasado).length,
      clients:            clients.length,
      received,
    };
  }, [clients.length, expenses, invoices, projects, quotes]);

  const monthlyData = useMemo<MonthlyPoint[]>(() => {
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      const key = getMonthKey(d);
      return [key, { key, label: monthFormatter.format(d).replace('.', ''), revenue: 0, expenses: 0 }] as const;
    });
    const byMonth = new Map<string, MonthlyPoint>(months);
    invoices.forEach((inv) => {
      if (inv.status !== InvoiceStatus.Pago) return;
      const d = parseSafeDate(inv.issueDate);
      if (!d) return;
      const pt = byMonth.get(getMonthKey(d));
      if (pt) pt.revenue += inv.total;
    });
    expenses.forEach((exp) => {
      const d = parseSafeDate(exp.date);
      if (!d) return;
      const pt = byMonth.get(getMonthKey(d));
      if (pt) pt.expenses += exp.amount;
    });
    return Array.from(byMonth.values());
  }, [expenses, invoices]);

  const projectStatusData = useMemo(() =>
    Object.values(ProjectStatus).map((s) => ({
      status: s, label: STATUS_LABELS[s] ?? s,
      count: projects.filter((p) => p.status === s).length,
    })),
  [projects]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-3">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <span className="text-sm text-muted-foreground">Carregando painel...</span>
      </div>
    );
  }

  if (failed.length === 5) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-4 text-center">
        <AlertCircle className="h-10 w-10 text-destructive" />
        <div>
          <p className="font-semibold">Não foi possível carregar o painel.</p>
          <p className="text-sm text-muted-foreground">Verifique a conexão com a API e tente novamente.</p>
        </div>
        <Button variant="outline" onClick={load}>
          <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {failed.length > 0 && failed.length < 5 && (
        <div className="flex items-center gap-2 rounded-lg border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-800 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          Alguns dados não foram carregados. Clique em Atualizar para tentar novamente.
        </div>
      )}
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} /> Atualizar
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard label="Faturamento Total"    value={formatCurrency(metrics.totalRevenue)}       icon={DollarSign}   variant="success" />
        <StatCard label="Despesas Totais"       value={formatCurrency(metrics.totalExpenses)}      icon={TrendingDown} variant="danger"  />
        <StatCard label="Lucro Líquido"         value={formatCurrency(metrics.netProfit)}          icon={TrendingUp}   variant={metrics.netProfit >= 0 ? 'success' : 'danger'} />
        <StatCard label="Pendente Receber"      value={formatCurrency(metrics.outstandingRevenue)} icon={Clock}        variant="warning" />
        <StatCard label="Faturas Abertas"       value={String(metrics.openInvoices)}               icon={FileText}     variant="warning" />
        <StatCard label="Projetos em Andamento" value={String(metrics.activeProjects)}             icon={FolderKanban} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Receita vs. Despesas</CardTitle>
            <CardDescription>Últimos 6 meses</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="mb-3 flex gap-4">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-primary" />
                <span className="text-xs font-semibold text-muted-foreground">Faturamento</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                <span className="text-xs font-semibold text-muted-foreground">Despesas</span>
              </div>
            </div>
            <BarChart data={monthlyData} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Status dos Projetos</CardTitle>
            <CardDescription>Distribuição dos projetos cadastrados</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {projectStatusData.map((item) => (
              <StatusBar key={item.status} label={item.label} count={item.count} total={projects.length} />
            ))}
            {projects.length === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">Nenhum projeto cadastrado.</p>
            )}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Indicadores complementares</CardTitle></CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Pill label="Clientes"             value={String(metrics.clients)} />
            <Pill label="Recebido"             value={formatCurrency(metrics.received)} />
            <Pill label="Orçamentos Aprovados" value={String(metrics.approvedQuotes)} />
            <Pill label="Faturas Atrasadas"    value={String(metrics.lateInvoices)} />
          </div>
        </CardContent>
      </Card>
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-950/30">
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
              <div>
                <p className="text-xs text-green-700 dark:text-green-400 font-medium">Total Recebido</p>
                <p className="text-lg font-bold text-green-800 dark:text-green-300">{formatCurrency(metrics.received)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-yellow-200 bg-yellow-50 dark:border-yellow-800 dark:bg-yellow-950/30">
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <Clock className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
              <div>
                <p className="text-xs text-yellow-700 dark:text-yellow-400 font-medium">A Receber</p>
                <p className="text-lg font-bold text-yellow-800 dark:text-yellow-300">{formatCurrency(metrics.outstandingRevenue)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950/30">
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
              <div>
                <p className="text-xs text-red-700 dark:text-red-400 font-medium">Faturas Atrasadas</p>
                <p className="text-lg font-bold text-red-800 dark:text-red-300">{metrics.lateInvoices}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ─── Page principal ───────────────────────────────────────────────────────────

export default function DashboardPage() {
  const { isAdmin } = useAuth();

  // Estado do ADMIN: lista de tenants + tenant selecionado
  const [tenants,          setTenants]          = useState<TenantApproval[]>([]);
  const [selectedTenant,   setSelectedTenant]   = useState<TenantApproval | null>(null);
  const [tenantsLoading,   setTenantsLoading]   = useState(false);

  // Carrega a lista de tenants quando o usuário é ADMIN
  useEffect(() => {
    if (!isAdmin) return;
    setTenantsLoading(true);
    adminService.getTenants()
      .then((data: TenantApproval[]) => {
        setTenants(data);
        // Seleciona o primeiro por padrão se houver apenas um
        if (data.length === 1) setSelectedTenant(data[0]);
      })
      .catch(() => {/* silencia — o componente filho trata o erro */})
      .finally(() => setTenantsLoading(false));
  }, [isAdmin]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Painel</h1>
          <p className="text-sm text-muted-foreground">
            {isAdmin ? 'Visão administrativa — selecione um prestador' : 'Visão geral do seu negócio'}
          </p>
        </div>

        {/* Seletor de tenant — só aparece para ADMIN */}
        {isAdmin && (
          <TenantSelector
            tenants={tenants}
            selected={selectedTenant}
            onSelect={setSelectedTenant}
            loading={tenantsLoading}
          />
        )}
      </div>

      {/* Conteúdo */}
      {isAdmin ? (
        selectedTenant ? (
          <>
            {/* Cartão de identificação do prestador selecionado */}
            <Card className="border-primary/20 bg-primary/5">
              <CardContent className="flex flex-wrap items-center gap-4 p-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-lg font-bold">
                  {(selectedTenant.tradeName ?? selectedTenant.name).charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-foreground">{selectedTenant.tradeName ?? selectedTenant.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {selectedTenant.users?.[0]?.name ?? '—'} · {selectedTenant.users?.[0]?.email ?? selectedTenant.email ?? '—'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selectedTenant.isApproved ? (
                    <span className="flex items-center gap-1 rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-800">
                      <ShieldCheck className="h-3 w-3" /> Aprovado
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 rounded-full bg-yellow-100 px-3 py-1 text-xs font-semibold text-yellow-800">
                      <Clock className="h-3 w-3" /> Pendente
                    </span>
                  )}
                  {selectedTenant.phone && (
                    <span className="rounded-full border px-3 py-1 text-xs text-muted-foreground">
                      {selectedTenant.phone}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>

            <TenantDashboard tenantId={selectedTenant.id} />
          </>
        ) : (
          /* Nenhum tenant selecionado */
          <div className="flex h-64 flex-col items-center justify-center gap-4 text-center">
            {tenantsLoading ? (
              <>
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
                <p className="text-sm text-muted-foreground">Carregando prestadores...</p>
              </>
            ) : tenants.length === 0 ? (
              <>
                <Users className="h-12 w-12 text-muted-foreground/40" />
                <div>
                  <p className="font-semibold">Nenhum prestador cadastrado</p>
                  <p className="text-sm text-muted-foreground">Aguarde o registro de prestadores para visualizar métricas.</p>
                </div>
              </>
            ) : (
              <>
                <Building2 className="h-12 w-12 text-muted-foreground/40" />
                <div>
                  <p className="font-semibold">Selecione um prestador</p>
                  <p className="text-sm text-muted-foreground">Use o seletor acima para visualizar as métricas de um prestador.</p>
                </div>
              </>
            )}
          </div>
        )
      ) : (
        <PrestadorDashboard />
      )}
    </div>
  );
}
