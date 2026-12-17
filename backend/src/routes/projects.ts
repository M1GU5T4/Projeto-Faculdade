import express from 'express';
import { z } from 'zod';
import { authenticateToken, authorizeRoles, requireApproved, AuthRequest } from '../middleware/auth';
import prisma from '../lib/prisma';

const router = express.Router();

// ─── Schemas ─────────────────────────────────────────────────────────────────

const taskSchema = z.object({
  name: z.string().min(1, 'Nome da tarefa é obrigatório'),
  isCompleted: z.boolean().default(false),
});

const projectSchema = z.object({
  name: z.string().min(2, 'Nome do projeto deve ter pelo menos 2 caracteres'),
  clientId: z.string().min(1, 'Cliente é obrigatório'),
  quoteId: z.string().optional(),
  startDate: z.string().min(1, 'Data de início é obrigatória'),
  endDate: z.string().optional(),
  status: z.enum(['NAO_INICIADO', 'EM_ANDAMENTO', 'CONCLUIDO']).optional(),
  description: z.string().optional(),
  progress: z.number().min(0).max(100).optional(),
  budget: z.number().positive().optional(),
  tasks: z.array(taskSchema).optional(),
});

const projectUpdateSchema = projectSchema.partial().extend({
  name: z.string().min(2, 'Nome do projeto deve ter pelo menos 2 caracteres'),
  clientId: z.string().min(1, 'Cliente é obrigatório'),
});

const projectExpenseSchema = z.object({
  category: z.string().min(1, 'Categoria é obrigatória'),
  description: z.string().min(1, 'Descrição é obrigatória'),
  amount: z.number().positive('Valor deve ser positivo'),
  costAmount: z.number().positive().optional(),   // custo real (confidencial)
  clientAmount: z.number().positive().optional(), // valor cobrado ao cliente
  visibleToClient: z.boolean().optional(),
  date: z.string().min(1, 'Data é obrigatória'),
  receipt: z.string().optional(),
});

const projectNoteSchema = z.object({
  title: z.string().min(1, 'Título é obrigatório'),
  content: z.string().min(1, 'Conteúdo é obrigatório'),
  type: z.enum(['GERAL', 'PROGRESSO', 'PROBLEMA', 'OBSERVACAO']).optional(),
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Calcula estatísticas derivadas de um projeto carregado com suas relações. */
function computeProjectStats(project: any) {
  const taskProgress =
    project.tasks.length > 0
      ? Math.round((project.tasks.filter((t: any) => t.isCompleted).length / project.tasks.length) * 100)
      : 0;
  const totalExpenses = project.projectExpenses.reduce((sum: number, e: any) => sum + e.amount, 0);
  const now = new Date();
  const endDate = project.endDate ? new Date(project.endDate) : null;
  const daysRemaining = endDate ? Math.ceil((endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : null;
  return { taskProgress, totalExpenses, daysRemaining, isOverdue: daysRemaining !== null && daysRemaining < 0 };
}

/**
 * Sanitiza as despesas de um projeto para o perfil CLIENTE:
 * - Remove itens com visibleToClient === false
 * - Remove os campos confidenciais costAmount e receipt
 * - Renomeia clientAmount para amount na resposta
 */
function sanitizeExpensesForClient(expenses: any[]) {
  return expenses
    .filter((e) => e.visibleToClient !== false)
    .map(({ costAmount: _cost, receipt: _receipt, clientAmount, ...rest }) => ({
      ...rest,
      amount: clientAmount, // expõe apenas o valor final de repasse
    }));
}

// ─── Middleware ───────────────────────────────────────────────────────────────

router.use(authenticateToken);

// ADMIN e PRESTADOR têm acesso pleno; CLIENTE tem acesso somente leitura (filtrado por clientId).
// As rotas de escrita aplicam authorizeRoles explicitamente.

// ─── Projects ────────────────────────────────────────────────────────────────

router.get('/', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const isClient = user.role === 'CLIENTE';

    const where: Record<string, unknown> = user.tenantId ? { tenantId: user.tenantId } : {};
    if (isClient) where.clientId = user.clientId!;

    const projects = await prisma.project.findMany({
      where,
      include: {
        client: { select: { id: true, name: true, email: true } },
        quote: { select: { id: true, quoteNumber: true, total: true, status: true } },
        tasks: true,
        projectExpenses: true,
        projectNotes: true,
        _count: { select: { tasks: true, projectExpenses: true, projectNotes: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const result = projects.map((project) => {
      const stats = computeProjectStats(project);
      const expenses = isClient ? sanitizeExpensesForClient(project.projectExpenses) : project.projectExpenses;
      return { ...project, projectExpenses: expenses, ...stats };
    });

    res.json(result);
  } catch (error) {
    console.error('Erro ao buscar projetos:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.get('/:id', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const isClient = user.role === 'CLIENTE';

    const where: Record<string, unknown> = { id: req.params.id, ...(user.tenantId ? { tenantId: user.tenantId } : {}) };
    if (isClient) where.clientId = user.clientId!;

    const project = await prisma.project.findFirst({
      where,
      include: {
        client: true,
        tasks: true,
        projectExpenses: { orderBy: { date: 'desc' } },
        projectNotes: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

    const stats = computeProjectStats(project);
    const expenses = isClient ? sanitizeExpensesForClient(project.projectExpenses) : project.projectExpenses;

    res.json({ ...project, projectExpenses: expenses, ...stats });
  } catch (error) {
    console.error('Erro ao buscar projeto:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.post('/', authorizeRoles('ADMIN', 'PRESTADOR'), requireApproved, async (req: AuthRequest, res) => {
  try {
    const data = projectSchema.parse(req.body);
    const tenantId = req.user!.tenantId!;

    const client = await prisma.client.findFirst({ where: { id: data.clientId, tenantId } });
    if (!client) return res.status(400).json({ error: 'Cliente não encontrado' });

    const project = await prisma.project.create({
      data: {
        name: data.name,
        clientId: data.clientId,
        tenantId,
        quoteId: data.quoteId || null,
        startDate: new Date(data.startDate),
        endDate: data.endDate ? new Date(data.endDate) : null,
        status: data.status || 'NAO_INICIADO',
        description: data.description,
        progress: data.progress || 0,
        budget: data.budget,
        tasks: data.tasks ? { create: data.tasks } : undefined,
      },
      include: {
        client: true,
        quote: { select: { id: true, quoteNumber: true, total: true, status: true } },
        tasks: true,
        projectExpenses: true,
        projectNotes: true,
      },
    });

    res.status(201).json(project);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors[0].message });
    console.error('Erro ao criar projeto:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.put('/:id', authorizeRoles('ADMIN', 'PRESTADOR'), requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const data = projectUpdateSchema.parse(req.body);
    const tenantId = req.user!.tenantId!;

    const existing = await prisma.project.findFirst({ where: { id, tenantId } });
    if (!existing) return res.status(404).json({ error: 'Projeto não encontrado' });

    const project = await prisma.project.update({
      where: { id },
      data: {
        name: data.name,
        clientId: data.clientId,
        quoteId: data.quoteId !== undefined ? data.quoteId : existing.quoteId,
        startDate: data.startDate ? new Date(data.startDate) : existing.startDate,
        endDate: data.endDate ? new Date(data.endDate) : existing.endDate,
        status: data.status || existing.status,
        description: data.description !== undefined ? data.description : existing.description,
        progress: data.progress !== undefined ? data.progress : existing.progress,
        budget: data.budget !== undefined ? data.budget : existing.budget,
        tasks: data.tasks ? { deleteMany: {}, create: data.tasks } : undefined,
      },
      include: { client: true, tasks: true, projectExpenses: true, projectNotes: true },
    });

    res.json(project);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors[0].message });
    console.error('Erro ao atualizar projeto:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.delete('/:id', authorizeRoles('ADMIN', 'PRESTADOR'), requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.project.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
    });
    if (!existing) return res.status(404).json({ error: 'Projeto não encontrado' });

    await prisma.project.delete({ where: { id } });
    res.json({ message: 'Projeto deletado com sucesso' });
  } catch (error) {
    console.error('Erro ao deletar projeto:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

// ─── Tasks ────────────────────────────────────────────────────────────────────

router.patch(
  '/:projectId/tasks/:taskId',
  authorizeRoles('ADMIN', 'PRESTADOR'),
  requireApproved,
  async (req: AuthRequest, res) => {
    try {
      const { projectId, taskId } = req.params;

      // Verifica ownership via tenant
      const project = await prisma.project.findFirst({
        where: { id: projectId, tenantId: req.user!.tenantId! },
      });
      if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

      const task = await prisma.task.findFirst({ where: { id: taskId, projectId } });
      if (!task) return res.status(404).json({ error: 'Tarefa não encontrada' });

      const updatedTask = await prisma.task.update({
        where: { id: taskId },
        data: { isCompleted: Boolean(req.body.isCompleted) },
      });
      res.json(updatedTask);
    } catch (error) {
      console.error('Erro ao atualizar tarefa:', error);
      res.status(500).json({ error: 'Erro interno do servidor' });
    }
  },
);

router.patch('/:id/progress', authorizeRoles('ADMIN', 'PRESTADOR'), requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const { progress } = req.body;
    if (typeof progress !== 'number' || progress < 0 || progress > 100) {
      return res.status(400).json({ error: 'Progresso deve ser um número entre 0 e 100' });
    }

    const existing = await prisma.project.findFirst({ where: { id, tenantId: req.user!.tenantId! } });
    if (!existing) return res.status(404).json({ error: 'Projeto não encontrado' });

    const project = await prisma.project.update({
      where: { id },
      data: { progress },
      include: { client: true, tasks: true, projectExpenses: true, projectNotes: true },
    });
    res.json(project);
  } catch (error) {
    console.error('Erro ao atualizar progresso:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

// ─── Project Expenses ─────────────────────────────────────────────────────────

router.get('/:id/expenses', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const isClient = user.role === 'CLIENTE';

    // Para CLIENTE, verifica que o projeto é do seu clientId
    const projectWhere: Record<string, unknown> = { id: req.params.id, tenantId: user.tenantId! };
    if (isClient) projectWhere.clientId = user.clientId!;

    const project = await prisma.project.findFirst({ where: projectWhere });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

    const expenses = await prisma.projectExpense.findMany({
      where: { projectId: project.id },
      orderBy: { date: 'desc' },
    });

    res.json(isClient ? sanitizeExpensesForClient(expenses) : expenses);
  } catch (error) {
    console.error('Erro ao buscar despesas:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.post('/:id/expenses', authorizeRoles('ADMIN', 'PRESTADOR'), requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const data = projectExpenseSchema.parse(req.body);

    const project = await prisma.project.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
    });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

    const expense = await prisma.projectExpense.create({
      data: {
        projectId: id,
        category: data.category,
        description: data.description,
        amount: data.amount,
        costAmount: data.costAmount ?? null,
        clientAmount: data.clientAmount ?? data.amount,
        visibleToClient: data.visibleToClient ?? true,
        date: new Date(data.date),
        receipt: data.receipt,
      },
    });
    res.status(201).json(expense);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors[0].message });
    console.error('Erro ao criar despesa:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.put('/:id/expenses/:expenseId', authorizeRoles('ADMIN', 'PRESTADOR'), requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id, expenseId } = req.params;
    const data = projectExpenseSchema.parse(req.body);

    const project = await prisma.project.findFirst({ where: { id, tenantId: req.user!.tenantId! } });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

    const current = await prisma.projectExpense.findFirst({ where: { id: expenseId, projectId: id } });
    if (!current) return res.status(404).json({ error: 'Despesa não encontrada' });

    const expense = await prisma.projectExpense.update({
      where: { id: expenseId },
      data: {
        category: data.category,
        description: data.description,
        amount: data.amount,
        costAmount: data.costAmount ?? current.costAmount,
        clientAmount: data.clientAmount ?? data.amount,
        visibleToClient: data.visibleToClient ?? current.visibleToClient,
        date: new Date(data.date),
        receipt: data.receipt,
      },
    });
    res.json(expense);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors[0].message });
    console.error('Erro ao atualizar despesa:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.delete('/:id/expenses/:expenseId', authorizeRoles('ADMIN', 'PRESTADOR'), requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id, expenseId } = req.params;

    const project = await prisma.project.findFirst({ where: { id, tenantId: req.user!.tenantId! } });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

    const current = await prisma.projectExpense.findFirst({ where: { id: expenseId, projectId: id } });
    if (!current) return res.status(404).json({ error: 'Despesa não encontrada' });

    await prisma.projectExpense.delete({ where: { id: expenseId } });
    res.json({ message: 'Despesa deletada com sucesso' });
  } catch (error) {
    console.error('Erro ao deletar despesa:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

// ─── Project Notes ────────────────────────────────────────────────────────────

router.get('/:id/notes', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const isClient = user.role === 'CLIENTE';

    const projectWhere: Record<string, unknown> = { id: req.params.id, tenantId: user.tenantId! };
    if (isClient) projectWhere.clientId = user.clientId!;

    const project = await prisma.project.findFirst({ where: projectWhere });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

    const notes = await prisma.projectNote.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: 'desc' },
    });
    res.json(notes);
  } catch (error) {
    console.error('Erro ao buscar anotações:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.post('/:id/notes', authorizeRoles('ADMIN', 'PRESTADOR'), requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const data = projectNoteSchema.parse(req.body);

    const project = await prisma.project.findFirst({ where: { id, tenantId: req.user!.tenantId! } });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

    const note = await prisma.projectNote.create({
      data: { projectId: id, title: data.title, content: data.content, type: data.type || 'GERAL' },
    });
    res.status(201).json(note);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors[0].message });
    console.error('Erro ao criar anotação:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.put('/:id/notes/:noteId', authorizeRoles('ADMIN', 'PRESTADOR'), requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id, noteId } = req.params;
    const data = projectNoteSchema.parse(req.body);

    const project = await prisma.project.findFirst({ where: { id, tenantId: req.user!.tenantId! } });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

    const current = await prisma.projectNote.findFirst({ where: { id: noteId, projectId: id } });
    if (!current) return res.status(404).json({ error: 'Anotação não encontrada' });

    const note = await prisma.projectNote.update({
      where: { id: noteId },
      data: { title: data.title, content: data.content, type: data.type || 'GERAL' },
    });
    res.json(note);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors[0].message });
    console.error('Erro ao atualizar anotação:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.delete('/:id/notes/:noteId', authorizeRoles('ADMIN', 'PRESTADOR'), requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id, noteId } = req.params;

    const project = await prisma.project.findFirst({ where: { id, tenantId: req.user!.tenantId! } });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

    const current = await prisma.projectNote.findFirst({ where: { id: noteId, projectId: id } });
    if (!current) return res.status(404).json({ error: 'Anotação não encontrada' });

    await prisma.projectNote.delete({ where: { id: noteId } });
    res.json({ message: 'Anotação deletada com sucesso' });
  } catch (error) {
    console.error('Erro ao deletar anotação:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

// ─── Report ───────────────────────────────────────────────────────────────────

router.get('/:id/report', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const isClient = user.role === 'CLIENTE';

    const projectWhere: Record<string, unknown> = { id: req.params.id, tenantId: user.tenantId! };
    if (isClient) projectWhere.clientId = user.clientId!;

    const project = await prisma.project.findFirst({
      where: projectWhere,
      include: { client: true, tasks: true, projectExpenses: true, projectNotes: true, quote: true },
    });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

    const stats = computeProjectStats(project);
    const expenses = isClient ? sanitizeExpensesForClient(project.projectExpenses) : project.projectExpenses;

    res.json({ ...project, projectExpenses: expenses, ...stats, statistics: stats });
  } catch (error) {
    console.error('Erro ao gerar relatório do projeto:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

export default router;
