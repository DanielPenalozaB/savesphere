import { fail } from '@sveltejs/kit';
import {
	aiProviderCode,
	ErrorCode,
	saveAiCredentialSchema,
	type AiCredential,
	type Capabilities
} from '@savesphere/contracts';
import { ApiError } from '#lib/api/client.ts';
import { serverApi } from '#lib/server/api.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const api = serverApi(event);
	const [credentials, capabilities] = await Promise.all([
		api.get<AiCredential[]>('/ai/credentials'),
		api.get<Capabilities>('/me/capabilities')
	]);
	return { credentials, ai: capabilities.ai };
};

const text = (data: FormData, key: string) => {
	const value = data.get(key);
	return typeof value === 'string' && value.trim() ? value.trim() : undefined;
};

export const actions: Actions = {
	save: async (event) => {
		const data = await event.request.formData();
		const provider = aiProviderCode.safeParse(data.get('provider'));
		const parsed = saveAiCredentialSchema.safeParse({
			provider: provider.data,
			apiKey: text(data, 'apiKey'),
			baseUrl: provider.data === 'openai_compatible' ? text(data, 'baseUrl') : undefined,
			modelFast: text(data, 'modelFast'),
			modelSmart: text(data, 'modelSmart')
		});
		// The key is never sent back to the page.
		const values = { provider: provider.data ?? 'anthropic', baseUrl: text(data, 'baseUrl') ?? '' };
		if (!parsed.success) {
			const field = parsed.error.issues[0]?.path[0];
			return fail(400, {
				action: 'save' as const,
				error: field === 'baseUrl' ? ('base_url' as const) : ('invalid' as const),
				values
			});
		}
		try {
			await serverApi(event).put('/ai/credentials', parsed.data);
		} catch (error) {
			const rejected = error instanceof ApiError && error.code === ErrorCode.ValidationFailed;
			return fail(rejected ? 400 : 500, {
				action: 'save' as const,
				error: rejected ? ('rejected' as const) : ('generic' as const),
				values
			});
		}
		return { action: 'save' as const, saved: true };
	},

	remove: async (event) => {
		const id = (await event.request.formData()).get('id');
		if (typeof id !== 'string')
			return fail(400, { action: 'remove' as const, error: 'generic' as const });
		try {
			await serverApi(event).delete(`/ai/credentials/${encodeURIComponent(id)}`);
		} catch {
			return fail(500, { action: 'remove' as const, error: 'generic' as const });
		}
		return { action: 'remove' as const, saved: true };
	},

	toggle: async (event) => {
		const enabled = (await event.request.formData()).get('enabled') === 'true';
		try {
			await serverApi(event).patch('/me/settings', { aiEnabled: enabled });
		} catch {
			return fail(500, { action: 'toggle' as const, error: 'generic' as const });
		}
		return { action: 'toggle' as const, saved: true };
	}
};
