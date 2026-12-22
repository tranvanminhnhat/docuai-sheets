import { expect, type Locator, type Page } from '@playwright/test';

export class DashboardPage {
  readonly page: Page;
  readonly heroHeading: Locator;
  readonly sampleAgencyButton: Locator;
  readonly uploadedPreview: Locator;
  readonly extractButton: Locator;
  readonly readyToExportBadge: Locator;
  readonly vendorField: Locator;
  readonly exportButton: Locator;
  readonly exportSuccessText: Locator;
  readonly batchFileInput: Locator;
  readonly extractAllButton: Locator;
  readonly exportBatchButton: Locator;
  readonly clearBatchButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heroHeading = page.getByRole('heading', {
      name: 'Automated Invoice & Receipt Parsing to Google Sheets',
    });
    this.sampleAgencyButton = page.getByRole('button', { name: 'Sample 1: AI Agency Invoice' });
    this.uploadedPreview = page.getByAltText('Uploaded Invoice');
    this.extractButton = page.getByRole('button', { name: 'Extract Data with Gemini' });
    this.readyToExportBadge = page.getByText('Ready to Export');
    this.vendorField = page.getByText('Vendor Name', { exact: true }).locator('..').getByRole('textbox');
    this.exportButton = page.getByRole('button', { name: 'Append Row to Google Sheet' });
    this.exportSuccessText = page.getByText('Row appended successfully!');
    this.batchFileInput = page.locator('input[type="file"][multiple]');
    this.extractAllButton = page.getByRole('button', { name: 'Extract all invoices' });
    this.exportBatchButton = page.getByRole('button', { name: 'Export completed rows to Sheets' });
    this.clearBatchButton = page.getByRole('button', { name: 'Clear batch' });
  }

  async expectLoaded() {
    await expect(this.page).toHaveURL(/\/$/);
    await expect(this.heroHeading).toBeVisible();
  }

  async loadSampleAgencyInvoice() {
    await this.sampleAgencyButton.click();
    await expect(this.uploadedPreview).toBeVisible();
    await expect(this.page.getByText('invoice-vanguard-agency.png')).toBeVisible();
  }

  async extractData() {
    await this.extractButton.click();
    await expect(this.readyToExportBadge).toBeVisible();
  }

  async exportToSheet() {
    await this.exportButton.click();
    await expect(this.exportSuccessText).toBeVisible();
  }
}
