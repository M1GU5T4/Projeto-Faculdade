-- Create the tenant table before adding tenant foreign keys to existing tables.
CREATE TABLE `tenants` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `tradeName` VARCHAR(191) NULL,
    `document` VARCHAR(191) NULL,
    `logoUrl` VARCHAR(191) NULL,
    `phone` VARCHAR(191) NULL,
    `whatsapp` VARCHAR(191) NULL,
    `email` VARCHAR(191) NULL,
    `address` VARCHAR(191) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Create the first tenant before adding mandatory tenant foreign keys.
INSERT INTO `tenants` (`id`, `name`, `tradeName`, `isActive`, `createdAt`, `updatedAt`)
VALUES ('legacy-tenant', 'Prestador Legado', 'Prestador Legado', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));

-- Users: preserve existing ADMIN accounts and migrate the old USER value.
ALTER TABLE `users`
  ADD COLUMN `tenantId` VARCHAR(191) NULL,
  ADD COLUMN `clientId` VARCHAR(191) NULL,
  ADD COLUMN `inviteToken` VARCHAR(191) NULL,
  ADD COLUMN `inviteExpiresAt` DATETIME(3) NULL,
  ADD COLUMN `isActivated` BOOLEAN NOT NULL DEFAULT true;

UPDATE `users` SET `role` = 'PRESTADOR' WHERE `role` = 'USER';
ALTER TABLE `users`
  MODIFY `role` ENUM('ADMIN', 'PRESTADOR', 'CLIENTE') NOT NULL DEFAULT 'PRESTADOR';

-- Operational tables receive a temporary nullable column while existing data is backfilled.
ALTER TABLE `clients` ADD COLUMN `tenantId` VARCHAR(191) NULL;
ALTER TABLE `work_orders` ADD COLUMN `tenantId` VARCHAR(191) NULL;
ALTER TABLE `quotes` ADD COLUMN `tenantId` VARCHAR(191) NULL;
ALTER TABLE `invoices` ADD COLUMN `tenantId` VARCHAR(191) NULL;
ALTER TABLE `projects` ADD COLUMN `tenantId` VARCHAR(191) NULL;
ALTER TABLE `expenses` ADD COLUMN `tenantId` VARCHAR(191) NULL;
ALTER TABLE `stock_categories` ADD COLUMN `tenantId` VARCHAR(191) NULL;
ALTER TABLE `stock_items` ADD COLUMN `tenantId` VARCHAR(191) NULL;

UPDATE `clients`
SET `tenantId` = 'legacy-tenant'
WHERE `tenantId` IS NULL;

UPDATE `work_orders` wo
JOIN `clients` c ON c.`id` = wo.`clientId`
SET wo.`tenantId` = c.`tenantId`;

UPDATE `quotes` q
JOIN `clients` c ON c.`id` = q.`clientId`
SET q.`tenantId` = c.`tenantId`;

UPDATE `invoices` i
JOIN `clients` c ON c.`id` = i.`clientId`
SET i.`tenantId` = c.`tenantId`;

UPDATE `projects` p
JOIN `clients` c ON c.`id` = p.`clientId`
SET p.`tenantId` = c.`tenantId`;

UPDATE `expenses`
SET `tenantId` = 'legacy-tenant'
WHERE `tenantId` IS NULL;

UPDATE `stock_categories`
SET `tenantId` = 'legacy-tenant'
WHERE `tenantId` IS NULL;

UPDATE `stock_items`
SET `tenantId` = 'legacy-tenant'
WHERE `tenantId` IS NULL;

-- Existing project expenses remain compatible: their old amount becomes the public amount.
ALTER TABLE `project_expenses`
  ADD COLUMN `costAmount` DOUBLE NULL,
  ADD COLUMN `clientAmount` DOUBLE NULL,
  ADD COLUMN `visibleToClient` BOOLEAN NOT NULL DEFAULT true;

UPDATE `project_expenses`
SET `clientAmount` = `amount`
WHERE `clientAmount` IS NULL;

ALTER TABLE `project_expenses`
  MODIFY `clientAmount` DOUBLE NOT NULL;

-- Make the tenant boundary mandatory after backfilling all existing records.
ALTER TABLE `clients` MODIFY `tenantId` VARCHAR(191) NOT NULL;
ALTER TABLE `work_orders` MODIFY `tenantId` VARCHAR(191) NOT NULL;
ALTER TABLE `quotes` MODIFY `tenantId` VARCHAR(191) NOT NULL;
ALTER TABLE `invoices` MODIFY `tenantId` VARCHAR(191) NOT NULL;
ALTER TABLE `projects` MODIFY `tenantId` VARCHAR(191) NOT NULL;
ALTER TABLE `expenses` MODIFY `tenantId` VARCHAR(191) NOT NULL;
ALTER TABLE `stock_categories` MODIFY `tenantId` VARCHAR(191) NOT NULL;
ALTER TABLE `stock_items` MODIFY `tenantId` VARCHAR(191) NOT NULL;

CREATE UNIQUE INDEX `users_clientId_key` ON `users` (`clientId`);
CREATE UNIQUE INDEX `users_inviteToken_key` ON `users` (`inviteToken`);

CREATE INDEX `users_tenantId_idx` ON `users` (`tenantId`);
CREATE INDEX `clients_tenantId_idx` ON `clients` (`tenantId`);
CREATE INDEX `work_orders_tenantId_idx` ON `work_orders` (`tenantId`);
CREATE INDEX `quotes_tenantId_idx` ON `quotes` (`tenantId`);
CREATE INDEX `invoices_tenantId_idx` ON `invoices` (`tenantId`);
CREATE INDEX `projects_tenantId_idx` ON `projects` (`tenantId`);
CREATE INDEX `expenses_tenantId_idx` ON `expenses` (`tenantId`);
CREATE INDEX `stock_categories_tenantId_idx` ON `stock_categories` (`tenantId`);
CREATE INDEX `stock_items_tenantId_idx` ON `stock_items` (`tenantId`);

ALTER TABLE `users`
  ADD CONSTRAINT `users_tenantId_fkey`
    FOREIGN KEY (`tenantId`) REFERENCES `tenants` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `users_clientId_fkey`
    FOREIGN KEY (`clientId`) REFERENCES `clients` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `clients`
  ADD CONSTRAINT `clients_tenantId_fkey`
    FOREIGN KEY (`tenantId`) REFERENCES `tenants` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `work_orders`
  ADD CONSTRAINT `work_orders_tenantId_fkey`
    FOREIGN KEY (`tenantId`) REFERENCES `tenants` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `quotes`
  ADD CONSTRAINT `quotes_tenantId_fkey`
    FOREIGN KEY (`tenantId`) REFERENCES `tenants` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `invoices`
  ADD CONSTRAINT `invoices_tenantId_fkey`
    FOREIGN KEY (`tenantId`) REFERENCES `tenants` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `projects`
  ADD CONSTRAINT `projects_tenantId_fkey`
    FOREIGN KEY (`tenantId`) REFERENCES `tenants` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `expenses`
  ADD CONSTRAINT `expenses_tenantId_fkey`
    FOREIGN KEY (`tenantId`) REFERENCES `tenants` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `stock_categories`
  ADD CONSTRAINT `stock_categories_tenantId_fkey`
    FOREIGN KEY (`tenantId`) REFERENCES `tenants` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `stock_items`
  ADD CONSTRAINT `stock_items_tenantId_fkey`
    FOREIGN KEY (`tenantId`) REFERENCES `tenants` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;
