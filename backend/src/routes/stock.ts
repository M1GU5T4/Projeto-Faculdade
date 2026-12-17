import express from 'express';
import { z } from 'zod';
import { authenticateToken, authorizeRoles, requireApproved, AuthRequest } from '../middleware/auth';
import prisma from '../lib/prisma';

const router = express.Router();

// ─── Schemas ────────────────────────────────────────────────────────────────

const nullableTrimmedString = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (typeof v !== 'string' ? undefined : v.trim() || undefined));

const stockCategorySchema = z.object({
  name: z.string().trim().min(1, 'Nome da categoria é obrigatório'),
  description: nullableTrimmedString,
});

const stockItemSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome do item é obrigatório'),
    description: nullableTrimmedString,
    categoryId: z.string().trim().min(1, 'Categoria é obrigatória'),
    type: z.string().trim().min(1, 'Tipo é obrigatório'),
    unit: z.string().trim().min(1, 'Unidade é obrigatória'),
    price: z.coerce.number().min(0, 'Preço não pode ser negativo'),
    quantity: z.coerce.number().min(0, 'Quantidade não pode ser negativa').optional(),
    minStock: z.coerce.number().min(0).optional(),
    maxStock: z.coerce.number().min(0).optional(),
    barcode: nullableTrimmedString,
    supplier: nullableTrimmedString,
    location: nullableTrimmedString,
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (typeof data.minStock === 'number' && typeof data.maxStock === 'number' && data.maxStock < data.minStock) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['maxStock'], message: 'Estoque máximo não pode ser menor que o mínimo' });
    }
  });

const stockMovementSchema = z.object({
  itemId: z.string().trim().min(1, 'Item é obrigatório'),
  type: z.enum(['ENTRADA', 'SAIDA', 'AJUSTE', 'TRANSFERENCIA']),
  quantity: z.coerce.number().positive('Quantidade deve ser positiva'),
  unitPrice: z.coerce.number().min(0).optional(),
  reason: nullableTrimmedString,
  reference: nullableTrimmedString,
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

const handleStockError = (res: express.Response, error: unknown, context: string) => {
  if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors[0].message });
  if (typeof error === 'object' && error !== null && 'code' in error) {
    if ((error as any).code === 'P2002') return res.status(400).json({ error: 'Já existe um registro com esses dados' });
    if ((error as any).code === 'P2025') return res.status(404).json({ error: 'Registro não encontrado' });
  }
  console.error(context, error);
  return res.status(500).json({ error: 'Erro interno do servidor' });
};

const normalizeStockItemData = (data: z.infer<typeof stockItemSchema>) => ({
  ...data,
  type: data.type.toUpperCase().replace(/\s+/g, '_'),
  unit: data.unit.toUpperCase().trim(),
  quantity: data.quantity ?? 0,
  minStock: typeof data.minStock === 'number' ? data.minStock : null,
  maxStock: typeof data.maxStock === 'number' ? data.maxStock : null,
  barcode: data.barcode ?? null,
  supplier: data.supplier ?? null,
  location: data.location ?? null,
});

// ─── Middleware ───────────────────────────────────────────────────────────────

router.use(authenticateToken);
router.use(authorizeRoles('ADMIN', 'PRESTADOR'));

// ─── Categories ───────────────────────────────────────────────────────────────

router.get('/categories', async (req: AuthRequest, res) => {
  try {
    const categories = await prisma.stockCategory.findMany({
      where: { tenantId: req.user!.tenantId! },
      include: { _count: { select: { items: true } } },
      orderBy: { name: 'asc' },
    });
    res.json(categories);
  } catch (error) {
    console.error('Erro ao buscar categorias:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.post('/categories', requireApproved, async (req: AuthRequest, res) => {
  try {
    const data = stockCategorySchema.parse(req.body);
    const category = await prisma.stockCategory.create({
      data: { ...data, tenantId: req.user!.tenantId! },
      include: { _count: { select: { items: true } } },
    });
    res.status(201).json(category);
  } catch (error) {
    return handleStockError(res, error, 'Erro ao criar categoria:');
  }
});

router.put('/categories/:id', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const data = stockCategorySchema.parse(req.body);

    const existing = await prisma.stockCategory.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
    });
    if (!existing) return res.status(404).json({ error: 'Categoria não encontrada' });

    const category = await prisma.stockCategory.update({
      where: { id },
      data,
      include: { _count: { select: { items: true } } },
    });
    res.json(category);
  } catch (error) {
    return handleStockError(res, error, 'Erro ao atualizar categoria:');
  }
});

router.delete('/categories/:id', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.stockCategory.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
    });
    if (!existing) return res.status(404).json({ error: 'Categoria não encontrada' });

    const itemCount = await prisma.stockItem.count({ where: { categoryId: id } });
    if (itemCount > 0) {
      return res.status(400).json({ error: `Não é possível excluir a categoria. Há ${itemCount} item(ns) vinculado(s).` });
    }

    await prisma.stockCategory.delete({ where: { id } });
    res.json({ message: 'Categoria excluída com sucesso' });
  } catch (error) {
    return handleStockError(res, error, 'Erro ao excluir categoria:');
  }
});

// ─── Items ────────────────────────────────────────────────────────────────────

router.get('/items', async (req: AuthRequest, res) => {
  try {
    const { categoryId, type, lowStock, search, availableOnly } = req.query;
    const tenantId = req.user!.tenantId!;

    const where: Record<string, unknown> = { tenantId };

    if (availableOnly === 'true') {
      where.isActive = true;
      where.quantity = { gt: 0 };
    }
    if (categoryId) where.categoryId = categoryId as string;
    if (type) where.type = type as string;
    if (search) {
      where.OR = [
        { name: { contains: search as string } },
        { description: { contains: search as string } },
        { barcode: { contains: search as string } },
      ];
    }

    const items = await prisma.stockItem.findMany({
      where,
      include: { category: true, movements: { take: 1, orderBy: { createdAt: 'desc' } } },
      orderBy: { name: 'asc' },
    });

    const enriched = items.map((item) => ({
      ...item,
      totalValue: item.quantity * item.price,
      isLowStock: item.minStock ? item.quantity <= item.minStock : false,
      lastMovement: item.movements[0] || null,
    }));

    res.json(lowStock === 'true' ? enriched.filter((i) => i.isLowStock) : enriched);
  } catch (error) {
    console.error('Erro ao buscar itens:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.get('/items/:id', async (req: AuthRequest, res) => {
  try {
    const item = await prisma.stockItem.findFirst({
      where: { id: req.params.id, tenantId: req.user!.tenantId! },
      include: { category: true, movements: { orderBy: { createdAt: 'desc' }, take: 10 } },
    });
    if (!item) return res.status(404).json({ error: 'Item não encontrado' });

    res.json({ ...item, totalValue: item.quantity * item.price, isLowStock: item.minStock ? item.quantity <= item.minStock : false });
  } catch (error) {
    return handleStockError(res, error, 'Erro ao buscar item:');
  }
});

router.post('/items', requireApproved, async (req: AuthRequest, res) => {
  try {
    const data = normalizeStockItemData(stockItemSchema.parse(req.body));
    const tenantId = req.user!.tenantId!;

    const category = await prisma.stockCategory.findFirst({ where: { id: data.categoryId, tenantId } });
    if (!category) return res.status(400).json({ error: 'Categoria não encontrada' });

    const item = await prisma.stockItem.create({
      data: { ...data, tenantId, isActive: data.isActive !== false },
      include: { category: true },
    });
    res.status(201).json(item);
  } catch (error) {
    return handleStockError(res, error, 'Erro ao criar item:');
  }
});

router.put('/items/:id', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const data = normalizeStockItemData(stockItemSchema.parse(req.body));
    const tenantId = req.user!.tenantId!;

    const existing = await prisma.stockItem.findFirst({ where: { id, tenantId } });
    if (!existing) return res.status(404).json({ error: 'Item não encontrado' });

    const category = await prisma.stockCategory.findFirst({ where: { id: data.categoryId, tenantId } });
    if (!category) return res.status(400).json({ error: 'Categoria não encontrada' });

    const item = await prisma.stockItem.update({ where: { id }, data, include: { category: true } });
    res.json(item);
  } catch (error) {
    return handleStockError(res, error, 'Erro ao atualizar item:');
  }
});

router.delete('/items/:id', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.stockItem.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
    });
    if (!existing) return res.status(404).json({ error: 'Item não encontrado' });

    await prisma.stockItem.delete({ where: { id } });
    res.json({ message: 'Item excluído com sucesso' });
  } catch (error) {
    return handleStockError(res, error, 'Erro ao excluir item:');
  }
});

// ─── Movements ────────────────────────────────────────────────────────────────

router.get('/movements', async (req: AuthRequest, res) => {
  try {
    const { itemId, type, startDate, endDate } = req.query;
    const tenantId = req.user!.tenantId!;

    // Apenas movimentos de itens do próprio tenant
    const where: Record<string, unknown> = { item: { tenantId } };
    if (itemId) where.itemId = itemId as string;
    if (type) where.type = type as string;
    if (startDate || endDate) {
      const createdAt: Record<string, Date> = {};
      if (startDate) createdAt.gte = new Date(startDate as string);
      if (endDate)   createdAt.lte = new Date(endDate as string);
      where.createdAt = createdAt;
    }

    const movements = await prisma.stockMovement.findMany({
      where,
      include: { item: { include: { category: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json(movements);
  } catch (error) {
    console.error('Erro ao buscar movimentações:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.post('/movements', requireApproved, async (req: AuthRequest, res) => {
  try {
    const data = stockMovementSchema.parse(req.body);
    const tenantId = req.user!.tenantId!;

    const item = await prisma.stockItem.findFirst({ where: { id: data.itemId, tenantId } });
    if (!item) return res.status(400).json({ error: 'Item não encontrado' });

    let newQuantity = item.quantity;
    switch (data.type) {
      case 'ENTRADA':
        newQuantity += data.quantity;
        break;
      case 'SAIDA':
      case 'TRANSFERENCIA':
        newQuantity -= data.quantity;
        if (newQuantity < 0) return res.status(400).json({ error: 'Quantidade insuficiente em estoque' });
        break;
      case 'AJUSTE':
        newQuantity = data.quantity;
        break;
    }

    const unitPrice = typeof data.unitPrice === 'number' ? data.unitPrice : item.price;
    const totalValue = data.quantity * unitPrice;

    const result = await prisma.$transaction(async (tx) => {
      const movement = await tx.stockMovement.create({
        data: { ...data, unitPrice, totalValue, userId: req.user!.id },
        include: { item: { include: { category: true } } },
      });
      await tx.stockItem.update({ where: { id: data.itemId }, data: { quantity: newQuantity } });
      return movement;
    });

    res.status(201).json(result);
  } catch (error) {
    return handleStockError(res, error, 'Erro ao criar movimentação:');
  }
});

// ─── Reports ─────────────────────────────────────────────────────────────────

router.get('/reports/stock', async (req: AuthRequest, res) => {
  try {
    const tenantId = req.user!.tenantId!;

    const items = await prisma.stockItem.findMany({
      where: { tenantId, isActive: true },
      include: { category: true },
    });

    const totalItems = items.length;
    const totalValue = items.reduce((sum, item) => sum + item.quantity * item.price, 0);
    const lowStockItems = items.filter((item) => (item.minStock ? item.quantity <= item.minStock : false));

    const byCategory = items.reduce((acc, item) => {
      const cat = item.category.name;
      if (!acc[cat]) acc[cat] = { count: 0, value: 0, items: [] as typeof items };
      acc[cat].count++;
      acc[cat].value += item.quantity * item.price;
      acc[cat].items.push(item);
      return acc;
    }, {} as Record<string, { count: number; value: number; items: typeof items }>);

    const byType = items.reduce((acc, item) => {
      if (!acc[item.type]) acc[item.type] = { count: 0, value: 0 };
      acc[item.type].count++;
      acc[item.type].value += item.quantity * item.price;
      return acc;
    }, {} as Record<string, { count: number; value: number }>);

    res.json({
      summary: { totalItems, totalValue, lowStockCount: lowStockItems.length, categoriesCount: Object.keys(byCategory).length },
      byCategory,
      byType,
      lowStockItems: lowStockItems.map((item) => ({ ...item, totalValue: item.quantity * item.price, isLowStock: true })),
    });
  } catch (error) {
    console.error('Erro ao gerar relatório de estoque:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.get('/reports/movements', async (req: AuthRequest, res) => {
  try {
    const { startDate, endDate } = req.query;
    const tenantId = req.user!.tenantId!;

    const where: Record<string, unknown> = { item: { tenantId } };
    if (startDate || endDate) {
      const createdAt: Record<string, Date> = {};
      if (startDate) createdAt.gte = new Date(startDate as string);
      if (endDate)   createdAt.lte = new Date(endDate as string);
      where.createdAt = createdAt;
    }

    const movements = await prisma.stockMovement.findMany({
      where,
      include: { item: { include: { category: true } } },
    });

    const byType = movements.reduce((acc, m) => {
      if (!acc[m.type]) acc[m.type] = { count: 0, totalQuantity: 0, totalValue: 0 };
      acc[m.type].count++;
      acc[m.type].totalQuantity += m.quantity;
      acc[m.type].totalValue += m.totalValue || 0;
      return acc;
    }, {} as Record<string, { count: number; totalQuantity: number; totalValue: number }>);

    res.json({
      summary: { totalMovements: movements.length, totalValue: movements.reduce((s, m) => s + (m.totalValue || 0), 0) },
      byType,
      movements: movements.slice(0, 50),
    });
  } catch (error) {
    console.error('Erro ao gerar relatório de movimentações:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

export default router;
