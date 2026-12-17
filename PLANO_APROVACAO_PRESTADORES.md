# Plano de Implementação — Aprovação de Prestadores

## Visão geral

Quando um prestador se registra, ele entra em modo **pendente**: pode navegar pelo ERP e ler os dados, mas não consegue criar, editar ou excluir nada. Um administrador acessa o painel de aprovação, revisa os dados do prestador e aprova ou rejeita. Após aprovação, o prestador tem acesso total ao ERP.

---

## Estado atual do sistema

- `Tenant` não tem campo de aprovação — todos os tenants são tratados como aprovados implicitamente.
- `AuthenticatedUser` não carrega nenhuma informação sobre aprovação.
- Não existe painel de administração no frontend.
- O middleware `authorizeRoles` só verifica o `role`, não o estado de aprovação.

---

## Fases de implementação

### FASE 1 — Banco de dados
**Arquivos:** `backend/prisma/schema.prisma` + nova migration

**O que fazer:**
1. Adicionar campo `isApproved Boolean @default(false)` no model `Tenant`.
2. Adicionar campo `approvedAt DateTime?` no model `Tenant` (data de aprovação, útil para auditoria).
3. Adicionar campo `approvedBy String?` no model `Tenant` (id do admin que aprovou).
4. Criar o arquivo de migration SQL em `backend/prisma/migrations/20261215120000_add_tenant_approval/migration.sql`:
   ```sql
   ALTER TABLE `tenants`
     ADD COLUMN `isApproved` BOOLEAN NOT NULL DEFAULT false,
     ADD COLUMN `approvedAt` DATETIME(3) NULL,
     ADD COLUMN `approvedBy` VARCHAR(191) NULL;
   ```
5. Rodar no terminal (dentro de `backend/`):
   ```bash
   npx prisma migrate deploy
   npx prisma generate
   ```

**Resultado esperado:** Tabela `tenants` com colunas `isApproved`, `approvedAt`, `approvedBy`. Prisma client regenerado.

---

### FASE 2 — Middleware de autorização
**Arquivo:** `backend/src/middleware/auth.ts`

**O que fazer:**
1. Adicionar campo `isApproved: boolean` na interface `AuthenticatedUser`.
2. No `authenticateToken`, após buscar o usuário, fazer uma query separada ao tenant para buscar `isApproved`:
   ```typescript
   let isApproved = false;
   if (user.role === 'ADMIN') {
     isApproved = true;
   } else if (user.tenantId) {
     const tenant = await prisma.tenant.findUnique({
       where: { id: user.tenantId },
       select: { isApproved: true },
     });
     isApproved = tenant?.isApproved ?? false;
   }
   ```
3. Popular `req.user.isApproved` com esse valor.
4. Criar e exportar o middleware `requireApproved`:
   ```typescript
   export const requireApproved = (req, res, next) => {
     if (!req.user) return res.status(401).json({ error: 'Não autenticado.' });
     // ADMIN sempre passa
     if (req.user.role === 'ADMIN') return next();
     if (!req.user.isApproved) {
       return res.status(403).json({
         error: 'Sua conta está pendente de aprovação pelo administrador.',
         code: 'TENANT_PENDING_APPROVAL',
       });
     }
     next();
   };
   ```

**Resultado esperado:** `requireApproved` exportado. ADMIN sempre passa. PRESTADOR/CLIENTE bloqueados se `isApproved = false`.

---

### FASE 3 — Proteger rotas de escrita
**Arquivos:** `clients.ts`, `projects.ts`, `expenses.ts`, `stock.ts`, `quotes.ts`, `invoices.ts`, `workOrders.ts`

**O que fazer em cada arquivo:**
1. Adicionar `requireApproved` no import do middleware.
2. Manter os `GET` sem `requireApproved` — leitura é permitida para pendentes.
3. Adicionar `requireApproved` como segundo argumento em todos os `POST`, `PUT`, `PATCH`, `DELETE`.

**Exemplo para `clients.ts`:**
```typescript
// Import
import { authenticateToken, authorizeRoles, requireApproved, AuthRequest } from '../middleware/auth';

// GET — sem requireApproved (leitura livre)
router.get('/', async (req, res) => { ... });

// Mutações — exigem aprovação
router.post('/', requireApproved, async (req, res) => { ... });
router.put('/:id', requireApproved, async (req, res) => { ... });
router.delete('/:id', requireApproved, async (req, res) => { ... });
router.post('/:id/generate-invite', requireApproved, async (req, res) => { ... });
```

**Rotas a cobrir por arquivo:**

| Arquivo | Rotas a proteger |
|---------|-----------------|
| `clients.ts` | `POST /`, `PUT /:id`, `DELETE /:id`, `POST /:id/generate-invite` |
| `projects.ts` | `POST /`, `PUT /:id`, `DELETE /:id`, `PATCH /:id/progress`, `PATCH /:projectId/tasks/:taskId`, `POST /:id/expenses`, `PUT /:id/expenses/:expenseId`, `DELETE /:id/expenses/:expenseId`, `POST /:id/notes`, `PUT /:id/notes/:noteId`, `DELETE /:id/notes/:noteId` |
| `expenses.ts` | `POST /`, `PUT /:id`, `DELETE /:id` |
| `stock.ts` | `POST /categories`, `PUT /categories/:id`, `DELETE /categories/:id`, `POST /items`, `PUT /items/:id`, `DELETE /items/:id`, `POST /movements` |
| `quotes.ts` | `POST /`, `PUT /:id`, `DELETE /:id`, `POST /:id/convert-to-project` |
| `invoices.ts` | `POST /`, `PUT /:id`, `PATCH /:id/pay`, `DELETE /:id` |
| `workOrders.ts` | `POST /`, `PUT /:id`, `DELETE /:id` |

**Resultado esperado:** Prestador pendente consegue ver listas mas recebe `403` com `code: 'TENANT_PENDING_APPROVAL'` ao tentar criar/editar/excluir.

---

### FASE 4 — Rotas de administração
**Arquivo novo:** `backend/src/routes/admin.ts`
**Arquivo:** onde as rotas são registradas (geralmente `backend/src/app.ts` ou `backend/src/index.ts`) — adicionar `app.use('/api/admin', adminRouter)`

**Rotas a criar:**

```
GET   /api/admin/tenants           — lista todos os tenants com dados do prestador
GET   /api/admin/tenants/pending   — lista apenas os pendentes (isApproved = false)
PATCH /api/admin/tenants/:id/approve  — aprova um tenant
PATCH /api/admin/tenants/:id/reject   — rejeita/suspende um tenant
```

**Estrutura do `admin.ts`:**
```typescript
import express from 'express';
import prisma from '../lib/prisma';
import { authenticateToken, authorizeRoles, AuthRequest } from '../middleware/auth';

const router = express.Router();
router.use(authenticateToken);
router.use(authorizeRoles('ADMIN'));

// Lista todos os tenants
router.get('/tenants', async (req, res) => {
  const tenants = await prisma.tenant.findMany({
    include: { users: { where: { role: 'PRESTADOR' }, select: { id, name, email, createdAt } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json(tenants);
});

// Lista apenas pendentes
router.get('/tenants/pending', async (req, res) => {
  const tenants = await prisma.tenant.findMany({
    where: { isApproved: false },
    include: { users: { where: { role: 'PRESTADOR' }, select: { id, name, email, createdAt } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json(tenants);
});

// Aprovar
router.patch('/tenants/:id/approve', async (req: AuthRequest, res) => {
  const tenant = await prisma.tenant.update({
    where: { id: req.params.id },
    data: { isApproved: true, approvedAt: new Date(), approvedBy: req.user!.id },
  });
  res.json(tenant);
});

// Rejeitar / suspender
router.patch('/tenants/:id/reject', async (req, res) => {
  const tenant = await prisma.tenant.update({
    where: { id: req.params.id },
    data: { isApproved: false, approvedAt: null, approvedBy: null },
  });
  res.json(tenant);
});

export default router;
```

**Resultado esperado:** Admin consegue listar e aprovar/rejeitar prestadores via API.

---

### FASE 5 — Tipos e serviços no frontend
**Arquivo:** `FRONTEND/types/index.ts`
**Arquivo:** `FRONTEND/services/api.ts`

**O que fazer em `types/index.ts`:**
- Adicionar campo `isApproved: boolean` na interface `User`.
- Criar interface `TenantApproval`:
  ```typescript
  export interface TenantApproval {
    id: string;
    name: string;
    tradeName: string | null;
    email: string | null;
    phone: string | null;
    isApproved: boolean;
    approvedAt: string | null;
    createdAt: string;
    users: Array<{ id: string; name: string; email: string; createdAt: string }>;
  }
  ```

**O que fazer em `services/api.ts`:**
- Adicionar `adminService`:
  ```typescript
  export const adminService = {
    getTenants: () => api.get<TenantApproval[]>('/admin/tenants'),
    getPendingTenants: () => api.get<TenantApproval[]>('/admin/tenants/pending'),
    approveTenant: (id: string) => api.patch<TenantApproval>(`/admin/tenants/${id}/approve`),
    rejectTenant: (id: string) => api.patch<TenantApproval>(`/admin/tenants/${id}/reject`),
  };
  ```

**Resultado esperado:** Tipos e serviços de admin disponíveis e tipados no frontend.

---

### FASE 6 — Hook useAuth atualizado
**Arquivo:** `FRONTEND/hooks/use-auth.ts`

**O que fazer:**
- Incluir `isApproved` no estado do usuário salvo em `localStorage`/contexto.
- Exportar `isApproved` a partir do hook.
- Garantir que o `POST /auth/register` devolve `isApproved: false` no objeto `user` (verificar resposta do backend).

**Resultado esperado:** `const { isApproved } = useAuth()` disponível em qualquer componente.

---

### FASE 7 — Banner de conta pendente no frontend
**Arquivo:** `FRONTEND/app/(app)/layout.tsx`

**O que fazer:**
- Importar `useAuth`.
- Se `isPrestador && !isApproved`, renderizar um banner amarelo no topo do layout (acima do conteúdo, abaixo do header):
  ```tsx
  {isPrestador && !isApproved && (
    <div className="bg-yellow-50 border-b border-yellow-200 px-4 py-3 text-sm text-yellow-800 flex items-center gap-2">
      <span>⚠️</span>
      <span>
        Sua conta está em análise. Você pode navegar pelo sistema, mas as ações de
        criação e edição estarão disponíveis após aprovação pelo administrador.
      </span>
    </div>
  )}
  ```
- O banner não aparece para ADMIN nem CLIENTE.

**Resultado esperado:** Prestador pendente vê o aviso sempre que estiver logado.

---

### FASE 8 — Painel de administração no frontend
**Arquivo novo:** `FRONTEND/app/(app)/admin/aprovacoes/page.tsx`
**Arquivo:** `FRONTEND/app/(app)/layout.tsx` — adicionar item "Aprovações" no menu do ADMIN

**O que fazer na página `aprovacoes/page.tsx`:**
- Buscar `adminService.getPendingTenants()` ao montar (tab "Pendentes").
- Buscar `adminService.getTenants()` ao mudar para tab "Todos".
- Renderizar tabela com colunas: **Nome**, **E-mail**, **Telefone**, **Data de cadastro**, **Status**, **Ações**.
- Botão **"Aprovar"** (verde) chama `adminService.approveTenant(id)` e atualiza a lista.
- Botão **"Suspender"** (vermelho) chama `adminService.rejectTenant(id)` e atualiza a lista.
- Badge colorido: `Pendente` (amarelo), `Aprovado` (verde), `Suspenso` (vermelho).
- Tabs "Pendentes" / "Todos" para alternar a fonte de dados.

**O que fazer no `layout.tsx`:**
- No array de navegação do ADMIN (`ERP_NAV` ou equivalente), adicionar item visível só para `isAdmin`:
  ```typescript
  { href: '/admin/aprovacoes', label: 'Aprovações', icon: ShieldCheck }
  ```
- Renderizar esse item condicionalmente: `{isAdmin && <NavItem ... />}`.

**Resultado esperado:** Admin vê menu "Aprovações", acessa a tela, aprova/suspende prestadores em tempo real.

---

### FASE 9 — Verificação de diagnósticos
**Arquivos a verificar:**
```
backend/src/middleware/auth.ts
backend/src/routes/admin.ts
backend/src/routes/clients.ts
backend/src/routes/projects.ts
backend/src/routes/expenses.ts
backend/src/routes/stock.ts
backend/src/routes/quotes.ts
backend/src/routes/invoices.ts
backend/src/routes/workOrders.ts
FRONTEND/types/index.ts
FRONTEND/services/api.ts
FRONTEND/hooks/use-auth.ts
FRONTEND/app/(app)/layout.tsx
FRONTEND/app/(app)/admin/aprovacoes/page.tsx
```

**O que fazer:** rodar `get_diagnostics` em todos os arquivos acima e corrigir qualquer erro TypeScript antes de considerar a implementação concluída.

---

## Resumo das fases

| Fase | Escopo | Arquivos tocados |
|------|--------|-----------------|
| 1 | Banco de dados | `schema.prisma` + migration SQL |
| 2 | Middleware | `auth.ts` (backend) |
| 3 | Proteção de rotas | 7 arquivos de rotas |
| 4 | Rotas de admin | `admin.ts` (novo) + registro no app |
| 5 | Tipos e serviços | `types/index.ts`, `api.ts` |
| 6 | Hook useAuth | `use-auth.ts` |
| 7 | Banner de pendente | `layout.tsx` |
| 8 | Painel de admin | `admin/aprovacoes/page.tsx` + `layout.tsx` |
| 9 | Diagnósticos | todos os arquivos modificados |

---

## Regras de negócio

- Todo prestador recém-registrado começa com `isApproved: false` (nunca começa aprovado).
- ADMIN nunca precisa de aprovação — `requireApproved` sempre deixa ADMIN passar.
- CLIENTE herda o estado de aprovação do tenant do seu prestador — se o prestador for suspenso, o cliente também perde acesso às mutações.
- Suspender um tenant **não exclui dados** — apenas bloqueia mutações.
- O campo `approvedBy` guarda o `id` do admin que aprovou, para rastreabilidade.
- O campo `approvedAt` registra a data/hora da aprovação.
