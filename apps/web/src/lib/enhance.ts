import { enhance, type SubmitFunction } from '$app/forms';
import type { Attachment } from 'svelte/attachments';

/**
 * SvelteKit's `enhance` as an attachment: `<form {@attach enhanced(submit)}>`. Kit still ships it
 * as an action, and Svelte 5.62 deprecates `use:`.
 */
export function enhanced<
	Success extends Record<string, unknown> | undefined,
	Failure extends Record<string, unknown> | undefined
>(submit?: SubmitFunction<Success, Failure>): Attachment<HTMLFormElement> {
	return (form) => enhance(form, submit).destroy;
}
