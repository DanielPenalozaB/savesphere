import {
	Inject,
	Injectable,
	Logger,
	type OnApplicationBootstrap,
	type OnApplicationShutdown
} from '@nestjs/common';
import { recurringRules, userSettings, type Database } from '@savesphere/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { ENV, type Env } from '../config/env.js';
import { DB } from '../database/database.module.js';
import { RecurringService } from './recurring.service.js';

/** Arbitrary constant: only one API instance runs a pass at a time. */
const LOCK_KEY = 7_302_026;

/** "YYYY-MM-DD" in a time zone. */
const dateIn = (now: Date, timeZone: string) =>
	new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(now);

/**
 * Records automatic recurring items on their date, every `RECURRING_SCHEDULER_MINUTES`, in each
 * user's own time zone. Runs inside the API (no queue yet); a Postgres advisory lock keeps two
 * instances from overlapping, and each date is recorded once anyway.
 */
@Injectable()
export class RecurringScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
	private readonly logger = new Logger(RecurringScheduler.name);
	private timer: NodeJS.Timeout | null = null;

	constructor(
		@Inject(DB) private readonly db: Database,
		@Inject(ENV) private readonly env: Env,
		private readonly recurring: RecurringService
	) {}

	onApplicationBootstrap(): void {
		const minutes = this.env.RECURRING_SCHEDULER_MINUTES;
		if (minutes === 0) return;
		const tick = () => {
			this.run().catch((error: unknown) => this.logger.error('Recurring pass failed', error));
		};
		this.timer = setInterval(tick, minutes * 60_000);
		this.timer.unref();
		tick();
	}

	onApplicationShutdown(): void {
		if (this.timer) clearInterval(this.timer);
	}

	/** One pass over every user with automatic items. Returns how many dates were recorded. */
	async run(now = new Date()): Promise<number> {
		return this.db.transaction(async (tx) => {
			const { rows } = await tx.execute<{ locked: boolean }>(
				sql`SELECT pg_try_advisory_xact_lock(${LOCK_KEY}) AS locked`
			);
			if (!rows[0]?.locked) return 0;

			const users = await tx
				.selectDistinct({ userId: recurringRules.userId, timezone: userSettings.timezone })
				.from(recurringRules)
				.innerJoin(userSettings, eq(userSettings.userId, recurringRules.userId))
				.where(and(eq(recurringRules.autoPost, true), isNull(recurringRules.pausedAt)));
			let posted = 0;
			for (const { userId, timezone } of users) {
				try {
					posted += await this.recurring.postAutomatic(userId, dateIn(now, timezone));
				} catch (error) {
					// One user's bad data must not stop everyone else's.
					this.logger.error(`Recurring pass failed for a user`, error);
				}
			}
			if (posted > 0) this.logger.log(`Recorded ${posted} recurring date(s)`);
			return posted;
		});
	}
}
