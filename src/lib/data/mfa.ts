/** Events on a user's two-factor authentication that they are emailed about. */
export type MfaAlertKind =
	| 'enabled'
	| 'disabled'
	| 'backup_codes_regenerated'
	| 'backup_code_used'
	| 'locked';
