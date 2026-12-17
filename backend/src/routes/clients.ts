import express from 'express';
import { z } from 'zod';
import { randomBytes } from 'crypto';
import prisma from '../lib/prisma';
import { authenticateToken, authorizeRoles, requireApproved, AuthRequest } from '../middleware/auth';

const router = express.Router();

router.use(authenticateToken);
router.use(authorizeRoles('ADMIN', 'PRESTADOR'));

const clientSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string(),
  address: z.string(),
});

router.get('/', async (req: AuthRequest, res) => {
  try {
    const { tenantId } = req.user!;
    const clients = await prisma.client.findMany({
      where: tenantId ? { tenantId } : {},
      orderBy: { createdAt: 'desc' },
    });
    res.json(clients);
  } catch (error) {
    console.error('Erro ao buscar clientes:', error);
    res.status(500).json({ error: 'Erro ao buscar no banco de dados' });
  }
});

router.post('/', requireApproved, async (req: AuthRequest, res) => {
  try {
    const data = clientSchema.parse(req.body);
    const newClient = await prisma.client.create({
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone,
        address: data.address,
        tenantId: req.user!.tenantId!,
      },
    });
    res.status(201).json(newClient);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error('Erro ao criar cliente:', error);
    res.status(500).json({ error: 'Erro interno' });
  }
});

router.put('/:id', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const data = clientSchema.parse(req.body);

    // Garante que o cliente pertence ao tenant antes de atualizar
    const existing = await prisma.client.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
    });
    if (!existing) return res.status(404).json({ error: 'Cliente não encontrado' });

    const updatedClient = await prisma.client.update({
      where: { id },
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone,
        address: data.address,
      },
    });

    res.json(updatedClient);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error('Erro ao atualizar cliente:', error);
    res.status(500).json({ error: 'Erro ao atualizar cliente' });
  }
});

router.delete('/:id', requireApproved, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.client.findFirst({
      where: { id, tenantId: req.user!.tenantId! },
    });
    if (!existing) return res.status(404).json({ error: 'Cliente não encontrado' });

    // Registros operacionais dependem do cliente — bloqueia exclusão nesses casos
    const [quoteCount, invoiceCount, projectCount, workOrderCount] = await Promise.all([
      prisma.quote.count({ where: { clientId: id } }),
      prisma.invoice.count({ where: { clientId: id } }),
      prisma.project.count({ where: { clientId: id } }),
      prisma.workOrder.count({ where: { clientId: id } }),
    ]);
    const totalVinculos = quoteCount + invoiceCount + projectCount + workOrderCount;
    if (totalVinculos > 0) {
      const detalhe = [
        quoteCount > 0 ? `${quoteCount} orçamento(s)` : null,
        invoiceCount > 0 ? `${invoiceCount} fatura(s)` : null,
        projectCount > 0 ? `${projectCount} projeto(s)` : null,
        workOrderCount > 0 ? `${workOrderCount} ordem(ns) de serviço` : null,
      ].filter(Boolean).join(', ');
      return res.status(400).json({ error: `Cliente possui registros vinculados (${detalhe}). Exclua-os antes de excluir o cliente.` });
    }

    await prisma.client.delete({ where: { id } });

    res.json({ message: 'Cliente excluído com sucesso' });
  } catch (error) {
    console.error('Erro ao excluir cliente:', error);
    res.status(500).json({ error: 'Erro ao excluir cliente' });
  }
});

/**
 * POST /api/clients/:id/generate-invite
 *
 * Gera (ou regenera) um token de convite de primeiro acesso para o cliente.
 * Cria o User com role CLIENTE se ainda não existir.
 * Retorna a URL de ativação pronta para ser enviada via WhatsApp.
 */
router.post('/:id/generate-invite', requireApproved, async (req: AuthRequest, res) => {
  try {
    const tenantId = req.user!.tenantId!;
    const { id } = req.params;

    const client = await prisma.client.findFirst({
      where: { id, tenantId },
      include: { user: true },
    });
    if (!client) return res.status(404).json({ error: 'Cliente não encontrado' });

    // Token criptográfico de 48 bytes → 96 hex chars
    const inviteToken = randomBytes(48).toString('hex');
    const inviteExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 dias

    if (client.user) {
      // Já existe um usuário vinculado — apenas renova o token
      await prisma.user.update({
        where: { id: client.user.id },
        data: { inviteToken, inviteExpiresAt, isActivated: false },
      });
    } else {
      // Cria o usuário CLIENTE com senha temporária inválida (hash de bytes aleatórios)
      // A senha real só é definida na tela de ativação.
      const { hash: bcrypt } = await import('bcryptjs');
      const tempPassword = await bcrypt(randomBytes(32).toString('hex'), 10);

      await prisma.user.create({
        data: {
          name: client.name,
          email: client.email,
          password: tempPassword,
          role: 'CLIENTE',
          tenantId,
          clientId: client.id,
          inviteToken,
          inviteExpiresAt,
          isActivated: false,
        },
      });
    }

    const appUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const inviteUrl = `${appUrl}/ativar-conta?token=${inviteToken}`;

    res.json({
      inviteUrl,
      clientName: client.name,
      expiresAt: inviteExpiresAt,
      whatsappMessage: `Olá ${client.name}! Acesse o link abaixo para acompanhar seus projetos conosco: ${inviteUrl}`,
    });
  } catch (error) {
    console.error('Erro ao gerar convite:', error);
    res.status(500).json({ error: 'Erro ao gerar convite' });
  }
});

export default router;
