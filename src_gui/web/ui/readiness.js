/* What is still missing before the main model can be called, read from the settings as filled in. */

import { t } from '../i18n.js';

/** The settings card of each provider of the main model. */
export const PROVIDER_GROUP = { local: 'logic_model', google: 'google_model', groq: 'groq_model' };

const NEEDS = { local: ['baseUrl'], google: ['apiKey'], groq: ['baseUrl', 'apiKey'] };

/**
 * What the main model's provider lacks, as the labels of its fields; empty
 * when it can be called. Checked from what is filled in rather than by
 * calling anything: a test call on every visit would cost quota to tell
 * someone what they can already see.
 *
 * @param {object[]} groups    GET /api/config's groups
 * @param {string} provider    local, google or groq
 */
export function translatorGaps(groups, provider) {
    const gid = PROVIDER_GROUP[provider];
    const field = key => groups.find(g => g.id === gid)?.fields.find(f => f.key === key);
    const filled = key => {
        const f = field(key);
        return f ? (f.type === 'secret' ? !!f.set : String(f.value || '').trim() !== '') : false;
    };
    return [...(NEEDS[provider] || []), 'modelName'].filter(key => !filled(key)).map(key => t('cfg.label.' + key));
}
