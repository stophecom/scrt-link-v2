import { ReadReceiptOptions, SecretType, ThemeOptions } from '#lib/data/enums.ts';
import { DAY, MIN } from '#lib/data/units.ts';
import { m } from '#lib/paraglide/messages.js';

export const expiresInOptions = [10 * MIN, 60 * MIN, DAY, 7 * DAY];
export const expiresInOptionsExtended = [...expiresInOptions, 30 * DAY];
// What the secret form submits when the plan offers no choice (the "medium" option).
export const defaultExpiresIn = expiresInOptionsExtended[(expiresInOptionsExtended.length / 2) | 0];

export const getExpiresInOptions = (availableOptions?: number[]) => {
	const options = [
		{
			value: 10 * MIN, // Time period in milliseconds
			label: m.sleek_away_gull_gaze({ amount: 10 })
		},
		{
			value: 60 * MIN,
			label: m.close_pink_ant_radiate()
		},
		{
			value: DAY,
			label: m.secret_expiration_one_day()
		},
		{
			value: 7 * DAY,
			label: m.secret_expiration_one_week()
		},
		{
			value: 30 * DAY,
			label: m.secret_expiration_one_month()
		}
	].map((item) => ({
		...item,
		disabled: !availableOptions?.find((option) => option === item.value)
	}));

	return options;
};

export const getReadReceiptOptions = () => [
	{
		value: ReadReceiptOptions.NONE,
		label: m.vivid_super_husky_mend()
	},
	{
		value: ReadReceiptOptions.EMAIL,
		label: m.clear_lost_goose_beam()
	},
	{
		value: ReadReceiptOptions.NTFY,
		label: 'Ntfy*'
	}
];

export const getThemeOptions = () => [
	{
		value: ThemeOptions.NAVY,
		label: 'Default'
	},
	{
		value: ThemeOptions.PINK,
		label: 'Pink'
	},
	{
		value: ThemeOptions.PURPLE,
		label: 'Purple'
	},
	{
		value: ThemeOptions.BLUE,
		label: 'Blue'
	},
	{
		value: ThemeOptions.TEAL,
		label: 'Teal'
	}
];

export const getSecretTypes = () => [
	{
		value: SecretType.TEXT,
		label: m.aloof_caring_anteater_compose()
	},
	{
		value: SecretType.FILE,
		label: m.flat_warm_file_tab_label()
	},
	{
		value: SecretType.REDIRECT,
		label: m.bad_royal_kudu_nudge()
	},
	{
		value: SecretType.SNAP,
		label: 'Snap'
	},
	{
		value: SecretType.NEOGRAM,
		label: 'Neogram'
	}
];
