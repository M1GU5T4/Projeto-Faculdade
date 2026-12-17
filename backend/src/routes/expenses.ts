import express from 'express';
import { z } from 'zod';
import { Prisma, PrismaClient } from '@prisma/client';
import { authenticateToken, authorizeRoles, requireApproved, AuthRequest } from '../middleware/auth';
import prisma from '../lib/prisma';

const router = express.Router();

const expenseSchema = z.object({
  category: z.string().min(1, 'Categoria é obrigatória'),
  description: z.string().min(2, 'Descrição deve ter pelo menos 2 caracteres'),
  amount: z.number().positive('Valor deve ser positivo'),
  date: z.string().min(1, 'Data inválida'),
  invoiceId: z.string().optional(),
  projectId: z.string().optional(), // vínculo opcional com projeto
});

/** Include padrão: fatura e projeto vinculados */
const EXPENSE_INCLUDE = {
  invoice: {
    select: {
      id: true,
      invoiceNumber: true,
      client: { select: { name: true } },
    },
  },
  project: { select: { id: true, name: true } },
} as const;

/**
 * Sincroniza o registro da despesa dentro do projeto (project_expenses):
 * - com projectId  → cria/atualiza o lançamento no projeto
 * - sem projectId  → remove o lançamento existente (despesa avulsa)
 */
async function syncProjectExpense(
  db: Prisma.TransactionClient | PrismaClient,
  expenseId: string,
  projectId: string | null | undefined,
  fields: { category: string; description: string; amount: number; date: Date },
) {
  const mirror = await db.projectExpense.findFirst({ where: { expenseId } });

  if (!projectId) {
    if (mirror) await db.projectExpense.delete({ where: { id: mirror.id } });
    return;
  }

  const data = {
    projectId,
    category: fields.category,
    description: fields.description,
    amount: fields.amount,
    clientAmount: fields.amount,
    date: fields.date,
  };

  if (mirror) {
    await db.projectExpense.update({ where: { id: mirror.id }, data });
  } else {
    await db.projectExpense.create({ data: { ...data, expenseId } });
  }
}

router.use(authenticateToken);
router.use(authorizeRoles('ADMIN', 'PRESTADOR'));


router.get('/', async (req: AuthRequest, res) => {
  try {
    const { category, startDate, endDate } = req.query;
    const { tenantId } = req.user!;

    const where: any = tenantId ? { tenantId } : {};

    if (category) where.category = category;
    if (startDate || endDate) {
      where.date = {};
      if (startDate) where.date.gte = new Date(startDate as string);
      if (endDate)   where.date.lte = new Date(endDate as string);
    }

    const expenses = await prisma.expense.findMany({
      where,
      include: EXPENSE_INCLUDE,
      orderBy: { date: 'desc' },
    });

    res.json(expenses);
  } catch (error) {
    console.error('Erro ao buscar despesas:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.get('/reports/by-category', async (req: AuthRequest, res) => {
  try {
    const { startDate, endDate } = req.query;

    const where: any = { tenantId: req.user!.tenantId! };

    if (startDate || endDate) {
      where.date = {};
      if (startDate) where.date.gte = new Date(startDate as string);
      if (endDate)   where.date.lte = new Date(endDate as string);
    }

    const expensesByCategory = await prisma.expense.groupBy({
      by: ['category'],
      where,
      _sum: { amount: true },
      _count: { category: true },
    });

    res.json(expensesByCategory);
  } catch (error) {
    console.error('Erro ao gerar relatório de despesas:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.get('/:id', async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;

    const expense = await prisma.expense.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
      include: {
        invoice: { include: { client: true } },
        project: { select: { id: true, name: true } },
      },
    });

    if (!expense) return res.status(404).json({ error: 'Despesa não encontrada' });

    res.json(expense);
  } catch (error) {
    console.error('Erro ao buscar despesa:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.post('/', requireApproved, async (req: AuthRequest, res) => {
  try {
    const data = expenseSchema.parse(req.body);
    const tenantId = req.user!.tenantId;

    if (data.invoiceId) {
      const invoice = await prisma.invoice.findFirst({
        where: { id: data.invoiceId, tenantId: tenantId! },
      });
      if (!invoice) return res.status(400).json({ error: 'Fatura não encontrada' });
    }

    // Vínculo opcional: projeto precisa pertencer ao mesmo tenant
    if (data.projectId) {
      const projectWhere: { id: string; tenantId?: string } = { id: data.projectId };
      if (tenantId) projectWhere.tenantId = tenantId;
      const project = await prisma.project.findFirst({ where: projectWhere });
      if (!project) return res.status(400).json({ error: 'Projeto não encontrado' });
    }

    const date = new Date(data.date);

    const expense = await prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          category: data.category,
          description: data.description,
          amount: data.amount,
          date,
          invoiceId: data.invoiceId,
          projectId: data.projectId,
          tenantId: tenantId!,
        },
        include: EXPENSE_INCLUDE,
      });

      // Registra a despesa nos lançamentos do projeto vinculado
      await syncProjectExpense(tx, created.id, data.projectId, {
        category: data.category,
        description: data.description,
        amount: data.amount,
        date,
      });

      return created;
    });

    res.status(201).json(expense);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error('Erro ao criar despesa:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.put('/:id', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const data = expenseSchema.parse(req.body);

    const existing = await prisma.expense.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
    });
    if (!existing) return res.status(404).json({ error: 'Despesa não encontrada' });

    if (data.invoiceId) {
      const invoice = await prisma.invoice.findFirst({
        where: { id: data.invoiceId, tenantId: req.user!.tenantId! },
      });
      if (!invoice) return res.status(400).json({ error: 'Fatura não encontrada' });
    }

    if (data.projectId) {
      const projectWhere: { id: string; tenantId?: string } = { id: data.projectId };
      if (req.user!.tenantId) projectWhere.tenantId = req.user!.tenantId;
      const project = await prisma.project.findFirst({ where: projectWhere });
      if (!project) return res.status(400).json({ error: 'Projeto não encontrado' });
    }

    const date = new Date(data.date);

    const expense = await prisma.$transaction(async (tx) => {
      const updated = await tx.expense.update({
        where: { id },
        data: {
          category: data.category,
          description: data.description,
          amount: data.amount,
          date,
          invoiceId: data.invoiceId,
          // null explícito para desvincular (undefined manteria o valor antigo)
          projectId: data.projectId ?? null,
        },
        include: EXPENSE_INCLUDE,
      });

      await syncProjectExpense(tx, id, data.projectId, {
        category: data.category,
        description: data.description,
        amount: data.amount,
        date,
      });

      return updated;
    });

    res.json(expense);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error('Erro ao atualizar despesa:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.delete('/:id', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.expense.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
    });
    if (!existing) return res.status(404).json({ error: 'Despesa não encontrada' });

    await prisma.$transaction([
      // Remove o registro da despesa nos lançamentos do projeto
      prisma.projectExpense.deleteMany({ where: { expenseId: id } }),
      prisma.expense.delete({ where: { id } }),
    ]);

    res.json({ message: 'Despesa deletada com sucesso' });
  } catch (error) {
    console.error('Erro ao deletar despesa:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

export default router;
