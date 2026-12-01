// Public assets (white-label logos, app icons, OG images) live in a shared,
// public-read bucket and are referenced from every tenant's pages by key, so the
// keys are public too. The server therefore decides where an upload lands: a
// caller-chosen key would let any signed-in user overwrite another tenant's
// branding by re-uploading to a key read off that tenant's HTML.

// Upload dropzones accept `image/*`; map the common types to an extension and
// refuse the rest. The bucket policy separately requires `image/*`.
const IMAGE_EXTENSIONS: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/gif': 'gif',
	'image/webp': 'webp',
	'image/avif': 'avif',
	'image/svg+xml': 'svg',
	'image/x-icon': 'ico',
	'image/vnd.microsoft.icon': 'ico',
	'image/bmp': 'bmp',
	'image/tiff': 'tiff',
	'image/heic': 'heic',
	'image/heif': 'heif'
};

export const getPublicImageExtension = (contentType: string): string | null =>
	IMAGE_EXTENSIONS[contentType.trim().toLowerCase()] ?? null;

/**
 * A fresh key under the uploader's own prefix, or null for an unsupported type.
 * Fresh per call, so an upload can never land on an existing object.
 */
export const buildPublicImageKey = (userId: string, contentType: string): string | null => {
	const extension = getPublicImageExtension(contentType);

	return extension ? `${userId}/${crypto.randomUUID()}.${extension}` : null;
};

/**
 * Whether a submitted asset key may be saved on a white-label site. Allowed: not
 * submitted, cleared, unchanged from what the site already has (keeps legacy flat
 * keys and other org admins' uploads), or freshly uploaded by this user.
 */
export const isAssetKeyAllowed = ({
	key,
	existingKey,
	userId
}: {
	key: string | null | undefined;
	existingKey: string | null | undefined;
	userId: string;
}): boolean => {
	if (key === undefined || key === null || key === '') {
		return true;
	}

	if (key === existingKey) {
		return true;
	}

	return key.startsWith(`${userId}/`);
};
