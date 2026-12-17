import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { authenticateToken, authorizeRoles, AuthRequest } from '../middleware/auth';

const router = express.Router();

// ─── Constants ────────────────────────────────────────────────────────────────

const DEMO_EMAIL = 'admin@admin.com';
const DEMO_PASSWORD = 'admin';
// tenantId 'demo-tenant' é um ID fictício — as queries de banco vão retornar
// arrays vazios para este tenant, o que é o comportamento correto para o demo.
const DEMO_TENANT_ID = 'demo-tenant';
const DEMO_USER = {
  id: 'demo-user',
  name: 'Administrador Demo',
  email: DEMO_EMAIL,
  role: 'ADMIN' as const,
  tenantId: DEMO_TENANT_ID,
  clientId: null,
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const createToken = (userId: string) =>
  jwt.sign({ userId }, process.env.JWT_SECRET || 'fallback_secret', { expiresIn: '7d' });

// ─── Schemas ──────────────────────────────────────────────────────────────────

const registerSchema = z.object({
  name: z.string().min(2, 'Nome deve ter pelo menos 2 caracteres'),
  email: z.string().email('Email inválido'),
  password: z.string().min(6, 'Senha deve ter pelo menos 6 caracteres'),
});

const loginSchema = z.object({
  email: z.string().email('Email inválido'),
  password: z.string().min(1, 'Senha é obrigatória'),
});

const activateAccountSchema = z.object({
  token: z.string().min(1, 'Token é obrigatório'),
  password: z.string().min(6, 'Senha deve ter pelo menos 6 caracteres'),
  confirmPassword: z.string().min(1, 'Confirmação de senha é obrigatória'),
}).refine((d) => d.password === d.confirmPassword, {
  message: 'As senhas não coincidem',
  path: ['confirmPassword'],
});

// ─── Routes ───────────────────────────────────────────────────────────────────

router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = registerSchema.parse(req.body);

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return res.status(400).json({ error: 'Email já cadastrado' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // Cria Tenant e User numa única transaction para garantir consistência.
    // Todo PRESTADOR precisa de um tenantId para que suas rotas de dados funcionem.
    const { user, tenant } = await prisma.$transaction(async (tx) => {
      const newTenant = await tx.tenant.create({
        data: { name, email },
      });

      const newUser = await tx.user.create({
        data: {
          name,
          email,
          password: hashedPassword,
          role: 'PRESTADOR',
          tenantId: newTenant.id,
          isActivated: true,
        },
      });

      return { user: newUser, tenant: newTenant };
    });

    const token = createToken(user.id);

    res.status(201).json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tenantId: user.tenantId,
        clientId: null,
      },
      token,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error('Erro ao registrar usuário:', error);
    res.status(500).json({ error: 'Erro ao registrar usuário' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = loginSchema.parse(req.body);

    // Atalho demo — funciona em qualquer NODE_ENV para facilitar testes/demos.
    // O token gerado para 'demo-user' nunca vai ao banco (tratado abaixo no middleware).
    if (email === DEMO_EMAIL && password === DEMO_PASSWORD) {
      return res.json({ user: DEMO_USER, token: createToken(DEMO_USER.id) });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(401).json({ error: 'Credenciais inválidas' });

    if (!user.isActivated) {
      return res.status(403).json({ error: 'Conta não ativada. Verifique o link de convite enviado.' });
    }

    const isValid = await bcrypt.compare(password, user.password);
    if (!isValid) return res.status(401).json({ error: 'Credenciais inválidas' });

    const token = createToken(user.id);

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tenantId: user.tenantId,
        clientId: user.clientId,
      },
      token,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    res.status(500).json({ error: 'Erro interno no login' });
  }
});

/**
 * GET /api/auth/validate-invite?token=...
 *
 * Rota PÚBLICA — não exige autenticação.
 * Valida o token de convite e retorna os dados de boas-vindas
 * que a tela /ativar-conta precisa exibir ao cliente.
 */
router.get('/validate-invite', async (req, res) => {
  try {
    const { token } = req.query;
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'Token inválido' });
    }

    const user = await prisma.user.findUnique({
      where: { inviteToken: token },
      include: {
        tenant: {
          select: { name: true, tradeName: true, logoUrl: true, whatsapp: true },
        },
        client: {
          select: { name: true, email: true },
        },
      },
    });

    if (!user) return res.status(404).json({ error: 'Convite não encontrado ou já utilizado' });

    if (user.inviteExpiresAt && user.inviteExpiresAt < new Date()) {
      return res.status(410).json({ error: 'Este link de convite expirou. Solicite um novo ao seu prestador.' });
    }

    res.json({
      clientName: user.client?.name ?? user.name,
      email: user.email,
      tenantName: user.tenant?.tradeName ?? user.tenant?.name ?? 'Seu Prestador',
      tenantLogoUrl: user.tenant?.logoUrl ?? null,
    });
  } catch (error) {
    console.error('Erro ao validar convite:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

/**
 * POST /api/auth/activate-account
 *
 * Rota PÚBLICA — não exige autenticação.
 * Recebe { token, password, confirmPassword }.
 * Define a senha, limpa o token, ativa a conta e retorna JWT
 * para login automático imediato.
 */
router.post('/activate-account', async (req, res) => {
  try {
    const { token, password } = activateAccountSchema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { inviteToken: token } });
    if (!user) return res.status(404).json({ error: 'Convite não encontrado ou já utilizado' });

    if (user.inviteExpiresAt && user.inviteExpiresAt < new Date()) {
      return res.status(410).json({ error: 'Este link de convite expirou. Solicite um novo ao seu prestador.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        inviteToken: null,
        inviteExpiresAt: null,
        isActivated: true,
      },
    });

    const jwtToken = createToken(user.id);

    res.json({
      message: 'Conta ativada com sucesso!',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tenantId: user.tenantId,
        clientId: user.clientId,
      },
      token: jwtToken,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error('Erro ao ativar conta:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

/**
 * GET /api/auth/portal/provider
 *
 * Rota PRIVADA — exige CLIENTE autenticado.
 * Retorna o cartão de visita digital do prestador contratado
 * para a tela "Meu Prestador" no portal do cliente.
 */
router.get(
  '/portal/provider',
  authenticateToken,
  authorizeRoles('CLIENTE'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.user!.tenantId;
      if (!tenantId) {
        return res.status(400).json({ error: 'Usuário sem tenant vinculado' });
      }

      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          name: true,
          tradeName: true,
          logoUrl: true,
          phone: true,
          whatsapp: true,
          email: true,
          address: true,
        },
      });

      if (!tenant) return res.status(404).json({ error: 'Prestador não encontrado' });

      res.json(tenant);
    } catch (error) {
      console.error('Erro ao buscar dados do prestador:', error);
      res.status(500).json({ error: 'Erro interno do servidor' });
    }
  },
);

export default router;
