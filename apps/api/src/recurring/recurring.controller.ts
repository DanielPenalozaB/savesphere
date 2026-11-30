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
	dueRecurringQuerySchema,
	handleOccurrenceSchema,
	recentAutomaticQuerySchema,
	type AutomaticRecord,
	type RecentAutomaticQuery,
	type DueRecurring,
	type DueRecurringQuery,
	type HandleOccurrenceInput,
	type Occurrence,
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

	/** Due dates not recorded or skipped yet. Declared before ':id' so "due" isn't read as an id. */
	@Get('due')
	due(
		@CurrentUser() user: AuthUser,
		@Query(new ZodValidationPipe(dueRecurringQuerySchema)) query: DueRecurringQuery
	): Promise<DueRecurring[]> {
		return this.recurring.due(user.id, query.today, query.ahead);
	}

	/** Dates recorded automatically since a day, for the "recorded automatically" note. */
	@Get('recent-automatic')
	recentAutomatic(
		@CurrentUser() user: AuthUser,
		@Query(new ZodValidationPipe(recentAutomaticQuerySchema)) query: RecentAutomaticQuery
	): Promise<AutomaticRecord[]> {
		return this.recurring.recentAutomatic(user.id, query.since);
	}

	@Post(':id/occurrences')
	handle(
		@CurrentUser() user: AuthUser,
		@Param('id', ParseUUIDPipe) id: string,
		@Body(new ZodValidationPipe(handleOccurrenceSchema)) body: HandleOccurrenceInput
	): Promise<Occurrence> {
		return this.recurring.handle(user.id, id, body);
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
