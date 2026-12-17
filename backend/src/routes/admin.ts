import express from 'express';
import prisma from '../lib/prisma';
import { authenticateToken, authorizeRoles, AuthRequest } from '../middleware/auth';

const router = express.Router();

// Todas as rotas de admin exigem autenticação + role ADMIN
router.use(authenticateToken);
router.use(authorizeRoles('ADMIN'));

/**
 * GET /api/admin/tenants
 * Lista todos os tenants com dados do prestador principal vinculado.
 */
router.get('/tenants', async (req: AuthRequest, res) => {
  try {
    const tenants = await (prisma.tenant as any).findMany({
      include: {
        users: {
          where: { role: 'PRESTADOR' },
          select: { id: true, name: true, email: true, createdAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(tenants);
  } catch (error) {
    console.error('Erro ao listar tenants:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

/**
 * GET /api/admin/tenants/pending
 * Lista apenas os tenants ainda não aprovados.
 */
router.get('/tenants/pending', async (req: AuthRequest, res) => {
  try {
    const tenants = await (prisma.tenant as any).findMany({
      where: { isApproved: false },
      include: {
        users: {
          where: { role: 'PRESTADOR' },
          select: { id: true, name: true, email: true, createdAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(tenants);
  } catch (error) {
    console.error('Erro ao listar tenants pendentes:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

/**
 * PATCH /api/admin/tenants/:id/approve
 * Aprova um tenant, liberando o prestador para usar o ERP completo.
 */
router.patch('/tenants/:id/approve', async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;

    const existing = await (prisma.tenant as any).findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Tenant não encontrado' });

    const tenant = await (prisma.tenant as any).update({
      where: { id },
      data: {
        isApproved: true,
        approvedAt: new Date(),
        approvedBy: req.user!.id,
      },
      include: {
        users: {
          where: { role: 'PRESTADOR' },
          select: { id: true, name: true, email: true },
        },
      },
    });

    res.json({ message: 'Prestador aprovado com sucesso', tenant });
  } catch (error) {
    console.error('Erro ao aprovar tenant:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

/**
 * PATCH /api/admin/tenants/:id/reject
 * Suspende/rejeita um tenant, bloqueando mutações mesmo que já estivesse aprovado.
 */
router.patch('/tenants/:id/reject', async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;

    const existing = await (prisma.tenant as any).findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Tenant não encontrado' });

    const tenant = await (prisma.tenant as any).update({
      where: { id },
      data: {
        isApproved: false,
        approvedAt: null,
        approvedBy: null,
      },
      include: {
        users: {
          where: { role: 'PRESTADOR' },
          select: { id: true, name: true, email: true },
        },
      },
    });

    res.json({ message: 'Prestador suspenso com sucesso', tenant });
  } catch (error) {
    console.error('Erro ao suspender tenant:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

/**
 * GET /api/admin/tenants/:id/dashboard
 * Retorna todas as métricas de um tenant específico para o painel do ADMIN.
 * Reutiliza a mesma lógica da rota /dashboard/metrics mas filtrada por tenantId.
 */
router.get('/tenants/:id/dashboard', async (req: AuthRequest, res) => {
  try {
    const { id: tenantId } = req.params;

    const tenant = await (prisma.tenant as any).findUnique({
      where: { id: tenantId },
      include: {
        users: {
          where: { role: 'PRESTADOR' },
          select: { id: true, name: true, email: true },
        },
      },
    });
    if (!tenant) return res.status(404).json({ error: 'Tenant não encontrado' });

    const tenantFilter = { tenantId };
    const now = new Date();
    const startOfMonth   = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endOfLastMonth   = new Date(now.getFullYear(), now.getMonth(), 0);

    const [
      invoices,
      expenses,
      projects,
      clients,
      quotes,
      currentMonthRevenue,
      lastMonthRevenue,
      currentMonthExpenses,
      pendingInvoices,
      activeProjects,
      totalClients,
    ] = await Promise.all([
      prisma.invoice.findMany({
        where: tenantFilter,
        select: { id: true, status: true, total: true, amountPaid: true, issueDate: true, createdAt: true },
      }),
      prisma.expense.findMany({
        where: tenantFilter,
        select: { id: true, amount: true, date: true, category: true },
      }),
      prisma.project.findMany({
        where: tenantFilter,
        select: { id: true, status: true },
      }),
      prisma.client.findMany({
        where: tenantFilter,
        select: { id: true },
      }),
      prisma.quote.findMany({
        where: tenantFilter,
        select: { id: true, status: true },
      }),
      prisma.invoice.aggregate({
        where: { ...tenantFilter, status: 'PAGO', createdAt: { gte: startOfMonth } },
        _sum: { total: true },
      }),
      prisma.invoice.aggregate({
        where: { ...tenantFilter, status: 'PAGO', createdAt: { gte: startOfLastMonth, lte: endOfLastMonth } },
        _sum: { total: true },
      }),
      prisma.expense.aggregate({
        where: { ...tenantFilter, date: { gte: startOfMonth } },
        _sum: { amount: true },
      }),
      prisma.invoice.count({ where: { ...tenantFilter, status: 'PENDENTE' } }),
      prisma.project.count({ where: { ...tenantFilter, status: 'EM_ANDAMENTO' } }),
      prisma.client.count({ where: tenantFilter }),
    ]);

    // Receita vs despesas dos últimos 6 meses
    const monthlyData: Array<{ key: string; label: string; revenue: number; expenses: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const monthStart = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthEnd   = new Date(now.getFullYear(), now.getMonth() - i + 1, 0);
      const key = `${monthStart.getFullYear()}-${String(monthStart.getMonth()).padStart(2, '0')}`;
      const label = monthStart.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');

      const rev = invoices
        .filter((inv) => inv.status === 'PAGO' && new Date(inv.createdAt) >= monthStart && new Date(inv.createdAt) <= monthEnd)
        .reduce((s, inv) => s + inv.total, 0);

      const exp = expenses
        .filter((e) => new Date(e.date) >= monthStart && new Date(e.date) <= monthEnd)
        .reduce((s, e) => s + e.amount, 0);

      monthlyData.push({ key, label, revenue: rev, expenses: exp });
    }

    const currentRevenue = currentMonthRevenue._sum.total ?? 0;
    const lastRevenue    = lastMonthRevenue._sum.total ?? 0;
    const revenueGrowth  = lastRevenue > 0 ? ((currentRevenue - lastRevenue) / lastRevenue) * 100 : 0;

    const totalRevenue    = invoices.filter((i) => i.status === 'PAGO').reduce((s, i) => s + i.total, 0);
    const totalExpenses   = expenses.reduce((s, e) => s + e.amount, 0);
    const totalReceived   = invoices.reduce((s, i) => s + i.amountPaid, 0);
    const openInvoices    = invoices.filter((i) => i.status === 'PENDENTE' || i.status === 'ATRASADO');
    const outstanding     = openInvoices.reduce((s, i) => s + Math.max(i.total - i.amountPaid, 0), 0);
    const lateInvoices    = invoices.filter((i) => i.status === 'ATRASADO').length;
    const approvedQuotes  = quotes.filter((q) => q.status === 'APROVADO').length;

    const projectsByStatus = {
      NAO_INICIADO:  projects.filter((p) => p.status === 'NAO_INICIADO').length,
      EM_ANDAMENTO:  projects.filter((p) => p.status === 'EM_ANDAMENTO').length,
      CONCLUIDO:     projects.filter((p) => p.status === 'CONCLUIDO').length,
    };

    res.json({
      tenant: {
        id: tenant.id,
        name: tenant.tradeName ?? tenant.name,
        email: tenant.email,
        phone: tenant.phone,
        isApproved: tenant.isApproved,
        prestador: tenant.users?.[0] ?? null,
      },
      metrics: {
        totalRevenue,
        totalExpenses,
        netProfit: totalRevenue - totalExpenses,
        outstandingRevenue: outstanding,
        totalReceived,
        openInvoices: openInvoices.length,
        lateInvoices,
        activeProjects,
        totalClients,
        approvedQuotes,
        pendingInvoices,
        projectsByStatus,
        currentMonthRevenue: currentRevenue,
        lastMonthRevenue: lastRevenue,
        revenueGrowth,
        currentMonthExpenses: currentMonthExpenses._sum.amount ?? 0,
      },
      monthlyData,
    });
  } catch (error) {
    console.error('Erro ao buscar dashboard do tenant:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

export default router;
