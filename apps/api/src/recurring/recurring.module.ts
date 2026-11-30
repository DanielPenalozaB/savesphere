import { Module } from '@nestjs/common';
import { TransactionsModule } from '../transactions/transactions.module.js';
import { RecurringController } from './recurring.controller.js';
import { RecurringScheduler } from './recurring.scheduler.js';
import { RecurringService } from './recurring.service.js';

@Module({
	imports: [TransactionsModule],
	controllers: [RecurringController],
	providers: [RecurringService, RecurringScheduler],
	exports: [RecurringService]
})
export class RecurringModule {}
