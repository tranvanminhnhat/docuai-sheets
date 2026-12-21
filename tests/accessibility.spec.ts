import { test, expect, type Page } from '@playwright/test';
import { LoginPage } from './pages/LoginPage';

async function checkBasicAccessibility(page: Page) {
  // 1. Every visible <img> must have non-empty alt text
  const imagesMissingAlt = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('img'))
      .filter((img) => img.offsetParent !== null)
      .filter((img) => !img.hasAttribute('alt') || img.getAttribute('alt')?.trim() === '')
      .map((img) => img.src);
  });
  expect(imagesMissingAlt, 'All visible images should have meaningful alt text').toEqual([]);

  // 2. Every visible text/email/password/number input must have an accessible label
  const unlabeledInputs = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('input'))
      .filter((input) => input.type !== 'hidden' && input.offsetParent !== null)
      .filter((input) => {
        const hasAriaLabel = Boolean(input.getAttribute('aria-label')?.trim());
        const hasAriaLabelledBy = Boolean(input.getAttribute('aria-labelledby')?.trim());
        const hasLabelElement = Boolean(input.labels && input.labels.length > 0);
        return !hasAriaLabel && !hasAriaLabelledBy && !hasLabelElement;
      })
      .map((input) => input.name || input.id || input.type);
  });
  expect(unlabeledInputs, 'All visible form inputs should have labels').toEqual([]);

  // 3. Heading hierarchy should start with H1 and never skip levels (e.g. H1 -> H3)
  const headingLevels = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) => Number(el.tagName.replace('H', '')));
  });
  expect(headingLevels.length, 'Page should have at least one heading').toBeGreaterThan(0);
  expect(headingLevels, 'Page should include an H1 heading').toContain(1);
  for (let i = 1; i < headingLevels.length; i++) {
    expect(
      headingLevels[i] - headingLevels[i - 1],
      `Heading jumped from H${headingLevels[i - 1]} to H${headingLevels[i]}`
    ).toBeLessThanOrEqual(1);
  }
}

test.describe('Accessibility (a11y) Checks', () => {
  test('/login passes alt-text, form labels, heading hierarchy, and keyboard Tab navigation', async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.expectLoaded();

    await checkBasicAccessibility(page);

    // 4. Verify interactive controls on /login are reachable via keyboard Tab
    const reachedControls = new Set<string>();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const activeDesc = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return '';
        return `${el.tagName}:${el.getAttribute('id') || el.textContent?.trim() || ''}`;
      });
      reachedControls.add(activeDesc);
    }

    const reachedList = Array.from(reachedControls);
    expect(reachedList.some((item) => item.includes('Continue with Google'))).toBe(true);
    expect(reachedList.some((item) => item.includes('INPUT:email'))).toBe(true);
    expect(reachedList.some((item) => item.includes('INPUT:password'))).toBe(true);
    expect(reachedList.some((item) => item.includes('BUTTON:Sign in'))).toBe(true);
  });
});
