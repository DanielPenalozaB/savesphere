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
	Put
} from '@nestjs/common';
import {
	accountTermsInputSchema,
	createAccountChargeSchema,
	updateAccountChargeSchema,
	type AccountCharge,
	type AccountTerms,
	type AccountTermsInput,
	type CreateAccountChargeInput,
	type UpdateAccountChargeInput
} from '@savesphere/contracts';
import { CurrentUser, type AuthUser } from '../auth/auth.decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AccountTermsService } from './account-terms.service.js';

@Controller('accounts/:accountId')
export class AccountTermsController {
	constructor(private readonly terms: AccountTermsService) {}

	/** The account's terms, or null when none were set. */
	@Get('terms')
	getTerms(
		@CurrentUser() user: AuthUser,
		@Param('accountId', ParseUUIDPipe) accountId: string
	): Promise<AccountTerms | null> {
		return this.terms.getTerms(user.id, accountId);
	}

	@Put('terms')
	putTerms(
		@CurrentUser() user: AuthUser,
		@Param('accountId', ParseUUIDPipe) accountId: string,
		@Body(new ZodValidationPipe(accountTermsInputSchema)) body: AccountTermsInput
	): Promise<AccountTerms> {
		return this.terms.putTerms(user.id, accountId, body);
	}

	@Get('charges')
	listCharges(
		@CurrentUser() user: AuthUser,
		@Param('accountId', ParseUUIDPipe) accountId: string
	): Promise<AccountCharge[]> {
		return this.terms.listCharges(user.id, accountId);
	}

	@Post('charges')
	createCharge(
		@CurrentUser() user: AuthUser,
		@Param('accountId', ParseUUIDPipe) accountId: string,
		@Body(new ZodValidationPipe(createAccountChargeSchema)) body: CreateAccountChargeInput
	): Promise<AccountCharge> {
		return this.terms.createCharge(user.id, accountId, body);
	}

	@Patch('charges/:id')
	updateCharge(
		@CurrentUser() user: AuthUser,
		@Param('accountId', ParseUUIDPipe) accountId: string,
		@Param('id', ParseUUIDPipe) id: string,
		@Body(new ZodValidationPipe(updateAccountChargeSchema)) body: UpdateAccountChargeInput
	): Promise<AccountCharge> {
		return this.terms.updateCharge(user.id, accountId, id, body);
	}

	@Delete('charges/:id')
	@HttpCode(200)
	async removeCharge(
		@CurrentUser() user: AuthUser,
		@Param('accountId', ParseUUIDPipe) accountId: string,
		@Param('id', ParseUUIDPipe) id: string
	): Promise<null> {
		await this.terms.removeCharge(user.id, accountId, id);
		return null;
	}
}
