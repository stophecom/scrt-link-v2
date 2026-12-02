import type { Cookies, RequestEvent } from '@sveltejs/kit';

type Locals = App.Locals;

type EventInit = {
	url?: string;
	method?: string;
	/** Sent as multipart form data (what SvelteKit form actions receive). */
	form?: Record<string, string>;
	/** Sent as a JSON body. */
	json?: unknown;
	headers?: Record<string, string>;
	params?: Record<string, string>;
	locals?: Partial<Locals>;
	cookies?: Record<string, string>;
};

/** A Map-backed `Cookies` implementation, enough for actions and handlers. */
export const createCookieJar = (initial: Record<string, string> = {}) => {
	const jar = new Map(Object.entries(initial));
	const cookies: Cookies = {
		get: (name) => jar.get(name),
		getAll: () => [...jar].map(([name, value]) => ({ name, value })),
		set: (name, value) => void jar.set(name, value),
		delete: (name) => void jar.delete(name),
		serialize: (name, value) => `${name}=${value}`
	};
	return { cookies, jar };
};

/**
 * Builds a minimal `RequestEvent` for calling form actions, load functions and
 * `+server.ts` handlers directly. Only the members this codebase reads are real.
 */
export const makeEvent = <Params extends Record<string, string> = Record<string, string>>(
	init: EventInit = {}
) => {
	const url = new URL(init.url ?? 'http://localhost:5173/');
	const headers = new Headers(init.headers);
	let body: BodyInit | undefined;

	if (init.form) {
		const data = new FormData();
		for (const [key, value] of Object.entries(init.form)) data.append(key, value);
		body = data;
	} else if (init.json !== undefined) {
		body = JSON.stringify(init.json);
		headers.set('content-type', 'application/json');
	}

	const request = new Request(url, {
		method: init.method ?? (body ? 'POST' : 'GET'),
		headers,
		body
	});
	const { cookies, jar } = createCookieJar(init.cookies);

	const event = {
		request,
		url,
		params: (init.params ?? {}) as Params,
		locals: { user: null, session: null, ...init.locals } as Locals,
		cookies,
		fetch,
		getClientAddress: () => '127.0.0.1',
		platform: undefined,
		route: { id: null },
		setHeaders: () => {},
		isDataRequest: false,
		isSubRequest: false,
		isRemoteRequest: false,
		tracing: { enabled: false, root: {}, current: {} }
	} as unknown as RequestEvent<Params>;

	return { event, cookies: jar };
};
