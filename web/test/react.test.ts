import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { IdunioProvider, useIdunio, usePageViews } from "../src/react/index.js";

function Probe(props: { route: string }) {
  usePageViews(props.route);
  const sdk = useIdunio();
  return createElement("p", null, typeof sdk.track);
}

describe("the React helper", () => {
  it("renders on the server without touching the SDK", () => {
    const html = renderToString(createElement(IdunioProvider, { options: { key: "idu_web_x" } }, createElement(Probe, { route: "/" })));
    expect(html).toContain("<p>function</p>");
  });
});
