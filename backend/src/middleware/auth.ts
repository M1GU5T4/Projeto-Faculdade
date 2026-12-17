 import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'PRESTADOR' | 'CLIENTE';
  tenantId: string | null;
  clientId: string | null;
  isApproved: boolean;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

export const authenticateToken = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Token de acesso requerido' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { userId: string };

    // Atalho para o usuário demo — não existe no banco, mas é válido em qualquer ambiente.
    if (decoded.userId === 'demo-user') {
      req.user = {
        id: 'demo-user',
        email: 'admin@admin.com',
        name: 'Administrador Demo',
        role: 'ADMIN',
        tenantId: 'demo-tenant',
        clientId: null,
        isApproved: true,
      };
      return next();
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        tenantId: true,
        clientId: true,
        isActivated: true,
      },
    });

    if (!user) {
      return res.status(401).json({ error: 'Usuário não encontrado' });
    }

    if (!user.isActivated) {
      return res.status(403).json({ error: 'Conta não ativada.' });
    }

    // ADMIN nunca precisa de aprovação.
    // Para PRESTADOR/CLIENTE busca isApproved do tenant via query separada.
    // O cast `as any` é temporário até o Prisma client ser regenerado com
    // os novos campos (npx prisma generate após a migration).
    let isApproved = false;
    if (user.role === 'ADMIN') {
      isApproved = true;
    } else if (user.tenantId) {
      const tenant = await (prisma.tenant as any).findUnique({
        where: { id: user.tenantId },
        select: { isApproved: true },
      });
      isApproved = tenant?.isApproved ?? false;
    }

    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tenantId: user.tenantId,
      clientId: user.clientId,
      isApproved,
    };

    next();
  } catch (error) {
    console.error('Erro na autenticação:', error);
    return res.status(403).json({ error: 'Token inválido' });
  }
};

/**
 * Verifica se o usuário autenticado possui um dos perfis permitidos.
 * Uso: router.post('/rota', authenticateToken, authorizeRoles('PRESTADOR', 'ADMIN'), handler)
 */
export const authorizeRoles = (...allowedRoles: Array<AuthenticatedUser['role']>) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Acesso não autorizado para o seu perfil.' });
    }
    next();
  };
};

/**
 * Bloqueia mutações (POST/PUT/PATCH/DELETE) para tenants ainda não aprovados.
 * ADMIN sempre passa. PRESTADOR e CLIENTE precisam que seu tenant esteja aprovado.
 *
 * Responde 403 com code 'TENANT_PENDING_APPROVAL' para que o frontend
 * possa exibir a mensagem correta ao usuário.
 */
export const requireApproved = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Não autenticado.' });
  }
  if (req.user.role === 'ADMIN') return next();
  if (!req.user.isApproved) {
    return res.status(403).json({
      error: 'Sua conta está pendente de aprovação pelo administrador.',
      code: 'TENANT_PENDING_APPROVAL',
    });
  }
  next();
};

/**
 * Mantido para compatibilidade com rotas que já usam requireAdmin.
 * Prefira authorizeRoles('ADMIN') em código novo.
 */
export const requireAdmin = authorizeRoles('ADMIN');
