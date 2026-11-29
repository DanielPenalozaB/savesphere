import { chargeCosts } from '@savesphere/core';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { describe, expect, it } from 'vitest';
import ChargeCosts from './charge-costs.svelte';

const cop = (pesos: number) => pesos * 100;

describe('ChargeCosts', () => {
	it('shows what the charges cost and how much can be saved by cancelling', async () => {
		render(ChargeCosts, {
			costs: chargeCosts([
				{ monthlyMinor: cop(39_500), mandatory: false, cancelledOn: null },
				{ monthlyMinor: cop(4_390), mandatory: true, cancelledOn: null },
				{ monthlyMinor: cop(67_800), mandatory: false, cancelledOn: null },
				{ monthlyMinor: cop(26_302), mandatory: false, cancelledOn: null }
			]),
			currency: 'COP',
			locale: 'en-US'
		});
		await expect.element(page.getByText('$137,992')).toBeVisible();
		await expect.element(page.getByText('$1,655,904')).toBeVisible();
		await expect
			.element(
				page.getByText('You could save $1,603,224 a year by cancelling the optional charges.')
			)
			.toBeVisible();
	});

	it('says so when every charge is mandatory', async () => {
		render(ChargeCosts, {
			costs: chargeCosts([{ monthlyMinor: cop(4_390), mandatory: true, cancelledOn: null }]),
			currency: 'COP',
			locale: 'en-US'
		});
		await expect.element(page.getByText('Every active charge is mandatory.')).toBeVisible();
	});
});
