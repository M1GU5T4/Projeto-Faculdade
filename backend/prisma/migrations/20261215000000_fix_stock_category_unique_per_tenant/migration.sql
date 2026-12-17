-- Drop the old global unique index on stock_categories.name
-- and replace it with a composite unique per (name, tenantId),
-- so two different tenants can both have a category with the same name.

DROP INDEX `stock_categories_name_key` ON `stock_categories`;

CREATE UNIQUE INDEX `stock_categories_name_tenantId_key` ON `stock_categories` (`name`, `tenantId`);
