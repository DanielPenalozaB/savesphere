import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { RecurringModule } from '../recurring/recurring.module.js';
import { PlanningController } from './planning.controller.js';
import { PlanningService } from './planning.service.js';

@Module({
	imports: [AccountsModule, RecurringModule],
	controllers: [PlanningController],
	providers: [PlanningService]
})
export class PlanningModule {}
