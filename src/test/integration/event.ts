import { type Cookies, type HttpError, isHttpError, type RequestEvent } from '@sveltejs/kit';

export type EventInit = {
	url?: string;
	method?: string;
	/** Sent as multipart form data (what SvelteKit form actions receive). */
	form?: Record<string, string>;
	/**
	 * Sent the way a superforms `dataType: 'json'` form posts: the data travels
	 * typed (numbers stay numbers), so schemas that don't coerce strings accept it.
	 */
	superform?: Record<string, SuperformValue>;
	/** Sent as a JSON body. */
	json?: unknown;
	/** Sent as is, labeled JSON: for malformed bodies. */
	rawJson?: string;
	headers?: Record<string, string>;
	params?: Record<string, string>;
	/** Factory rows (e.g. `createUser()`) can be passed as `user` directly. */
	locals?: Partial<App.Locals>;
	cookies?: Record<string, string>;
	/** For `load` functions that call `await parent()`: the parent layouts' data. */
	parent?: () => Promise<unknown>;
};

type SuperformValue = string | number | boolean | undefined | (string | number | boolean)[];

/**
 * devalue's encoding (what superforms parses from `__superform_json`): a flat
 * list of values, where objects and arrays hold the indexes of their members
 * and -1 stands for `undefined`.
 */
const encodeSuperformJson = (data: Record<string, SuperformValue>) => {
	const values: unknown[] = [undefined];
	const add = (value: unknown) => values.push(value) - 1;
	const encode = (value: SuperformValue) =>
		value === undefined ? -1 : Array.isArray(value) ? add(value.map(add)) : add(value);

	values[0] = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encode(value)]));
	return JSON.stringify(values);
};

/** A Map-backed `Cookies` implementation, enough for actions and handlers. */
export const createCookieJar = (initial: Record<string, string> = {}) => {
	const jar = new Map(Object.entries(initial));
	const cookies: Cookies = {
		get: (name) => jar.get(name),
		getAll: () => [...jar].map(([name, value]) => ({ name, value })),
		set: (name, value) => void jar.set(name, value),
		delete: (name) => void jar.delete(name),
		serialize: (name, value) => `${name}=${value}`,
		// Not used by any handler under test; fail loudly if that changes.
		parse: () => {
			throw new Error('cookies.parse is not implemented in the test cookie jar');
		}
	};
	return { cookies, jar };
};

/**
 * Builds a minimal `RequestEvent` for calling form actions, load functions and
 * `+server.ts` handlers directly. Only the members this codebase reads are real.
 *
 * `Event` is the handler's own (route-specific) event type; prefer `invoke`,
 * which infers it, over passing it by hand.
 */
export const makeEvent = <Event = RequestEvent>(init: EventInit = {}) => {
	const url = new URL(init.url ?? 'http://localhost:5173/');
	const headers = new Headers(init.headers);
	let body: BodyInit | undefined;

	if (init.form) {
		const data = new FormData();
		for (const [key, value] of Object.entries(init.form)) data.append(key, value);
		body = data;
	} else if (init.superform) {
		const data = new FormData();
		data.append('__superform_json', encodeSuperformJson(init.superform));
		body = data;
	} else if (init.json !== undefined) {
		body = JSON.stringify(init.json);
		headers.set('content-type', 'application/json');
	} else if (init.rawJson !== undefined) {
		body = init.rawJson;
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
		params: init.params ?? {},
		locals: { user: null, session: null, whiteLabelSite: null, ...init.locals },
		cookies,
		parent: init.parent ?? (async () => ({})),
		depends: () => {},
		fetch,
		getClientAddress: () => '127.0.0.1',
		platform: undefined,
		route: { id: null },
		setHeaders: () => {},
		isDataRequest: false,
		isSubRequest: false,
		isRemoteRequest: false,
		tracing: { enabled: false, root: {}, current: {} }
	};

	// The one deliberate cast: a partial stand-in for SvelteKit's event.
	return { event: event as unknown as Event, cookies: jar };
};

/**
 * Calls a form action, load function or request handler with a fake event.
 * The event type is inferred from the handler, so tests need no casts.
 *
 * @example const response = await invoke(POST, { params: { key }, json: body });
 */
export const invoke = <Event, Result>(handler: (event: Event) => Result, init: EventInit = {}) =>
	handler(makeEvent<Event>(init).event);

/**
 * Resolves to the `HttpError` that `error(...)` throws instead of rejecting, so
 * a test can assert on the status like any other result.
 *
 * @example expect(await orHttpError(invoke(load, init))).toMatchObject({ status: 403 });
 */
export const orHttpError = async <T>(pending: T | Promise<T>): Promise<T | HttpError> => {
	try {
		return await pending;
	} catch (e) {
		if (isHttpError(e)) return e;
		throw e;
	}
};

/**
 * A load function's data, for reading its fields: a load that can redirect is typed
 * `Data | void`. Fails the test when the load returned nothing.
 *
 * @example const { secrets } = loaded(await invoke(load, init));
 */
export const loaded = <T>(data: T | void): T => {
	if (data === undefined) throw new Error('The load returned no data.');
	return data;
};
