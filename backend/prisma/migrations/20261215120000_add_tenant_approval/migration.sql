-- Migration: add_tenant_approval
-- Adiciona campos de aprovação de prestadores no model Tenant.
-- isApproved: false por padrão — todo prestador começa pendente.
-- approvedAt: data/hora da aprovação (nullable).
-- approvedBy: id do admin que aprovou (nullable, sem FK para permitir admin demo).

ALTER TABLE `tenants`
  ADD COLUMN `isApproved` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `approvedAt` DATETIME(3) NULL,
  ADD COLUMN `approvedBy` VARCHAR(191) NULL;
