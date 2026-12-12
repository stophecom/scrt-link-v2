import { brevoProvider } from './providers/brevo';
import type { EmailProvider, SendEmailParams } from './types';

// The active email provider. Swap this line to change providers.
const provider: EmailProvider = brevoProvider;

/** Send a transactional email through the active provider. */
const sendTransactionalEmail = (params: SendEmailParams) => provider.send(params);

/** The provider's marketing contacts (CRM), or undefined if it has none. Use via `#lib/server/crm.ts`. */
export const getAudiences = () => provider.audiences;

export default sendTransactionalEmail;
