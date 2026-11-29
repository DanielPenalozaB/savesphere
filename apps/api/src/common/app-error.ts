import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from '@savesphere/contracts';

export class AppError extends Error {
	constructor(
		readonly code: ErrorCode,
		readonly status: HttpStatus,
		message: string,
		readonly details?: unknown
	) {
		super(message);
		this.name = 'AppError';
	}

	static notFound(resource: string): AppError {
		return new AppError(ErrorCode.NotFound, HttpStatus.NOT_FOUND, `${resource} not found`);
	}

	/** `details` lets clients tell conflicts apart without parsing the message. */
	static conflict(message: string, details?: unknown): AppError {
		return new AppError(ErrorCode.Conflict, HttpStatus.CONFLICT, message, details);
	}

	static validation(message: string, details?: unknown): AppError {
		return new AppError(
			ErrorCode.ValidationFailed,
			HttpStatus.UNPROCESSABLE_ENTITY,
			message,
			details
		);
	}
}
