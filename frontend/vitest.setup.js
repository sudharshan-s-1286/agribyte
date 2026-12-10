/** Testing Library cleanup between tests (Vitest globals are disabled). */
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
// Initialise react-i18next once for every test so translated screens render
// their English strings (the default language) without per-test boilerplate.
import i18n from './src/i18n/index.js';

afterEach(async () => {
  cleanup();
  if (i18n.language !== 'en') await i18n.changeLanguage('en');
});
