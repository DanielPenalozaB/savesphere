import { Controller, Get, Query } from '@nestjs/common';
import {
	projectionQuerySchema,
	type Projection,
	type ProjectionQuery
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
}
