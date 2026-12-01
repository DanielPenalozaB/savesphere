import { Module } from '@nestjs/common';
import { TransactionItemsController } from './transaction-items.controller.js';
import { TransactionItemsService } from './transaction-items.service.js';
import { TransactionsController } from './transactions.controller.js';
import { TransactionsService } from './transactions.service.js';

@Module({
	controllers: [TransactionsController, TransactionItemsController],
	providers: [TransactionsService, TransactionItemsService],
	exports: [TransactionsService]
})
export class TransactionsModule {}
