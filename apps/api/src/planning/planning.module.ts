import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { BudgetsModule } from '../budgets/budgets.module.js';
import { RecurringModule } from '../recurring/recurring.module.js';
import { PlanningController } from './planning.controller.js';
import { PlanningService } from './planning.service.js';

@Module({
	imports: [AccountsModule, BudgetsModule, RecurringModule],
	controllers: [PlanningController],
	providers: [PlanningService]
})
export class PlanningModule {}
