import { Module } from '@nestjs/common';
import { AccountTermsController } from './account-terms.controller.js';
import { AccountTermsService } from './account-terms.service.js';
import { AccountsController } from './accounts.controller.js';
import { AccountsService } from './accounts.service.js';

@Module({
	controllers: [AccountsController, AccountTermsController],
	providers: [AccountsService, AccountTermsService],
	exports: [AccountsService]
})
export class AccountsModule {}
