/**
 * For popups (dropdowns, calendars) that may sit inside a modal <dialog>. The dialog is in the
 * browser's top layer, above anything portalled to <body>, so the popup must open inside it;
 * and Escape should close only the popup, not the dialog around it.
 */
export function dialogLayer(anchor: () => HTMLElement | null, open: () => boolean) {
	const dialog = $derived(anchor()?.closest('dialog') ?? null);

	$effect(() => {
		const target = dialog;
		if (!open() || !target) return;
		// The dialog gets its "cancel" after the popup has already closed: keep blocking it a tick.
		const keepDialogOpen = (event: Event) => event.preventDefault();
		target.addEventListener('cancel', keepDialogOpen);
		return () => setTimeout(() => target.removeEventListener('cancel', keepDialogOpen));
	});

	return {
		/** Where to portal the popup. */
		get portalTo(): HTMLElement | string {
			return dialog ?? 'body';
		},
		/** Keeps the popup within the dialog, which clips what overflows it. */
		get boundary(): HTMLElement | undefined {
			return dialog ?? undefined;
		}
	};
}
