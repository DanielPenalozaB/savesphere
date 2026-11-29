import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Param,
	ParseUUIDPipe,
	Patch,
	Post,
	Query
} from '@nestjs/common';
import {
	createRecurringSchema,
	listRecurringQuerySchema,
	updateRecurringSchema,
	type CreateRecurringInput,
	type ListRecurringQuery,
	type RecurringItem,
	type UpdateRecurringInput
} from '@savesphere/contracts';
import { CurrentUser, type AuthUser } from '../auth/auth.decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RecurringService } from './recurring.service.js';

@Controller('recurring')
export class RecurringController {
	constructor(private readonly recurring: RecurringService) {}

	@Get()
	list(
		@CurrentUser() user: AuthUser,
		@Query(new ZodValidationPipe(listRecurringQuerySchema)) query: ListRecurringQuery
	): Promise<RecurringItem[]> {
		return this.recurring.list(user.id, query.today);
	}

	@Get(':id')
	get(
		@CurrentUser() user: AuthUser,
		@Param('id', ParseUUIDPipe) id: string,
		@Query(new ZodValidationPipe(listRecurringQuerySchema)) query: ListRecurringQuery
	): Promise<RecurringItem> {
		return this.recurring.get(user.id, id, query.today);
	}

	@Post()
	create(
		@CurrentUser() user: AuthUser,
		@Body(new ZodValidationPipe(createRecurringSchema)) body: CreateRecurringInput
	): Promise<RecurringItem> {
		return this.recurring.create(user.id, body);
	}

	@Patch(':id')
	update(
		@CurrentUser() user: AuthUser,
		@Param('id', ParseUUIDPipe) id: string,
		@Body(new ZodValidationPipe(updateRecurringSchema)) body: UpdateRecurringInput
	): Promise<RecurringItem> {
		return this.recurring.update(user.id, id, body);
	}

	@Delete(':id')
	@HttpCode(200)
	async remove(
		@CurrentUser() user: AuthUser,
		@Param('id', ParseUUIDPipe) id: string
	): Promise<null> {
		await this.recurring.remove(user.id, id);
		return null;
	}
}
