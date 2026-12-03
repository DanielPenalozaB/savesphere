import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import {
	coverDebtSchema,
	debtPlanQuerySchema,
	reorderDebtsSchema,
	type CoverDebtInput,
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

	/** This month's payment was made outside the app: the plan stops asking for it. */
	@Put('plan/:accountId/covered')
	cover(
		@CurrentUser() user: AuthUser,
		@Param('accountId', ParseUUIDPipe) accountId: string,
		@Body(new ZodValidationPipe(coverDebtSchema)) body: CoverDebtInput,
		@Query(new ZodValidationPipe(debtPlanQuerySchema)) query: DebtPlanQuery
	): Promise<DebtPlanDto> {
		return this.planning.coverDebt(user.id, accountId, body.covered, query.today);
	}
}
