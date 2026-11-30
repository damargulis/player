import React from "react";
import ReactDOM from "react-dom";
import SceneBoundary from "./SceneBoundary";

/**
 * With no error boundary, one page throwing blanked the whole window — The Streets' album page
 * did, on every visit. A boundary keeps it to the page and offers a way back.
 *
 * Driven as React drives it (getDerivedStateFromError, then render) rather than by rendering a
 * component that throws: in development React re-reports a caught error on window, and this
 * runner fails the suite on that even though the boundary handled it.
 */
describe("SceneBoundary", () => {
  it("shows the error in place of the page, with Back", () => {
    let backs = 0;
    const boundary = new SceneBoundary({label: "This page", onBack: () => backs++});
    boundary.state = SceneBoundary.getDerivedStateFromError(new Error("Cannot read property 'name' of undefined"));
    const root = document.body.appendChild(document.createElement("div"));
    ReactDOM.render(boundary.render(), root);
    expect(root.textContent).toContain("This page hit an error");
    expect(root.textContent).toContain("Cannot read property 'name' of undefined");
    root.querySelector("button").click();
    expect(backs).toBe(1);
    ReactDOM.unmountComponentAtNode(root);
    root.remove();
  });

  it("offers no Back where there is nowhere to go back to", () => {
    const boundary = new SceneBoundary({label: "This page"});
    boundary.state = SceneBoundary.getDerivedStateFromError(new Error("x"));
    const root = document.createElement("div");
    ReactDOM.render(boundary.render(), root);
    expect([...root.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Try again"]);
  });

  it("renders its children untouched when nothing throws", () => {
    const root = document.createElement("div");
    ReactDOM.render(<SceneBoundary label="This page"><b>fine</b></SceneBoundary>, root);
    expect(root.innerHTML).toBe("<b>fine</b>");
    ReactDOM.unmountComponentAtNode(root);
  });
});
