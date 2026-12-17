'use client';

import { useEffect, useMemo, useState } from 'react';
import { clientService, invoiceService, stockService } from '@/services/api';
import type { Client, Expense, Invoice, StockItem } from '@/types';
import { InvoiceStatus } from '@/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { toast } from '@/hooks/use-toast';
import {
  Receipt, CheckCircle, AlertTriangle, DollarSign,
  RefreshCw, Search, X, Calendar, User, Tag, BadgeCheck, Plus, Trash2,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const fmt     = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDate = new Intl.DateTimeFormat('pt-BR');
const formatCurrency = (v: number) => fmt.format(v);
const formatDate     = (v: string) => { try { return fmtDate.format(new Date(v)); } catch { return v; } };
const toDateInput    = (d: Date)   => d.toISOString().slice(0, 10);
const safeError      = (e: unknown) => e instanceof Error ? e.message : 'Erro inesperado.';

// ─── Status helpers ───────────────────────────────────────────────────────────

const STATUS_LABEL: Record<string, string> = {
  PAGO: 'Pago', PENDENTE: 'Pendente', ATRASADO: 'Atrasado',
  CANCELADO: 'Cancelado', RASCUNHO: 'Rascunho',
};

const statusStyle = (s: string) => ({
  PAGO:      'bg-green-100 text-green-800 border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800',
  PENDENTE:  'bg-yellow-100 text-yellow-800 border-yellow-200 dark:bg-yellow-900/30 dark:text-yellow-400 dark:border-yellow-800',
  ATRASADO:  'bg-red-100 text-red-800 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800',
  CANCELADO: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-900/30 dark:text-gray-400',
  RASCUNHO:  'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-900/30 dark:text-gray-400',
} as Record<string, string>)[s] ?? 'bg-muted text-muted-foreground border-border';

type StatusFilter = 'TODOS' | InvoiceStatus;
type InvoiceDetails = Invoice & { client?: Client; expenses?: Expense[] };

// ─── StatCard ─────────────────────────────────────────────────────────────────

function StatCard({ label, value, icon: Icon, variant = 'default' }: {
  label: string; value: string; icon: React.ElementType;
  variant?: 'default' | 'success' | 'danger' | 'warning';
}) {
  const iconClass = {
    default: 'bg-primary/10 text-primary',
    success: 'bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400',
    danger:  'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400',
    warning: 'bg-yellow-100 text-yellow-600 dark:bg-yellow-900/30 dark:text-yellow-400',
  }[variant];

  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
            <p className="mt-1 text-xl font-bold">{value}</p>
          </div>
          <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', iconClass)}>
            <Icon className="h-5 w-5" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Modal de confirmação — marcar como paga ──────────────────────────────────

function MarkPaidModal({ invoice, onClose, onSaved }: {
  invoice: Invoice | null; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(false);

  const confirm = async () => {
    if (!invoice) return;
    setLoading(true);
    try {
      await invoiceService.markAsPaid(invoice.id, invoice.total);
      await onSaved();
      onClose();
      toast({ title: 'Fatura marcada como paga!', variant: 'success' });
    } catch (err) {
      toast({ title: 'Erro ao baixar fatura', description: safeError(err), variant: 'destructive' });
    } finally { setLoading(false); }
  };

  return (
    <Dialog open={!!invoice} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Baixar fatura</DialogTitle>
        </DialogHeader>
        <div className="py-2 space-y-2">
          <p className="text-sm text-muted-foreground">
            Deseja marcar a fatura <strong>{invoice?.invoiceNumber}</strong> como paga?
          </p>
          {invoice && (
            <div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Valor total</span>
                <span className="font-semibold">{formatCurrency(invoice.total)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Já pago</span>
                <span className="font-semibold text-green-600">{formatCurrency(invoice.amountPaid)}</span>
              </div>
              <div className="flex justify-between border-t pt-1 mt-1">
                <span className="text-muted-foreground">A receber</span>
                <span className="font-bold">{formatCurrency(Math.max(invoice.total - invoice.amountPaid, 0))}</span>
              </div>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={loading}>Cancelar</Button>
          <Button onClick={() => void confirm()} disabled={loading}>
            <BadgeCheck className="mr-2 h-4 w-4" />
            {loading ? 'Salvando...' : 'Confirmar pagamento'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Modal de detalhes ────────────────────────────────────────────────────────

function DetailsModal({ invoiceId, clientName, onClose }: {
  invoiceId: string | null; clientName: string; onClose: () => void;
}) {
  const [details, setDetails]   = useState<InvoiceDetails | null>(null);
  const [loading, setLoading]   = useState(false);

  useEffect(() => {
    if (!invoiceId) { setDetails(null); return; }
    setLoading(true);
    invoiceService.getById(invoiceId)
      .then((d) => setDetails(d))
      .catch(() => toast({ title: 'Erro ao carregar detalhes', variant: 'destructive' }))
      .finally(() => setLoading(false));
  }, [invoiceId]);

  const linkedExpenses  = details?.expenses ?? [];
  const linkedTotal     = linkedExpenses.reduce((s, e) => s + e.amount, 0);
  const remaining       = details ? Math.max(details.total - details.amountPaid, 0) : 0;
  const resolvedClient  = details?.client?.name ?? clientName;

  return (
    <Dialog open={!!invoiceId} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Detalhes da fatura</DialogTitle>
        </DialogHeader>

        {loading && (
          <div className="flex h-32 items-center justify-center gap-3">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <span className="text-sm text-muted-foreground">Carregando...</span>
          </div>
        )}

        {!loading && details && (
          <div className="space-y-4 py-2">
            {/* Cabeçalho */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-bold">{details.invoiceNumber}</p>
                <div className="flex items-center gap-1.5 text-sm text-muted-foreground mt-0.5">
                  <User className="h-3.5 w-3.5" />
                  {resolvedClient}
                </div>
              </div>
              <span className={cn('rounded-full border px-2.5 py-0.5 text-xs font-semibold shrink-0', statusStyle(details.status))}>
                {STATUS_LABEL[details.status] ?? details.status}
              </span>
            </div>

            {/* Datas */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                <p className="text-xs text-muted-foreground flex items-center gap-1"><Calendar className="h-3 w-3" />Emissão</p>
                <p className="font-semibold mt-0.5">{formatDate(details.issueDate)}</p>
              </div>
              <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                <p className="text-xs text-muted-foreground flex items-center gap-1"><Calendar className="h-3 w-3" />Vencimento</p>
                <p className="font-semibold mt-0.5">{formatDate(details.dueDate)}</p>
              </div>
            </div>

            {/* Valores */}
            <div className="rounded-lg border divide-y divide-border text-sm">
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-medium">{formatCurrency(details.subtotal)}</span>
              </div>
              {details.tax > 0 && (
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-muted-foreground">Taxa</span>
                  <span className="font-medium">{formatCurrency(details.tax)}</span>
                </div>
              )}
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-muted-foreground">Total</span>
                <span className="font-bold">{formatCurrency(details.total)}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-muted-foreground">Pago</span>
                <span className="font-semibold text-green-600 dark:text-green-400">{formatCurrency(details.amountPaid)}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5 bg-muted/30">
                <span className="font-semibold">Em aberto</span>
                <span className={cn('font-bold', remaining > 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400')}>
                  {formatCurrency(remaining)}
                </span>
              </div>
            </div>

            {/* Itens de linha */}
            {details.lineItems && details.lineItems.length > 0 && (
              <div>
                <p className="text-sm font-semibold mb-2">Itens</p>
                <div className="rounded-lg border divide-y divide-border text-sm">
                  {details.lineItems.map((item) => (
                    <div key={item.id} className="flex items-center justify-between px-4 py-2.5 gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium truncate">{item.description}</p>
                        <p className="text-xs text-muted-foreground">{item.quantity} × {formatCurrency(item.unitPrice)}</p>
                      </div>
                      <span className="font-semibold shrink-0">{formatCurrency(item.total)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Despesas vinculadas */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm font-semibold">Despesas vinculadas</p>
                {linkedExpenses.length > 0 && (
                  <span className="text-xs text-muted-foreground">{formatCurrency(linkedTotal)}</span>
                )}
              </div>
              {linkedExpenses.length === 0 ? (
                <p className="text-sm text-muted-foreground py-2">Nenhuma despesa vinculada.</p>
              ) : (
                <div className="space-y-2">
                  {linkedExpenses.map((exp) => (
                    <div key={exp.id} className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2.5 gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{exp.description}</p>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                          <Tag className="h-2.5 w-2.5" />{exp.category} · {formatDate(exp.date)}
                        </div>
                      </div>
                      <span className="text-sm font-semibold shrink-0 text-red-600 dark:text-red-400">
                        {formatCurrency(exp.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── Modal de criação/edição ─────────────────────────────────────────────────

type LineDraft = {
  id: string;
  kind: 'stock' | 'labor' | null;
  stockItemId: string;
  description: string;
  quantity: string;
  unitPrice: string;
};
type InvoiceFormState = {
  invoiceNumber: string; clientId: string;
  issueDate: string; dueDate: string; tax: string; status: string;
  lineItems: LineDraft[];
};

const newInvoiceLine = (): LineDraft => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  kind: null, stockItemId: '', description: '', quantity: '1', unitPrice: '',
});

const emptyInvoiceForm = (): InvoiceFormState => ({
  invoiceNumber: `FAT-${Date.now()}`,
  clientId: '',
  issueDate: toDateInput(new Date()),
  dueDate: toDateInput(new Date(Date.now() + 7 * 86400000)),
  tax: '0',
  status: InvoiceStatus.Rascunho,
  lineItems: [newInvoiceLine()],
});

const invoiceFormFrom = (invoice: Invoice): InvoiceFormState => ({
  invoiceNumber: invoice.invoiceNumber,
  clientId: invoice.clientId,
  issueDate: invoice.issueDate.slice(0, 10),
  dueDate: invoice.dueDate.slice(0, 10),
  tax: String(invoice.tax ?? 0),
  status: invoice.status,
  lineItems: (invoice.lineItems ?? []).map((item) => ({
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    kind: item.stockItemId ? 'stock' : 'labor',
    stockItemId: item.stockItemId ?? '',
    description: item.description,
    quantity: String(item.quantity),
    unitPrice: String(item.unitPrice),
  })),
});

function InvoiceFormModal({ open, invoice, clients, onClose, onSaved }: {
  open: boolean; invoice: Invoice | null; clients: Client[]; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState<InvoiceFormState>(emptyInvoiceForm);
  const [clientSearch, setClientSearch] = useState('');
  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [loadingStock, setLoadingStock] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setForm(invoice ? invoiceFormFrom(invoice) : emptyInvoiceForm());
    setClientSearch('');
    setSaving(false);
    setLoadingStock(true);
    stockService.getItems({ availableOnly: true })
      .then((items: StockItem[]) => { if (active) setStockItems(items.filter((i) => i.isActive && i.quantity > 0)); })
      .catch(() => { if (active) toast({ title: 'Erro ao carregar itens do estoque', variant: 'destructive' }); })
      .finally(() => { if (active) setLoadingStock(false); });
    return () => { active = false; };
  }, [open, invoice]);

  const set = <K extends keyof InvoiceFormState>(k: K, v: InvoiceFormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const updateLine = (id: string, field: keyof Omit<LineDraft, 'id'>, val: string) =>
    setForm((f) => ({ ...f, lineItems: f.lineItems.map((l) => l.id === id ? { ...l, [field]: val } : l) }));

  const selectLineItem = (lineId: string, value: string) => {
    if (value === 'labor') {
      setForm((current) => ({
        ...current,
        lineItems: current.lineItems.map((line) => line.id === lineId
          ? { ...line, kind: 'labor', stockItemId: '', description: 'Mão de obra', quantity: '1', unitPrice: '' }
          : line),
      }));
      return;
    }
    const stockItem = stockItems.find((item) => item.id === value);
    if (!stockItem) return;
    setForm((current) => ({
      ...current,
      lineItems: current.lineItems.map((line) => line.id === lineId
        ? { ...line, kind: 'stock', stockItemId: stockItem.id, description: stockItem.name, quantity: '1', unitPrice: String(stockItem.price) }
        : line),
    }));
  };

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((c) => [c.name, c.email].some((f) => f.toLowerCase().includes(q)));
  }, [clientSearch, clients]);

  const liveTotal = useMemo(() => {
    const sub = form.lineItems.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0);
    return sub + sub * (Number(form.tax) / 100);
  }, [form.lineItems, form.tax]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.invoiceNumber.trim() || !form.clientId) {
      toast({ title: 'Campos obrigatórios', description: 'Preencha o número e selecione o cliente.', variant: 'destructive' });
      return;
    }
    const selectedLines = form.lineItems.filter((line) => line.kind);
    if (!selectedLines.length) {
      toast({ title: 'Itens inválidos', description: 'Adicione um produto do estoque ou uma mão de obra.', variant: 'destructive' });
      return;
    }
    const hasInvalidLine = selectedLines.some((line) =>
      !line.description.trim() || Number(line.quantity) <= 0 || Number(line.unitPrice) <= 0
    );
    if (hasInvalidLine) {
      toast({ title: 'Revise os itens', description: 'Informe descrição, quantidade e valor maior que zero para cada item.', variant: 'destructive' });
      return;
    }

    const payload = {
      invoiceNumber: form.invoiceNumber.trim(),
      clientId: form.clientId,
      quoteId: null,
      issueDate: form.issueDate,
      dueDate: form.dueDate,
      tax: Number(form.tax || 0),
      status: form.status,
      lineItems: selectedLines.map((line) => {
        const quantity = Number(line.quantity);
        const unitPrice = Number(line.unitPrice);
        return {
          stockItemId: line.kind === 'stock' ? line.stockItemId : null,
          description: line.description.trim(),
          quantity,
          unitPrice,
          total: quantity * unitPrice,
        };
      }),
    };

    setSaving(true);
    try {
      if (invoice) {
        await invoiceService.update(invoice.id, payload);
      } else {
        await invoiceService.create(payload);
      }
      await onSaved();
      onClose();
      toast({ title: invoice ? 'Fatura atualizada com sucesso!' : 'Fatura criada com sucesso!', variant: 'success' });
    } catch (err) {
      toast({ title: invoice ? 'Erro ao atualizar fatura' : 'Erro ao criar fatura', description: safeError(err), variant: 'destructive' });
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{invoice ? 'Editar fatura' : 'Nova fatura'}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5 py-2">
          {/* Número */}
          <div className="space-y-1.5">
            <Label htmlFor="i-num">Número da fatura</Label>
            <Input id="i-num" value={form.invoiceNumber} onChange={(e) => set('invoiceNumber', e.target.value)} placeholder="FAT-123456" />
          </div>

          {/* Cliente */}
          <div className="space-y-1.5">
            <Label>Cliente</Label>
            <Input placeholder="Buscar cliente..." value={clientSearch} onChange={(e) => setClientSearch(e.target.value)} />
            <div className="max-h-40 overflow-y-auto rounded-md border bg-background divide-y divide-border">
              {filteredClients.length === 0
                ? <p className="p-3 text-sm text-muted-foreground">Nenhum cliente encontrado.</p>
                : filteredClients.map((c) => (
                  <button
                    key={c.id} type="button"
                    onClick={() => set('clientId', c.id)}
                    className={cn(
                      'w-full text-left px-3 py-2 text-sm transition-colors hover:bg-accent',
                      form.clientId === c.id && 'bg-primary/10 font-semibold'
                    )}
                  >
                    <p className="font-medium">{c.name}</p>
                    <p className="text-xs text-muted-foreground">{c.email}</p>
                  </button>
                ))}
            </div>
          </div>

          {/* Datas + Taxa + Status */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="i-issue">Emissão</Label>
              <Input id="i-issue" type="date" value={form.issueDate} onChange={(e) => set('issueDate', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="i-due">Vencimento</Label>
              <Input id="i-due" type="date" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="i-tax">Taxa (%)</Label>
              <Input id="i-tax" type="number" min="0" step="0.01" value={form.tax} onChange={(e) => set('tax', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={form.status} onValueChange={(status) => set('status', status)}>
                <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
                <SelectContent>
                  {Object.values(InvoiceStatus).map((s) => (
                    <SelectItem key={s} value={s}>{STATUS_LABEL[s] ?? s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Itens de linha */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Itens</Label>
              <Button type="button" variant="outline" size="sm" onClick={() => set('lineItems', [...form.lineItems, newInvoiceLine()])}>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Adicionar item
              </Button>
            </div>

            {form.lineItems.map((item, idx) => (
              <div key={item.id} className="rounded-lg border bg-muted/30 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">Item {idx + 1}</span>
                  {form.lineItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => set('lineItems', form.lineItems.filter((l) => l.id !== item.id))}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Produto ou serviço</Label>
                  <Select value={item.kind === 'labor' ? 'labor' : item.stockItemId} onValueChange={(value) => selectLineItem(item.id, value)}>
                    <SelectTrigger><SelectValue placeholder={loadingStock ? 'Carregando estoque...' : 'Selecione um item'} /></SelectTrigger>
                    <SelectContent>
                      {stockItems.map((stockItem) => (
                        <SelectItem key={stockItem.id} value={stockItem.id}>
                          {stockItem.name} · {stockItem.quantity} {stockItem.unit} · {formatCurrency(stockItem.price)}
                        </SelectItem>
                      ))}
                      <SelectSeparator />
                      <SelectItem value="labor">Mão de obra · valor livre</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {item.kind && (
                  <Input
                    placeholder={item.kind === 'labor' ? 'Descrição do serviço' : 'Produto do estoque'}
                    value={item.description}
                    readOnly={item.kind === 'stock'}
                    onChange={(e) => updateLine(item.id, 'description', e.target.value)}
                  />
                )}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Quantidade</Label>
                    <Input type="number" min="0" step="0.01" value={item.quantity} disabled={!item.kind} onChange={(e) => updateLine(item.id, 'quantity', e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Valor unitário (R$)</Label>
                    <Input type="number" min="0" step="0.01" value={item.unitPrice} disabled={item.kind !== 'labor'} onChange={(e) => updateLine(item.id, 'unitPrice', e.target.value)} placeholder={item.kind === 'labor' ? 'Informe o valor' : undefined} />
                  </div>
                </div>
                <p className="text-right text-xs font-semibold text-muted-foreground">
                  Subtotal: {formatCurrency((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0))}
                </p>
              </div>
            ))}

            <div className="flex justify-end rounded-lg border bg-primary/5 px-4 py-2">
              <p className="text-sm font-bold">Total estimado: <span className="text-primary">{formatCurrency(liveTotal)}</span></p>
            </div>
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : invoice ? 'Salvar alterações' : 'Criar fatura'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Modal de exclusão ────────────────────────────────────────────────────────

function InvoiceDeleteModal({ invoice, onClose, onSaved }: {
  invoice: Invoice | null; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(false);

  const confirm = async () => {
    if (!invoice) return;
    setLoading(true);
    try {
      await invoiceService.delete(invoice.id);
      await onSaved();
      onClose();
      toast({ title: 'Fatura excluída com sucesso!', variant: 'success' });
    } catch (err) {
      toast({ title: 'Erro ao excluir fatura', description: safeError(err), variant: 'destructive' });
    } finally { setLoading(false); }
  };

  return (
    <Dialog open={!!invoice} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Excluir fatura</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground py-2">
          Deseja excluir permanentemente a fatura <strong>{invoice?.invoiceNumber}</strong> ({formatCurrency(invoice?.total ?? 0)})?
          Despesas vinculadas a ela passarão a ficar avulsas.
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

// ─── Card de fatura ───────────────────────────────────────────────────────────

function InvoiceCard({ invoice, clientName, onDetails, onMarkPaid, onEdit, onDelete }: {
  invoice: Invoice; clientName: string;
  onDetails: () => void; onMarkPaid: () => void; onEdit?: () => void; onDelete?: () => void;
}) {
  const remaining = Math.max(invoice.total - invoice.amountPaid, 0);
  const isPaid    = invoice.status === InvoiceStatus.Pago;

  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardContent className="p-5 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-bold text-sm leading-none">{invoice.invoiceNumber}</p>
            <div className="flex items-center gap-1.5 mt-1 text-xs text-muted-foreground">
              <User className="h-3 w-3 shrink-0" />
              <span className="truncate">{clientName}</span>
            </div>
          </div>
          <span className={cn('shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold', statusStyle(invoice.status))}>
            {STATUS_LABEL[invoice.status] ?? invoice.status}
          </span>
        </div>

        {/* Grid de valores */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md bg-muted/50 px-2.5 py-2 text-center">
            <p className="text-[10px] text-muted-foreground flex items-center justify-center gap-1">
              <Calendar className="h-2.5 w-2.5" />Emissão
            </p>
            <p className="text-xs font-semibold mt-0.5">{formatDate(invoice.issueDate)}</p>
          </div>
          <div className="rounded-md bg-muted/50 px-2.5 py-2 text-center">
            <p className="text-[10px] text-muted-foreground flex items-center justify-center gap-1">
              <Calendar className="h-2.5 w-2.5" />Vencimento
            </p>
            <p className="text-xs font-semibold mt-0.5">{formatDate(invoice.dueDate)}</p>
          </div>
          <div className="rounded-md bg-muted/50 px-2.5 py-2 text-center">
            <p className="text-[10px] text-muted-foreground">Pago</p>
            <p className="text-xs font-semibold mt-0.5 text-green-600 dark:text-green-400">{formatCurrency(invoice.amountPaid)}</p>
          </div>
          <div className="rounded-md bg-muted/50 px-2.5 py-2 text-center">
            <p className="text-[10px] text-muted-foreground">Em aberto</p>
            <p className={cn('text-xs font-semibold mt-0.5', remaining > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}>
              {formatCurrency(remaining)}
            </p>
          </div>
        </div>

        {/* Total em destaque */}
        <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-4 py-2">
          <span className="text-xs text-muted-foreground">Total</span>
          <span className="text-base font-bold">{formatCurrency(invoice.total)}</span>
        </div>

        {/* Ações */}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="flex-1" onClick={onDetails}>
            Detalhes
          </Button>
          {onEdit && (
            <Button variant="outline" size="sm" onClick={onEdit} title="Editar fatura">
              Editar
            </Button>
          )}
          {onDelete && (
            <Button
              variant="outline" size="sm"
              className="text-destructive hover:bg-destructive hover:text-destructive-foreground"
              onClick={onDelete}
              title="Excluir fatura"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
          {!isPaid && (
            <Button size="sm" className="flex-1" onClick={onMarkPaid}>
              <BadgeCheck className="mr-1.5 h-3.5 w-3.5" />
              Marcar como paga
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Página ───────────────────────────────────────────────────────────────────

export default function FaturasPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [clients,  setClients]  = useState<Client[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [query,    setQuery]    = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('TODOS');

  const [detailsId,   setDetailsId]   = useState<string | null>(null);
  const [markPaidInv, setMarkPaidInv] = useState<Invoice | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [deletingInvoice, setDeletingInvoice] = useState<Invoice | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [i, c] = await Promise.all([
        invoiceService.getAll().catch(() => []),
        clientService.getAll().catch(() => []),
      ]);
      setInvoices(i); setClients(c);
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);

  const clientNameById = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);

  const summary = useMemo(() => ({
    total:     invoices.length,
    paid:      invoices.filter((i) => i.status === InvoiceStatus.Pago).length,
    overdue:   invoices.filter((i) => i.status === InvoiceStatus.Atrasado).length,
    openValue: invoices.reduce((s, i) => s + Math.max(i.total - i.amountPaid, 0), 0),
  }), [invoices]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices.filter((inv) => {
      const statusOk = statusFilter === 'TODOS' || inv.status === statusFilter;
      const textOk   = !q || [inv.invoiceNumber, clientNameById.get(inv.clientId) ?? ''].some((f) => f.toLowerCase().includes(q));
      return statusOk && textOk;
    });
  }, [clientNameById, invoices, query, statusFilter]);

  const FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
    { value: 'TODOS',                    label: 'Todos'     },
    { value: InvoiceStatus.Rascunho,     label: 'Rascunho'  },
    { value: InvoiceStatus.Pendente,     label: 'Pendente'  },
    { value: InvoiceStatus.Pago,         label: 'Pago'      },
    { value: InvoiceStatus.Atrasado,     label: 'Atrasado'  },
    { value: InvoiceStatus.Cancelado,    label: 'Cancelado' },
  ];

  const detailsClientName = detailsId
    ? clientNameById.get(invoices.find((i) => i.id === detailsId)?.clientId ?? '') ?? ''
    : '';

  return (
    <>
      <MarkPaidModal invoice={markPaidInv} onClose={() => setMarkPaidInv(null)} onSaved={load} />
      <DetailsModal  invoiceId={detailsId} clientName={detailsClientName} onClose={() => setDetailsId(null)} />
      <InvoiceFormModal
        open={createOpen || !!editingInvoice}
        invoice={editingInvoice}
        clients={clients}
        onClose={() => { setCreateOpen(false); setEditingInvoice(null); }}
        onSaved={load}
      />
      <InvoiceDeleteModal
        invoice={deletingInvoice}
        onClose={() => setDeletingInvoice(null)}
        onSaved={load}
      />

      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Faturas</h1>
            <p className="text-sm text-muted-foreground">Gestão de cobranças e pagamentos</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={load} disabled={loading}>
              <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} />
              Atualizar
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)} disabled={!clients.length} title={!clients.length ? 'Cadastre um cliente antes de criar uma fatura' : undefined}>
              <Plus className="mr-2 h-4 w-4" /> Nova fatura
            </Button>
          </div>
        </div>

        {/* StatCards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Total"      value={String(summary.total)}             icon={Receipt}       />
          <StatCard label="Pagas"      value={String(summary.paid)}              icon={CheckCircle}   variant="success" />
          <StatCard label="Atrasadas"  value={String(summary.overdue)}           icon={AlertTriangle} variant="danger"  />
          <StatCard label="Em aberto"  value={formatCurrency(summary.openValue)} icon={DollarSign}    variant="warning" />
        </div>

        {/* Busca + Filtros */}
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Buscar por número da fatura ou cliente..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button onClick={() => setQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Chips de filtro */}
          <div className="flex flex-wrap gap-2">
            {FILTER_OPTIONS.map(({ value, label }) => (
              <button
                key={value}
                onClick={() => setStatusFilter(value)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                  statusFilter === value
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'border-border bg-background hover:bg-accent'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Loading */}
        {loading && (
          <div className="flex h-40 items-center justify-center gap-3">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <span className="text-sm text-muted-foreground">Carregando faturas...</span>
          </div>
        )}

        {/* Vazio */}
        {!loading && filtered.length === 0 && (
          <div className="flex h-40 flex-col items-center justify-center gap-2 text-muted-foreground">
            <Receipt className="h-8 w-8 opacity-40" />
            <p className="text-sm">
              {query || statusFilter !== 'TODOS' ? 'Nenhuma fatura encontrada para esse filtro.' : 'Nenhuma fatura cadastrada.'}
            </p>
          </div>
        )}

        {/* Grid */}
        {!loading && filtered.length > 0 && (
          <>
            <p className="text-xs text-muted-foreground">
              {filtered.length} de {invoices.length} fatura{invoices.length !== 1 ? 's' : ''}
            </p>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((invoice) => (
                <InvoiceCard
                  key={invoice.id}
                  invoice={invoice}
                  clientName={clientNameById.get(invoice.clientId) ?? 'Cliente não encontrado'}
                  onDetails={()  => setDetailsId(invoice.id)}
                  onMarkPaid={() => setMarkPaidInv(invoice)}
                  onEdit={()     => setEditingInvoice(invoice)}
                  onDelete={()   => setDeletingInvoice(invoice)}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}
