import { UsageMetric } from '#lib/data/usage.ts';

import { tryRecordUsage } from '../usage';
import { brevoProvider } from './providers/brevo';
import type { EmailProvider, SendEmailParams } from './types';

// The active email provider. Swap this line to change providers.
const provider: EmailProvider = brevoProvider;

/** Send a transactional email through the active provider. Counted for admin Monitoring. */
const sendTransactionalEmail = async (params: SendEmailParams) => {
	try {
		const result = await provider.send(params);
		await tryRecordUsage(UsageMetric.EMAIL, { dimension: 'sent' });
		return result;
	} catch (error) {
		await tryRecordUsage(UsageMetric.EMAIL, { dimension: 'failed' });
		throw error;
	}
};

/** The provider's marketing contacts (CRM), or undefined if it has none. Use via `#lib/server/crm.ts`. */
export const getAudiences = () => provider.audiences;

export default sendTransactionalEmail;
