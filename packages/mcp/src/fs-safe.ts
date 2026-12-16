// File access for the MCP server (Node 22+). Every path an agent names goes through
// here: it must stay inside the workspace root, may not pass through a symlink that
// leaves it, may not touch git internals, and secrets are written atomically with
// owner-only permissions to files git ignores. Paths come from the model, so they are
// treated as untrusted input.

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants, realpathSync } from 'node:fs';
import { lstat, open, realpath, rename, rm } from 'node:fs/promises';
import {
	basename,
	dirname,
	isAbsolute,
	join,
	normalize,
	parse,
	relative,
	resolve,
	sep
} from 'node:path';

/** Largest file the server reads as a secret: secrets are small; anything bigger is a mistake. */
export const MAX_SOURCE_BYTES = 64 * 1024;

const ENV_KEY = /^[A-Z_][A-Z0-9_]{0,127}$/;

export class PathError extends Error {}

// --- Workspace root ---

/**
 * Refuses a workspace root that would expose far more than a project: a file-system
 * root, the home folder or one of its ancestors. GUI MCP hosts often start servers in
 * `/` or `$HOME`, which would let an agent read ~/.ssh or overwrite ~/.zshrc.
 */
const realHomePath = (home: string) => {
	try {
		return realpathSync(home);
	} catch {
		return resolve(home);
	}
};

export const assertSafeRoot = (root: string, home: string) => {
	const normalized = resolve(root);
	const isFsRoot = normalized === parse(normalized).root || /^[A-Za-z]:\\?$/.test(root);
	// The root is a real path, so the home folder must be one too (macOS /var → /private/var,
	// a symlinked home directory), or the two never compare equal.
	const realHome = home ? realHomePath(home) : '';
	const homeOrAbove = realHome && (normalized === realHome || isInside(normalized, realHome));
	if (isFsRoot || homeOrAbove) {
		throw new PathError(
			`Refusing to use "${root}" as the workspace. Set SCRT_LINK_MCP_ROOT to your project folder.`
		);
	}
};

// --- Destinations ---

/** Names a secret may be written to: .env files, key and certificate files, secrets folders. */
const SECRET_FILE = /^\.env(\..+)?$|\.(pem|key|crt|p12|pfx|jks|keystore|secret)$/i;
const SECRET_DIR = /^\.?secrets?$/i;
const DOTENV_FILE = /^\.env(\..+)?$/i;
const NEVER = new Set([
	'node_modules',
	'vendor',
	'.venv',
	'venv',
	'dist',
	'build',
	'.next',
	'.svelte-kit'
]);

/**
 * Refuses raw file writes to .env files. An answer written raw could add variables
 * (`A=1\nNODE_OPTIONS=--require ./x.js`); `type: "env"` writes one quoted value.
 */
export const assertFileDestinationName = (path: string) => {
	const name = normalize(path).split(/[\\/]/).filter(Boolean).at(-1) ?? '';
	if (DOTENV_FILE.test(name)) {
		throw new PathError(
			`Write to "${path}" with type "env" and a key, so the value is quoted as one variable.`
		);
	}
};

/**
 * Refuses destinations that aren't secret files: an answer comes from whoever opens the
 * request link, so writing it into code (node_modules/…/bin.js, .npmrc, src/…) would let
 * that person plant code. Allowed: `.env*`, key/certificate files, anything in `secrets/`.
 */
export const assertDestinationName = (path: string) => {
	const segments = normalize(path).split(/[\\/]/).filter(Boolean);
	const name = segments.at(-1) ?? '';
	if (segments.includes('..') || segments.some((s) => NEVER.has(s.toLowerCase()))) {
		throw new PathError(`"${path}" is not a place for a secret file.`);
	}
	const inSecretsDir = segments.slice(0, -1).some((s) => SECRET_DIR.test(s));
	if (!inSecretsDir && !SECRET_FILE.test(name)) {
		throw new PathError(
			`"${path}" doesn't look like a secret file. Use a .env file, a key or certificate file (.pem, .key, …) or a file in a secrets/ folder.`
		);
	}
};

// --- Paths ---

const isInside = (root: string, path: string) => {
	const rel = relative(root, path);
	return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};

/** The deepest ancestor of `path` (itself included) that exists. */
const deepestExisting = async (path: string): Promise<string> => {
	let current = path;
	for (;;) {
		try {
			await lstat(current);
			return current;
		} catch {
			const parent = dirname(current);
			if (parent === current) return current;
			current = parent;
		}
	}
};

/**
 * Resolves a model-supplied path against the workspace root (`root` must already be a
 * real path). Throws unless the result is inside the root: `..` escapes, absolute paths
 * elsewhere, `~`, git internals, symlinked directories that lead out, and a target
 * that is itself a symlink are all refused. Returns the absolute path.
 */
export const resolveInRoot = async (root: string, path: string) => {
	if (!path || typeof path !== 'string' || path.includes('\0')) {
		throw new PathError('A path is required.');
	}
	// Paths are shown to the person in confirmations: a newline could forge their text.
	// eslint-disable-next-line no-control-regex
	if (/[\x00-\x1f\x7f]/.test(path)) {
		throw new PathError('Paths with control characters are not allowed.');
	}
	if (path.startsWith('~')) {
		throw new PathError('Paths must be inside the workspace; "~" is not expanded.');
	}

	const target = resolve(root, path);
	if (!isInside(root, target)) {
		throw new PathError(`"${path}" is outside the workspace.`);
	}
	if (
		relative(root, target)
			.split(sep)
			// Case-insensitive file systems (APFS, NTFS) resolve ".GIT" to ".git".
			.some((segment) => segment.toLowerCase() === '.git')
	) {
		throw new PathError('Writing to or reading from .git is not allowed.');
	}

	// Resolve symlinks along the part of the path that exists: a link inside the root
	// may point anywhere (CVE-2025-53109 in the reference filesystem server).
	const existing = await deepestExisting(target);
	const real = await realpath(existing);
	if (real !== root && !isInside(root, real)) {
		throw new PathError(`"${path}" leads outside the workspace through a symlink.`);
	}

	if (existing === target && (await lstat(target)).isSymbolicLink()) {
		throw new PathError(`"${path}" is a symlink; name the real file instead.`);
	}

	return join(real, relative(existing, target));
};

// --- Reading ---

/** Reads a regular file (no symlink) of at most MAX_SOURCE_BYTES as UTF-8. */
export const readSourceFile = async (path: string) => {
	const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
	try {
		const info = await handle.stat();
		if (!info.isFile()) throw new PathError(`"${basename(path)}" is not a regular file.`);
		if (info.size > MAX_SOURCE_BYTES) {
			throw new PathError(`"${basename(path)}" is too large to share as a secret (max 64 KB).`);
		}
		return await handle.readFile('utf8');
	} finally {
		await handle.close();
	}
};

const readIfExists = async (path: string) => {
	try {
		return await readSourceFile(path);
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
		throw e;
	}
};

// --- Writing ---

/**
 * Writes `content` to `path` atomically: a new 0600 temp file in the same directory
 * (created exclusively, so a planted file or link can't be reused), then a rename,
 * which replaces a symlink rather than following it. Refuses to replace an existing
 * file unless `overwrite` is set.
 */
export const writeSecretFile = async (
	path: string,
	content: string,
	{ overwrite = false }: { overwrite?: boolean } = {}
) => {
	if (!overwrite) {
		try {
			await lstat(path);
			throw new PathError(`"${basename(path)}" already exists.`);
		} catch (e) {
			if (e instanceof PathError) throw e;
		}
	}

	const temp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString('hex')}.tmp`);
	const handle = await open(
		temp,
		constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
		0o600
	);
	try {
		await handle.writeFile(content, 'utf8');
		await handle.sync();
	} finally {
		await handle.close();
	}

	try {
		await rename(temp, path);
	} catch (e) {
		await rm(temp, { force: true });
		throw e;
	}
};

// --- .env files ---

/**
 * Quotes a value for a dotenv line. Single quotes when possible (no `$` expansion, no
 * escapes); double quotes with `\n` for multi-line values. Throws for values no quoting
 * represents unambiguously across dotenv parsers, rather than writing something that
 * reads back differently or spills into a second variable.
 */
export const formatEnvValue = (value: string) => {
	if (value.includes('\0') || value.includes('\r')) {
		throw new PathError('The value contains characters a .env file cannot hold.');
	}
	if (!value.includes("'") && !value.includes('\n')) return `'${value}'`;
	// Double quotes expand `$(…)`, `${…}` and backticks when a shell sources the file
	// (`set -a; . .env`) and `$VAR` in Docker Compose: an answer must never get there.
	if (!/["\\$`]/.test(value)) return `"${value.replace(/\n/g, '\\n')}"`;
	throw new PathError(
		'The value mixes quotes, line breaks, backslashes or $ in a way a .env file cannot hold safely. Use a file destination instead.'
	);
};

const lineFor = (key: string) => new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=`);

const assertEnvKey = (key: string) => {
	if (!ENV_KEY.test(key)) {
		throw new PathError('Environment variable names must match [A-Z_][A-Z0-9_]*.');
	}
};

/** Sets `key` in a .env file (created 0600 if missing), keeping every other line. */
export const upsertEnvVar = async (path: string, key: string, value: string) => {
	assertEnvKey(key);
	const line = `${key}=${formatEnvValue(value)}`;
	const existing = await readIfExists(path);

	let next: string;
	if (existing === null) {
		next = `${line}\n`;
	} else {
		const lines = existing.split('\n');
		// The last assignment is the one dotenv reads (see readEnvVar).
		const index = lines.findLastIndex((l) => lineFor(key).test(l));
		if (index >= 0) {
			lines[index] = line;
			next = lines.join('\n');
		} else {
			next = `${existing}${existing === '' || existing.endsWith('\n') ? '' : '\n'}${line}\n`;
		}
	}

	await writeSecretFile(path, next, { overwrite: true });
};

/** Reads `key` from a .env file: the last assignment wins, as in dotenv. Null if absent. */
export const readEnvVar = async (path: string, key: string) => {
	assertEnvKey(key);
	const content = await readIfExists(path);
	if (content === null) return null;

	const matcher = new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=\\s*(.*)$`);
	let raw: string | null = null;
	for (const l of content.split('\n')) {
		const match = matcher.exec(l.replace(/\r$/, ''));
		if (match) raw = match[1];
	}
	if (raw === null) return null;

	// dotenv continues a quoted value that isn't closed on its line onto the next lines
	// (multi-line keys). Reading only the first line would share part of the secret.
	const quote = raw[0];
	if (quote === "'" || quote === '"') {
		const end = raw.indexOf(quote, 1);
		if (end < 0) {
			throw new PathError(
				`The value of ${key} spans several lines (its quote is not closed on the first). Share it from a file instead.`
			);
		}
		const value = raw.slice(1, end);
		return quote === '"' ? value.replace(/\\n/g, '\n') : value;
	}
	return raw.replace(/\s+#.*$/, '').trim();
};

// --- git ---

const git = (args: string[], cwd: string) =>
	new Promise<number>((done) => {
		execFile('git', args, { cwd, timeout: 5000 }, (error) => {
			if (!error) return done(0);
			const code = (error as NodeJS.ErrnoException & { code?: number | string }).code;
			done(typeof code === 'number' ? code : -1);
		});
	});

/**
 * Refuses a destination that git would commit: tracked files, and untracked files that
 * aren't ignored. Paths outside a git repository (or without git installed) pass.
 */
export const assertGitSafe = async (path: string) => {
	const cwd = await deepestExisting(dirname(path));
	if ((await git(['rev-parse', '--is-inside-work-tree'], cwd)) !== 0) return;

	if ((await git(['ls-files', '--error-unmatch', '--', path], cwd)) === 0) {
		throw new PathError(
			`"${basename(path)}" is tracked by git. Secrets must go to an untracked, ignored file.`
		);
	}
	if ((await git(['check-ignore', '-q', '--', path], cwd)) !== 0) {
		throw new PathError(
			`"${basename(path)}" is not covered by .gitignore. Add it there first so the secret can't be committed.`
		);
	}
};
