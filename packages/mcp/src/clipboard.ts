// Copies text to the OS clipboard (Node 22+): pbcopy on macOS, clip on Windows,
// wl-copy / xclip / xsel on Linux. The text goes through stdin, never through argv or
// a shell, so it doesn't show up in process listings.

import { spawn } from 'node:child_process';

const COMMANDS: Record<string, [string, string[]][]> = {
	darwin: [['pbcopy', []]],
	win32: [['clip', []]],
	linux: [
		['wl-copy', []],
		['xclip', ['-selection', 'clipboard']],
		['xsel', ['--clipboard', '--input']]
	]
};

const pipeTo = (command: string, args: string[], text: string) =>
	new Promise<void>((resolve, reject) => {
		const child = spawn(command, args, { stdio: ['pipe', 'ignore', 'ignore'], timeout: 5000 });
		child.on('error', reject);
		child.on('close', (code) =>
			code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`))
		);
		child.stdin.end(text);
	});

/** Copies `text` to the clipboard; throws when no clipboard tool works on this machine. */
export const copyToClipboard = async (text: string) => {
	const candidates = COMMANDS[process.platform] ?? COMMANDS.linux;
	for (const [command, args] of candidates) {
		try {
			await pipeTo(command, args, text);
			return;
		} catch {
			// Try the next tool.
		}
	}
	throw new Error('No clipboard tool available.');
};
