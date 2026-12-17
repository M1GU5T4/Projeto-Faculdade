-- Despesa pode ser vinculada opcionalmente a um projeto.
-- O vínculo ganha um espelho em `project_expenses` (via `expenseId` único)
-- para a despesa constar nos lançamentos do projeto.

ALTER TABLE `expenses` ADD COLUMN `projectId` VARCHAR(191) NULL;
ALTER TABLE `project_expenses` ADD COLUMN `expenseId` VARCHAR(191) NULL;

ALTER TABLE `expenses` ADD INDEX `expenses_projectId_idx`(`projectId`);
ALTER TABLE `project_expenses` ADD UNIQUE INDEX `project_expenses_expenseId_key`(`expenseId`);

ALTER TABLE `expenses` ADD CONSTRAINT `expenses_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `projects`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_expenseId_fkey` FOREIGN KEY (`expenseId`) REFERENCES `expenses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
