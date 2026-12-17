'use client';

import { useEffect, useMemo, useState } from 'react';
import { expenseService, projectService } from '@/services/api';
import type { Expense, Project } from '@/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { toast } from '@/hooks/use-toast';
import {
  TrendingDown, Link2, FolderKanban, Layers,
  RefreshCw, Plus, Search, X, Calendar, Tag,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const fmt     = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDate = new Intl.DateTimeFormat('pt-BR');
const formatCurrency = (v: number) => fmt.format(v);
const formatDate     = (v: string) => { try { return fmtDate.format(new Date(v)); } catch { return v; } };
const toDateInput    = (d: Date)   => d.toISOString().slice(0, 10);
const safeError      = (e: unknown) => e instanceof Error ? e.message : 'Erro inesperado.';

const formatStatus = (s: string) =>
  s.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

// ─── StatCard ─────────────────────────────────────────────────────────────────

function StatCard({ label, value, icon: Icon, color = 'primary' }: {
  label: string; value: string; icon: React.ElementType; color?: 'primary' | 'red' | 'blue' | 'green';
}) {
  const colors = {
    primary: 'bg-primary/10 text-primary',
    red:     'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400',
    blue:    'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
    green:   'bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400',
  };
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
            <p className="mt-1 text-xl font-bold">{value}</p>
          </div>
          <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', colors[color])}>
            <Icon className="h-5 w-5" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Modal de criação/edição ──────────────────────────────────────────────────

type FormState = { category: string; description: string; amount: string; date: string; projectId: string };

function ExpenseCreateModal({ open, expense, projects, onClose, onSaved }: {
  open: boolean; expense: Expense | null; projects: Project[]; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [form, setForm]           = useState<FormState>({ category: '', description: '', amount: '', date: toDateInput(new Date()), projectId: '' });
  const [projectSearch, setProjectSearch] = useState('');
  const [saving, setSaving]       = useState(false);

  useEffect(() => {
    if (open) {
      setForm(expense ? {
        category:    expense.category,
        description: expense.description,
        amount:      String(expense.amount),
        date:        expense.date.slice(0, 10),
        projectId:   expense.projectId ?? '',
      } : {
        category: '', description: '', amount: '',
        date: toDateInput(new Date()), projectId: '',
      });
      setProjectSearch('');
      setSaving(false);
    }
  }, [open, expense]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) =>
      [p.name, p.client?.name ?? ''].some((f) => f.toLowerCase().includes(q))
    );
  }, [projectSearch, projects]);

  const selectedProject = projects.find((p) => p.id === form.projectId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(form.amount.replace(',', '.'));

    if (!form.category.trim() || !form.description.trim() || !form.date) {
      toast({ title: 'Campos obrigatórios', description: 'Preencha categoria, descrição e data.', variant: 'destructive' });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      toast({ title: 'Valor inválido', description: 'Informe um valor maior que zero.', variant: 'destructive' });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        category:    form.category.trim(),
        description: form.description.trim(),
        amount,
        date:        form.date,
        projectId:   form.projectId || undefined,
      };
      if (expense) {
        await expenseService.update(expense.id, payload);
      } else {
        await expenseService.create(payload);
      }
      await onSaved();
      onClose();
      toast({ title: expense ? 'Despesa atualizada com sucesso!' : 'Despesa cadastrada com sucesso!', variant: 'success' });
    } catch (err) {
      toast({ title: expense ? 'Erro ao atualizar despesa' : 'Erro ao criar despesa', description: safeError(err), variant: 'destructive' });
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{expense ? 'Editar despesa' : 'Nova despesa'}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4 py-2">
          {/* Categoria */}
          <div className="space-y-1.5">
            <Label htmlFor="e-cat">Categoria</Label>
            <Input
              id="e-cat"
              placeholder="Material, transporte, alimentação..."
              value={form.category}
              onChange={(e) => set('category', e.target.value)}
            />
          </div>

          {/* Descrição */}
          <div className="space-y-1.5">
            <Label htmlFor="e-desc">Descrição</Label>
            <Textarea
              id="e-desc"
              rows={2}
              placeholder="Descreva o que foi gasto"
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
            />
          </div>

          {/* Valor + Data */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="e-amount">Valor (R$)</Label>
              <Input
                id="e-amount"
                type="number"
                min="0"
                step="0.01"
                placeholder="0,00"
                value={form.amount}
                onChange={(e) => set('amount', e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="e-date">Data</Label>
              <Input
                id="e-date"
                type="date"
                value={form.date}
                onChange={(e) => set('date', e.target.value)}
              />
            </div>
          </div>

          {/* Vínculo opcional com projeto */}
          <div className="space-y-1.5">
            <Label>Vincular a projeto <span className="text-xs text-muted-foreground">(opcional)</span></Label>
            <Input
              placeholder="Buscar por nome do projeto ou cliente..."
              value={projectSearch}
              onChange={(e) => setProjectSearch(e.target.value)}
            />
            <div className="max-h-40 overflow-y-auto rounded-md border bg-background divide-y divide-border">
              {/* Opção avulsa */}
              <button
                type="button"
                onClick={() => set('projectId', '')}
                className={cn(
                  'w-full text-left px-3 py-2 text-sm transition-colors hover:bg-accent',
                  !form.projectId && 'bg-primary/10 font-semibold'
                )}
              >
                <p className="font-medium">Despesa avulsa</p>
                <p className="text-xs text-muted-foreground">Sem vínculo com projeto</p>
              </button>

              {filteredProjects.length === 0 && projectSearch && (
                <p className="p-3 text-sm text-muted-foreground">Nenhum projeto encontrado.</p>
              )}

              {filteredProjects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => set('projectId', project.id)}
                  className={cn(
                    'w-full text-left px-3 py-2 text-sm transition-colors hover:bg-accent',
                    form.projectId === project.id && 'bg-primary/10 font-semibold'
                  )}
                >
                  <p className="font-medium">{project.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {project.client?.name ?? 'Cliente'} · {formatStatus(project.status)}
                  </p>
                </button>
              ))}
            </div>

            {/* Projeto selecionado */}
            {selectedProject && (
              <div className="flex items-center justify-between rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
                <div className="flex items-center gap-2 text-sm min-w-0">
                  <FolderKanban className="h-3.5 w-3.5 shrink-0 text-primary" />
                  <span className="font-medium text-primary truncate">{selectedProject.name}</span>
                  <span className="text-muted-foreground truncate">— {selectedProject.client?.name ?? 'Cliente'}</span>
                </div>
                <button type="button" onClick={() => set('projectId', '')} className="text-muted-foreground hover:text-destructive">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : expense ? 'Salvar alterações' : 'Criar despesa'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Modal de exclusão ────────────────────────────────────────────────────────

function ExpenseDeleteModal({ expense, onClose, onSaved }: {
  expense: Expense | null; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(false);

  const confirm = async () => {
    if (!expense) return;
    setLoading(true);
    try {
      await expenseService.delete(expense.id);
      await onSaved();
      onClose();
      toast({ title: 'Despesa excluída com sucesso!', variant: 'success' });
    } catch (err) {
      toast({ title: 'Erro ao excluir despesa', description: safeError(err), variant: 'destructive' });
    } finally { setLoading(false); }
  };

  return (
    <Dialog open={!!expense} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Excluir despesa</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground py-2">
          Deseja excluir permanentemente a despesa <strong>{expense?.description}</strong> ({formatCurrency(expense?.amount ?? 0)})?
          {expense?.projectId && ' O registro também será removido dos lançamentos do projeto.'}
        </p>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={loading}>Cancelar</Button>
          <Button variant="destructive" onClick={() => void confirm()} disabled={loading}>
            {loading ? 'Excluindo...' : 'Excluir'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Card de despesa ──────────────────────────────────────────────────────────

function ExpenseCard({ expense, projectName, onEdit, onDelete }: {
  expense: Expense; projectName?: string; onEdit?: () => void; onDelete?: () => void;
}) {
  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-sm leading-snug">{expense.description}</p>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              {/* Categoria */}
              <span className="inline-flex items-center gap-1 rounded-full border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground">
                <Tag className="h-2.5 w-2.5" />
                {expense.category}
              </span>
              {/* Data */}
              <span className="inline-flex items-center gap-1 rounded-full border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground">
                <Calendar className="h-2.5 w-2.5" />
                {formatDate(expense.date)}
              </span>
            </div>

            {/* Vínculo com projeto */}
            {projectName ? (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
                <FolderKanban className="h-3 w-3" />
                Projeto {projectName}
              </div>
            ) : (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-xs text-muted-foreground">
                <Layers className="h-3 w-3" />
                Avulsa
              </div>
            )}
          </div>

          {/* Valor + Ações */}
          <div className="shrink-0 space-y-2 text-right">
            <p className="text-lg font-bold text-foreground">{formatCurrency(expense.amount)}</p>
            {(onEdit || onDelete) && (
              <div className="flex justify-end gap-2">
                {onEdit && (
                  <Button variant="outline" size="sm" onClick={onEdit}>
                    Editar
                  </Button>
                )}
                {onDelete && (
                  <Button
                    variant="outline" size="sm"
                    className="text-destructive hover:bg-destructive hover:text-destructive-foreground"
                    onClick={onDelete}
                  >
                    Excluir
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Página ───────────────────────────────────────────────────────────────────

export default function DespesasPage() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [query,    setQuery]    = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<Expense | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [e, p] = await Promise.all([
        expenseService.getAll().catch(() => []),
        projectService.getAll().catch(() => []),
      ]);
      setExpenses(e);
      setProjects(p);
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);

  const projectNameById = useMemo(
    () => new Map(projects.map((p) => [p.id, p.name])),
    [projects]
  );

  const summary = useMemo(() => {
    const linked      = expenses.filter((e) => e.projectId);
    const total       = expenses.reduce((s, e) => s + e.amount, 0);
    const linkedTotal = linked.reduce((s, e) => s + e.amount, 0);
    return {
      total,
      linkedCount:  linked.length,
      linkedTotal,
      looseTotal:   total - linkedTotal,
    };
  }, [expenses]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return expenses;
    return expenses.filter((e) =>
      [
        e.description,
        e.category,
        e.project?.name ?? (e.projectId ? (projectNameById.get(e.projectId) ?? '') : ''),
      ].some((f) => f.toLowerCase().includes(q))
    );
  }, [expenses, projectNameById, query]);

  // Agrupa por categoria para o resumo lateral
  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of expenses) {
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [expenses]);

  return (
    <>
      <ExpenseCreateModal
        open={createOpen || !!editingExpense}
        expense={editingExpense}
        projects={projects}
        onClose={() => { setCreateOpen(false); setEditingExpense(null); }}
        onSaved={load}
      />
      <ExpenseDeleteModal
        expense={deletingExpense}
        onClose={() => setDeletingExpense(null)}
        onSaved={load}
      />

      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Despesas</h1>
            <p className="text-sm text-muted-foreground">Controle de gastos e vínculos com projetos</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={load} disabled={loading}>
              <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} />
              Atualizar
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" /> Nova despesa
            </Button>
          </div>
        </div>

        {/* StatCards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Total gasto"    value={formatCurrency(summary.total)}       icon={TrendingDown} color="red"   />
          <StatCard label="Vinculadas"     value={String(summary.linkedCount)}         icon={Link2}        color="blue"  />
          <StatCard label="Com projeto"    value={formatCurrency(summary.linkedTotal)} icon={FolderKanban} color="green" />
          <StatCard label="Avulsas"        value={formatCurrency(summary.looseTotal)}  icon={Layers}                     />
        </div>

        {/* Busca */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Buscar por descrição, categoria ou projeto..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button onClick={() => setQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          {/* Lista de despesas */}
          <div className="lg:col-span-2 space-y-3">
            {loading && (
              <div className="flex h-40 items-center justify-center gap-3">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                <span className="text-sm text-muted-foreground">Carregando despesas...</span>
              </div>
            )}

            {!loading && filtered.length === 0 && (
              <div className="flex h-40 flex-col items-center justify-center gap-2 text-muted-foreground">
                <TrendingDown className="h-8 w-8 opacity-40" />
                <p className="text-sm">
                  {query ? 'Nenhuma despesa encontrada para essa busca.' : 'Nenhuma despesa cadastrada.'}
                </p>
              </div>
            )}

            {!loading && filtered.length > 0 && (
              <>
                <p className="text-xs text-muted-foreground">
                  {filtered.length} de {expenses.length} despesa{expenses.length !== 1 ? 's' : ''}
                </p>
                {filtered.map((expense) => (
                  <ExpenseCard
                    key={expense.id}
                    expense={expense}
                    projectName={expense.project?.name ?? (expense.projectId ? projectNameById.get(expense.projectId) : undefined)}
                    onEdit={()    => setEditingExpense(expense)}
                    onDelete={()  => setDeletingExpense(expense)}
                  />
                ))}
              </>
            )}
          </div>

          {/* Painel lateral — top categorias */}
          <div className="space-y-4">
            <Card>
              <CardContent className="p-5">
                <p className="text-sm font-semibold mb-4">Top categorias</p>
                {byCategory.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sem dados.</p>
                ) : (
                  <div className="space-y-3">
                    {byCategory.map(([cat, total]) => {
                      const pct = summary.total > 0 ? Math.round((total / summary.total) * 100) : 0;
                      return (
                        <div key={cat} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium truncate">{cat}</span>
                            <span className="text-muted-foreground ml-2 shrink-0">{pct}%</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full bg-primary transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <p className="text-xs text-muted-foreground text-right">{formatCurrency(total)}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Resumo avulsas vs vinculadas */}
            <Card>
              <CardContent className="p-5 space-y-3">
                <p className="text-sm font-semibold">Distribuição</p>
                <div className="space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Vinculadas a projetos</span>
                    <span className="font-semibold">{formatCurrency(summary.linkedTotal)}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-500 transition-all"
                      style={{ width: summary.total > 0 ? `${(summary.linkedTotal / summary.total) * 100}%` : '0%' }}
                    />
                  </div>
                  <div className="flex justify-between text-xs mt-2">
                    <span className="text-muted-foreground">Avulsas</span>
                    <span className="font-semibold">{formatCurrency(summary.looseTotal)}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-orange-400 transition-all"
                      style={{ width: summary.total > 0 ? `${(summary.looseTotal / summary.total) * 100}%` : '0%' }}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
