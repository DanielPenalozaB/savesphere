import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { describe, expect, it } from 'vitest';
import DatePicker from './date-picker.svelte';

const hidden = (container: HTMLElement) =>
	container.querySelector<HTMLInputElement>('input[type="hidden"][name="due"]')!;

describe('DatePicker', () => {
	it('posts the date as YYYY-MM-DD and shows it in the locale order', async () => {
		const { container } = await render(DatePicker, {
			label: 'Due',
			name: 'due',
			value: '2026-11-05',
			locale: 'es-CO'
		});
		expect(hidden(container).value).toBe('2026-11-05');
		// Day first in Colombia.
		await expect.element(page.getByRole('spinbutton').first()).toHaveTextContent('05');
	});

	it('picks today from the calendar and clears an optional date', async () => {
		const { container } = await render(DatePicker, {
			label: 'Due',
			name: 'due',
			value: '',
			today: '2026-11-29',
			locale: 'en-US'
		});
		expect(hidden(container).value).toBe('');

		await page.getByRole('button', { name: 'Open calendar' }).click();
		await page.getByRole('button', { name: 'Today' }).click();
		await expect.poll(() => hidden(container).value).toBe('2026-11-29');

		await page.getByRole('button', { name: 'Open calendar' }).click();
		await page.getByRole('button', { name: 'Clear' }).click();
		await expect.poll(() => hidden(container).value).toBe('');
	});
});
