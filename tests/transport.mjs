import nock from "nock";
export const metadata = {
	allPerpMetas: [{ universe: [{ name: "BTC", szDecimals: 5 }] }],
	spotMeta: { tokens: [], universe: [] },
	perpDexs: [null],
};
export function mockTransport(t, handle) {
	nock.disableNetConnect();
	t.after(() => nock.enableNetConnect());
	t.mock.method(globalThis, "fetch", async (input, init) => {
		const request = new Request(input, init);
		if (request.url.startsWith("http:") || request.redirect !== "error")
			throw Error("Unsafe request");
		const body = init.body?.startsWith("{")
			? JSON.parse(init.body)
			: Object.fromEntries(new URLSearchParams(init.body));
		const data = handle({
			url: new URL(input),
			headers: Object.fromEntries(new Headers(init.headers)),
			body,
			method: init.method,
		});
		return Response.json(data);
	});
}
