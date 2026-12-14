import { card, expect, openDevices, resetSettings, setSettings, test } from './fixtures';

test.afterEach(() => resetSettings());

test.describe('Payroll link and the page-level note (settings are changed in the scratch database)', () => {
    test('push off: one page-level note linking to Settings, every card says Push off, no push problems', async ({ page }) => {
        setSettings({ push_enabled: '0' });
        await openDevices(page);
        const note = page.getByTestId('payroll-note');
        await expect(note).toHaveCount(1);
        await expect(note).toContainText('Payroll push is off');
        await expect(note.getByRole('link', { name: 'Change in Settings' })).toHaveAttribute('href', '/settings');
        await expect(page.locator('.links dd .pill').filter({ hasText: 'Push off' })).toHaveCount(3);
        await expect(card(page, 'Warehouse gate').locator('.sum')).toHaveText('2 problems: last sync failed, repeated auto sync failures');
        await expect(card(page, 'Back office').locator('[data-testid="problems"]')).toHaveCount(0);
    });

    test('not configured: one page-level note, every card says Not configured', async ({ page }) => {
        setSettings({ push_url: '' });
        await openDevices(page);
        await expect(page.getByTestId('payroll-note')).toContainText('Payroll push is not set up');
        await expect(page.getByTestId('payroll-note').getByRole('link', { name: 'Set up in Settings' })).toHaveAttribute('href', '/settings');
        await expect(page.locator('.links dd .pill').filter({ hasText: 'Not configured' })).toHaveCount(3);
    });

    test('summary line uses minutes under an hour and hours from 60', async ({ page }) => {
        setSettings({ auto_sync_minutes: '45' });
        await openDevices(page);
        await expect(page.getByTestId('autosum')).toContainText('Auto sync: every 45 min');
        setSettings({ auto_sync_minutes: '1440' });
        await page.reload();
        await expect(page.getByTestId('autosum')).toContainText('Auto sync: every 24 h');
        setSettings({ auto_sync_enabled: '0' });
        await page.reload();
        await expect(page.getByTestId('autosum')).toContainText('Auto sync is off');
        await expect(card(page, 'Warehouse gate').locator('.sum')).toHaveText('2 problems: last sync failed, payroll push failed');
    });
});
