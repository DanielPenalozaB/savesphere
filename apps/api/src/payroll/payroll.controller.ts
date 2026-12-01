import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Param,
	ParseUUIDPipe,
	Put,
	Query
} from '@nestjs/common';
import {
	latestPayslipQuerySchema,
	payslipYearQuerySchema,
	putPayslipSchema,
	type LatestPayslipQuery,
	type Payslip,
	type PayslipYear,
	type PayslipYearQuery,
	type PutPayslipInput
} from '@savesphere/contracts';
import { CurrentUser, type AuthUser } from '../auth/auth.decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PayrollService } from './payroll.service.js';

@Controller()
export class PayrollController {
	constructor(private readonly payroll: PayrollService) {}

	/** The movement's payslip, or null when it has none. */
	@Get('transactions/:transactionId/payslip')
	get(
		@CurrentUser() user: AuthUser,
		@Param('transactionId', ParseUUIDPipe) transactionId: string
	): Promise<Payslip | null> {
		return this.payroll.get(user.id, transactionId);
	}

	@Put('transactions/:transactionId/payslip')
	put(
		@CurrentUser() user: AuthUser,
		@Param('transactionId', ParseUUIDPipe) transactionId: string,
		@Body(new ZodValidationPipe(putPayslipSchema)) body: PutPayslipInput
	): Promise<Payslip> {
		return this.payroll.put(user.id, transactionId, body);
	}

	@Delete('transactions/:transactionId/payslip')
	@HttpCode(200)
	async remove(
		@CurrentUser() user: AuthUser,
		@Param('transactionId', ParseUUIDPipe) transactionId: string
	): Promise<null> {
		await this.payroll.remove(user.id, transactionId);
		return null;
	}

	/** The newest payslip, to start the next one from a copy. */
	@Get('payslips/latest')
	latest(
		@CurrentUser() user: AuthUser,
		@Query(new ZodValidationPipe(latestPayslipQuerySchema)) query: LatestPayslipQuery
	): Promise<Payslip | null> {
		return this.payroll.latest(user.id, query.categoryId);
	}

	@Get('payslips/year')
	year(
		@CurrentUser() user: AuthUser,
		@Query(new ZodValidationPipe(payslipYearQuerySchema)) query: PayslipYearQuery
	): Promise<PayslipYear> {
		return this.payroll.year(user.id, query.year);
	}
}
