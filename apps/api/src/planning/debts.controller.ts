import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import {
	debtPlanQuerySchema,
	reorderDebtsSchema,
	type DebtPlanDto,
	type DebtPlanQuery,
	type ReorderDebtsInput
} from '@savesphere/contracts';
import { CurrentUser, type AuthUser } from '../auth/auth.decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PlanningService } from './planning.service.js';

/** Getting out of debt: the plan, its progress and its order. */
@Controller('debts')
export class DebtsController {
	constructor(private readonly planning: PlanningService) {}

	@Get('plan')
	plan(
		@CurrentUser() user: AuthUser,
		@Query(new ZodValidationPipe(debtPlanQuerySchema)) query: DebtPlanQuery
	): Promise<DebtPlanDto> {
		return this.planning.debtPlan(user.id, query.today);
	}

	@Put('plan/order')
	reorder(
		@CurrentUser() user: AuthUser,
		@Body(new ZodValidationPipe(reorderDebtsSchema)) body: ReorderDebtsInput,
		@Query(new ZodValidationPipe(debtPlanQuerySchema)) query: DebtPlanQuery
	): Promise<DebtPlanDto> {
		return this.planning.reorderDebts(user.id, body.order, query.today);
	}
}
