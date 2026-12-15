// Types for the MCP App views built by vite-plugin.ts.

declare module 'virtual:mcp-app/*' {
	/** A bundled MCP App view (see #lib/mcp-app/vite-plugin.ts). */
	const html: string;
	export default html;
}

// Translations for the views, injected by vite-plugin.ts: { [locale]: { [key]: message } }.
declare module 'mcp-app:messages' {
	const messages: Record<string, Record<string, string>>;
	export default messages;
}
