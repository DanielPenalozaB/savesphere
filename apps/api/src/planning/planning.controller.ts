import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import {
	projectionQuerySchema,
	simulatePurchaseSchema,
	type Projection,
	type ProjectionQuery,
	type PurchaseSimulation,
	type SimulatePurchaseInput
} from '@savesphere/contracts';
import { CurrentUser, type AuthUser } from '../auth/auth.decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PlanningService } from './planning.service.js';

@Controller('planning')
export class PlanningController {
	constructor(private readonly planning: PlanningService) {}

	@Get('projection')
	projection(
		@CurrentUser() user: AuthUser,
		@Query(new ZodValidationPipe(projectionQuerySchema)) query: ProjectionQuery
	): Promise<Projection> {
		return this.planning.projection(user.id, query.today, query.days);
	}

	/** A what-if: computes, never saves (200, not 201). */
	@Post('simulate')
	@HttpCode(200)
	simulate(
		@CurrentUser() user: AuthUser,
		@Body(new ZodValidationPipe(simulatePurchaseSchema)) body: SimulatePurchaseInput
	): Promise<PurchaseSimulation> {
		return this.planning.simulate(user.id, body);
	}
}
