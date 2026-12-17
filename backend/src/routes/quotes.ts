import express from 'express';
import { z } from 'zod';
import { authenticateToken, authorizeRoles, requireApproved, AuthRequest } from '../middleware/auth';
import prisma from '../lib/prisma';
import PDFDocument from 'pdfkit';

const router = express.Router();

const lineItemSchema = z.object({
  stockItemId: z.string().nullable().optional(),
  description: z.string().min(1, 'Descrição é obrigatória'),
  quantity: z.number().positive('Quantidade deve ser positiva'),
  unitPrice: z.number().positive('Preço unitário deve ser positivo'),
  total: z.number().min(0).optional(),
});

const quoteSchema = z.object({
  quoteNumber: z.string().min(1, 'Número do orçamento é obrigatório'),
  clientId: z.string().min(1, 'Cliente é obrigatório'),
  issueDate: z.string().min(1, 'Data de emissão é obrigatória'),
  expiryDate: z.string().min(1, 'Data de expiração é obrigatória'),
  lineItems: z.array(lineItemSchema).min(1, 'Pelo menos um item é obrigatório'),
  tax: z.number().min(0, 'Taxa não pode ser negativa').optional(),
  status: z.enum(['RASCUNHO', 'ENVIADO', 'APROVADO', 'REJEITADO']).optional(),
  notes: z.string().nullable().optional(),
});

const projectConversionSchema = z.object({
  projectName: z.string().min(2).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  description: z.string().optional(),
  budget: z.number().positive().optional(),
  progress: z.number().min(0).max(100).optional(),
});

router.use(authenticateToken);
router.use(authorizeRoles('ADMIN', 'PRESTADOR'));

router.get('/', async (req: AuthRequest, res) => {
  try {
    const { tenantId } = req.user!;
    const quotes = await prisma.quote.findMany({
      where: tenantId ? { tenantId } : {},
      include: {
        client: { select: { id: true, name: true, email: true } },
        lineItems: { include: { stockItem: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(quotes);
  } catch (error) {
    console.error('Erro ao buscar orçamentos:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.get('/approved', async (req: AuthRequest, res) => {
  try {
    const { tenantId } = req.user!;
    const approvedQuotes = await prisma.quote.findMany({
      where: {
        ...(tenantId ? { tenantId } : {}),
        status: 'APROVADO',
        invoices: { none: {} },
      },
      include: {
        client: { select: { id: true, name: true, email: true } },
        lineItems: { include: { stockItem: true } },
        _count: { select: { invoices: true, projects: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(approvedQuotes);
  } catch (error) {
    console.error('Erro ao buscar orçamentos aprovados:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.get('/:id', async (req: AuthRequest, res) => {
  try {
    const quote = await prisma.quote.findFirst({
      where: { id: req.params.id, tenantId: req.user!.tenantId! },
      include: {
        client: true,
        lineItems: { include: { stockItem: true } },
      },
    });
    if (!quote) return res.status(404).json({ error: 'Orçamento não encontrado' });
    res.json(quote);
  } catch (error) {
    console.error('Erro ao buscar orçamento:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.post('/', requireApproved, async (req: AuthRequest, res) => {
  try {
    const data = quoteSchema.parse(req.body);
    const tenantId = req.user!.tenantId!;

    const client = await prisma.client.findFirst({ where: { id: data.clientId, tenantId } });
    if (!client) return res.status(400).json({ error: 'Cliente não encontrado' });

    const existingQuote = await prisma.quote.findUnique({ where: { quoteNumber: data.quoteNumber } });
    if (existingQuote) return res.status(400).json({ error: 'Número do orçamento já existe' });

    // Valida disponibilidade de estoque pertencente ao tenant
    const requestedStock = new Map<string, number>();
    for (const item of data.lineItems) {
      if (item.stockItemId) {
        requestedStock.set(item.stockItemId, (requestedStock.get(item.stockItemId) || 0) + item.quantity);
      }
    }

    if (requestedStock.size > 0) {
      const stockItems = await prisma.stockItem.findMany({
        where: { id: { in: [...requestedStock.keys()] }, tenantId, isActive: true, quantity: { gt: 0 } },
        select: { id: true, quantity: true },
      });
      const availableById = new Map(stockItems.map((item) => [item.id, item.quantity]));
      const hasUnavailable = [...requestedStock].some(([id, qty]) => (availableById.get(id) ?? 0) < qty);
      if (hasUnavailable) {
        return res.status(400).json({ error: 'Um ou mais itens estão inativos ou sem quantidade suficiente em estoque.' });
      }
    }

    const subtotal = data.lineItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const tax = data.tax || 0;
    const total = subtotal + tax;

    const quote = await prisma.quote.create({
      data: {
        quoteNumber: data.quoteNumber,
        clientId: data.clientId,
        tenantId,
        issueDate: new Date(data.issueDate),
        expiryDate: new Date(data.expiryDate),
        subtotal,
        tax,
        total,
        status: data.status || 'RASCUNHO',
        notes: data.notes || null,
        lineItems: {
          create: data.lineItems.map((item) => ({
            stockItemId: item.stockItemId || null,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            total: item.quantity * item.unitPrice,
          })),
        },
      },
      include: { client: true, lineItems: { include: { stockItem: true } } },
    });

    res.status(201).json(quote);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error('Erro ao criar orçamento:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.put('/:id', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const data = quoteSchema.parse(req.body);
    const tenantId = req.user!.tenantId!;

    const existing = await prisma.quote.findFirst({ where: { id, tenantId } });
    if (!existing) return res.status(404).json({ error: 'Orçamento não encontrado' });

    const subtotal = data.lineItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const tax = data.tax || 0;
    const total = subtotal + tax;

    const quote = await prisma.quote.update({
      where: { id },
      data: {
        quoteNumber: data.quoteNumber,
        clientId: data.clientId,
        issueDate: new Date(data.issueDate),
        expiryDate: new Date(data.expiryDate),
        subtotal,
        tax,
        total,
        status: data.status || existing.status,
        notes: data.notes || null,
        lineItems: {
          deleteMany: {},
          create: data.lineItems.map((item) => ({
            stockItemId: item.stockItemId || null,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            total: item.quantity * item.unitPrice,
          })),
        },
      },
      include: { client: true, lineItems: { include: { stockItem: true } } },
    });

    res.json(quote);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error('Erro ao atualizar orçamento:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.delete('/:id', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.quote.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
    });
    if (!existing) return res.status(404).json({ error: 'Orçamento não encontrado' });

    // Faturas e projetos referenciam o orçamento por FK — bloqueia exclusão nesses casos
    const [invoiceCount, projectCount] = await Promise.all([
      prisma.invoice.count({ where: { quoteId: id } }),
      prisma.project.count({ where: { quoteId: id } }),
    ]);
    if (invoiceCount > 0 || projectCount > 0) {
      const vinculos = [
        invoiceCount > 0 ? `${invoiceCount} fatura(s)` : null,
        projectCount > 0 ? `${projectCount} projeto(s)` : null,
      ].filter(Boolean).join(' e ');
      return res.status(400).json({ error: `Este orçamento possui ${vinculos} vinculado(s). Exclua-os antes de excluir o orçamento.` });
    }

    await prisma.quote.delete({ where: { id } });

    res.json({ message: 'Orçamento deletado com sucesso' });
  } catch (error) {
    console.error('Erro ao deletar orçamento:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

router.get('/:id/pdf', async (req: AuthRequest, res) => {
  try {
    const quote = await prisma.quote.findFirst({
      where: { id: req.params.id, tenantId: req.user!.tenantId! },
      include: { client: true, lineItems: { include: { stockItem: true } } },
    });
    if (!quote) return res.status(404).json({ error: 'Orçamento não encontrado' });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="orcamento-${quote.quoteNumber}.pdf"`);

    const doc = new PDFDocument({ margin: 50 });
    doc.pipe(res);

    const formatCurrency = (v: number) =>
      new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
    const formatDate = (d: Date) => new Intl.DateTimeFormat('pt-BR').format(new Date(d));

    let y = 50;

    doc.rect(50, y, 80, 60).stroke().fontSize(10).text('LOGO', 70, y + 25);
    doc.fontSize(20).font('Helvetica-Bold').text('HE SEGURANÇA ELETRÔNICA', 150, y);
    doc.fontSize(10).font('Helvetica')
      .text('Rua Fictícia, 123, Centro, Cidade-UF', 150, y + 25)
      .text('Telefone: (XX) 99999-9999 | Email: contato@heseguranca.com', 150, y + 40)
      .text('CNPJ: XX.XXX.XXX/0001-XX', 150, y + 55);
    y += 100;

    doc.fontSize(24).font('Helvetica-Bold').text('ORÇAMENTO', 50, y, { align: 'center' });
    y += 40;

    doc.fontSize(12).font('Helvetica')
      .text(`Nº: ${quote.quoteNumber}`, 50, y)
      .text(`Status: ${quote.status}`, 400, y);
    y += 30;

    doc.moveTo(50, y).lineTo(550, y).stroke();
    y += 20;

    doc.fontSize(14).font('Helvetica-Bold').text('CLIENTE', 50, y);
    y += 20;
    doc.fontSize(11).font('Helvetica').text(`Nome: ${quote.client.name}`, 50, y);
    if (quote.client.address) { y += 15; doc.text(`Endereço: ${quote.client.address}`, 50, y); }
    y += 15;
    doc.text(`Email: ${quote.client.email}`, 50, y);
    if (quote.client.phone) doc.text(`Telefone: ${quote.client.phone}`, 300, y);
    y += 30;

    doc.fontSize(14).font('Helvetica-Bold').text('DETALHES DO ORÇAMENTO', 50, y);
    y += 20;
    doc.fontSize(11).font('Helvetica')
      .text(`Data de Emissão: ${formatDate(quote.issueDate)}`, 50, y)
      .text(`Data de Validade: ${formatDate(quote.expiryDate)}`, 300, y);
    y += 30;

    doc.fontSize(14).font('Helvetica-Bold').text('ITENS DO ORÇAMENTO', 50, y);
    y += 20;

    doc.fontSize(10).font('Helvetica-Bold')
      .text('DESCRIÇÃO', 50, y)
      .text('QTD.', 300, y)
      .text('PREÇO UNIT.', 380, y)
      .text('TOTAL', 480, y);
    y += 15;
    doc.moveTo(50, y).lineTo(550, y).stroke();
    y += 10;

    doc.font('Helvetica').fontSize(9);
    quote.lineItems.forEach((item, index) => {
      if (y > 700) { doc.addPage(); y = 50; }
      const desc = doc.widthOfString(item.description) > 240 ? item.description.substring(0, 40) + '...' : item.description;
      doc.text(desc, 50, y, { width: 240 })
        .text(item.quantity.toString(), 300, y)
        .text(formatCurrency(item.unitPrice), 380, y)
        .text(formatCurrency(item.total), 480, y);
      y += 20;
      if (index < quote.lineItems.length - 1) {
        doc.moveTo(50, y - 5).lineTo(550, y - 5).strokeColor('#E5E5E5').stroke().strokeColor('#000000');
      }
    });

    y += 10;
    doc.moveTo(50, y).lineTo(550, y).stroke();
    y += 20;

    doc.fontSize(11).font('Helvetica').text('Subtotal:', 400, y).text(formatCurrency(quote.subtotal), 480, y);
    if (quote.tax > 0) { y += 15; doc.text('Taxas/Impostos:', 400, y).text(formatCurrency(quote.tax), 480, y); }
    y += 15;
    doc.fontSize(14).font('Helvetica-Bold').text('TOTAL GERAL:', 400, y).text(formatCurrency(quote.total), 480, y);
    y += 40;

    if (quote.notes?.trim()) {
      doc.fontSize(14).font('Helvetica-Bold').text('OBSERVAÇÕES E CONDIÇÕES', 50, y);
      y += 20;
      doc.fontSize(10).font('Helvetica').text(quote.notes, 50, y, { width: 500, align: 'justify' });
      y += 60;
    }

    if (y > 720) { doc.addPage(); y = 50; }
    doc.moveTo(50, 730).lineTo(550, 730).stroke();
    doc.fontSize(10).font('Helvetica-Oblique').text('Agradecemos a sua preferência!', 50, 750, { align: 'center' });
    doc.fontSize(8).font('Helvetica').text('Página 1 de 1', 50, 765, { align: 'right' });

    doc.end();
  } catch (error) {
    console.error('Erro ao gerar PDF do orçamento:', error);
    res.status(500).json({ error: 'Erro interno ao gerar PDF' });
  }
});

router.post('/:id/convert-to-project', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const { projectName, startDate, endDate, description, budget, progress } =
      projectConversionSchema.parse(req.body);
    const tenantId = req.user!.tenantId!;

    const quote = await prisma.quote.findFirst({
      where: { id, tenantId },
      include: { client: true, lineItems: { include: { stockItem: true } } },
    });
    if (!quote) return res.status(404).json({ error: 'Orçamento não encontrado' });
    if (quote.status !== 'APROVADO') {
      return res.status(400).json({ error: 'Apenas orçamentos aprovados podem ser convertidos em projetos' });
    }

    const existingProject = await prisma.project.findFirst({ where: { quoteId: id } });
    if (existingProject) {
      return res.status(400).json({ error: 'Este orçamento já foi convertido em projeto', projectId: existingProject.id });
    }

    const project = await prisma.project.create({
      data: {
        name: projectName || `Projeto - ${quote.quoteNumber}`,
        clientId: quote.clientId,
        tenantId,
        quoteId: quote.id,
        startDate: new Date(startDate || new Date()),
        endDate: endDate ? new Date(endDate) : null,
        status: progress === 100 ? 'CONCLUIDO' : (progress ?? 0) > 0 ? 'EM_ANDAMENTO' : 'NAO_INICIADO',
        description: description || quote.notes || `Projeto criado a partir do orçamento ${quote.quoteNumber}`,
        budget: budget ?? quote.total,
        progress: progress ?? 0,
        tasks: {
          create: quote.lineItems.map((item) => ({
            name: `${item.description} (${item.quantity} ${item.stockItem?.unit || 'un'})`,
            isCompleted: false,
          })),
        },
      },
      include: { client: true, quote: true, tasks: true, projectExpenses: true, projectNotes: true },
    });

    await prisma.projectNote.create({
      data: {
        projectId: project.id,
        title: 'Projeto Criado',
        type: 'GERAL',
        content: `Projeto criado automaticamente a partir do orçamento ${quote.quoteNumber}. Valor total: R$ ${quote.total.toFixed(2)}`,
      },
    });

    res.json({ message: 'Orçamento convertido em projeto com sucesso', project });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error('Erro ao converter orçamento em projeto:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

export default router;
