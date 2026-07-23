const API_ORIGIN = "https://www.wtianyia.site";

const worker = {
  async fetch(request, env, _ctx, fetchImpl = fetch) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      const upstreamUrl = new URL(`${url.pathname}${url.search}`, API_ORIGIN);
      return fetchImpl(new Request(upstreamUrl, request));
    }

    return env.ASSETS.fetch(request);
  },
};

export default worker;
