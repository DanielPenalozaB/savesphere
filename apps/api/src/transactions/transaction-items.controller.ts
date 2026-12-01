import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import {
	putTransactionItemsSchema,
	type PutTransactionItems,
	type TransactionItems
} from '@savesphere/contracts';
import { CurrentUser, type AuthUser } from '../auth/auth.decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { TransactionItemsService } from './transaction-items.service.js';

@Controller('transactions/:transactionId/items')
export class TransactionItemsController {
	constructor(private readonly items: TransactionItemsService) {}

	/** The expense's detail, or null when it has none. */
	@Get()
	get(
		@CurrentUser() user: AuthUser,
		@Param('transactionId', ParseUUIDPipe) transactionId: string
	): Promise<TransactionItems | null> {
		return this.items.get(user.id, transactionId);
	}

	@Put()
	put(
		@CurrentUser() user: AuthUser,
		@Param('transactionId', ParseUUIDPipe) transactionId: string,
		@Body(new ZodValidationPipe(putTransactionItemsSchema)) body: PutTransactionItems
	): Promise<TransactionItems> {
		return this.items.put(user.id, transactionId, body);
	}

	@Delete()
	@HttpCode(200)
	async remove(
		@CurrentUser() user: AuthUser,
		@Param('transactionId', ParseUUIDPipe) transactionId: string
	): Promise<null> {
		await this.items.remove(user.id, transactionId);
		return null;
	}
}
