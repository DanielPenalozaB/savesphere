import { Module, type DynamicModule } from '@nestjs/common';
import { AccountsModule } from './accounts/accounts.module.js';
import { AiModule } from './ai/ai.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BudgetsModule } from './budgets/budgets.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { ConfigModule } from './config/config.module.js';
import type { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { GoalsModule } from './goals/goals.module.js';
import { HealthController } from './health/health.controller.js';
import { MeModule } from './me/me.module.js';
import { PayrollModule } from './payroll/payroll.module.js';
import { PlanningModule } from './planning/planning.module.js';
import { RecurringModule } from './recurring/recurring.module.js';
import { TransactionsModule } from './transactions/transactions.module.js';

@Module({})
export class AppModule {
	static forRoot(env: Env): DynamicModule {
		return {
			module: AppModule,
			imports: [
				ConfigModule.forRoot(env),
				DatabaseModule,
				AuthModule,
				MeModule,
				AiModule,
				AccountsModule,
				CategoriesModule,
				TransactionsModule,
				RecurringModule,
				GoalsModule,
				BudgetsModule,
				PlanningModule,
				PayrollModule
			],
			controllers: [HealthController]
		};
	}
}
