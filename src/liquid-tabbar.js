import { createElement, Fragment, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { GlassLayer } from "./components/liquid-glass/glass-layer.tsx";
import { GlassTabBar } from "./components/liquid-glass/glass-tab-bar.tsx";

const glassButtonRoots = [];

const svg = (...shapes) => createElement(
  "svg",
  { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" },
  shapes.map(([tag, props], index) => createElement(tag, { ...props, key: index })),
);
const path = (d) => ["path", { d }];
const TABS = [
  { value: "home", label: "Home", icon: svg(path("m3.5 10 8.5-7 8.5 7v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"), path("M9 21v-8h6v8")) },
  { value: "history", label: "History", icon: svg(path("M3 12a9 9 0 1 0 2.64-6.36L3 8"), path("M3 3v5h5"), path("M12 7v5l3 2")) },
  { value: "loans", label: "Loans", icon: svg(["rect", { x: 3, y: 5, width: 18, height: 14, rx: 3 }], path("M3 10h18M7 15h3")) },
  { value: "reports", label: "Reports", icon: svg(path("M4 19V5M4 19h17"), path("m7 15 4-4 3 2 6-7")) },
];
const TAB_VALUES = new Set(TABS.map(({ value }) => value));

function Navigation({ initialTab }) {
  const [selectedTab, setSelectedTab] = useState(initialTab);
  const rootRef = useRef(null);

  useLayoutEffect(() => {
    const buttons = rootRef.current?.querySelectorAll('[role="tab"]') || [];
    buttons.forEach((button, index) => {
      button.id = `kharcha-tab-${TABS[index].value}`;
      button.setAttribute("aria-controls", "view-content");
    });
    const panel = document.querySelector("#view-content");
    panel?.setAttribute("role", "tabpanel");
    if (selectedTab) panel?.setAttribute("aria-labelledby", `kharcha-tab-${selectedTab}`);
    else panel?.removeAttribute("aria-labelledby");

    const syncTab = (event) => {
      if (event.detail === null || event.detail === "") setSelectedTab(null);
      else if (TAB_VALUES.has(event.detail)) setSelectedTab(event.detail);
    };
    document.addEventListener("kharcha:set-tab", syncTab);
    return () => document.removeEventListener("kharcha:set-tab", syncTab);
  }, [selectedTab]);

  const changeTab = (value) => {
    setSelectedTab(value);
    document.dispatchEvent(new CustomEvent("kharcha:tab", { detail: value }));
  };

  return createElement(
    "div",
    { ref: rootRef },
    createElement(GlassTabBar, {
      "aria-label": "Primary navigation",
      value: selectedTab,
      onValueChange: changeTab,
      items: TABS,
      surface: "hybrid",
      lens: "frosted",
      tint: 0.58,
      blur: 16,
      className: "kharcha-tab-bar",
      style: { width: "100%" },
    }),
  );
}

export function mountTabBar(element, initialTab) {
  const root = createRoot(element);
  flushSync(() => root.render(createElement(Navigation, { initialTab })));
  return root;
}

export function mountGlassButtons(elements) {
  elements.forEach((element) => {
    if (!element || element.dataset.glassMounted === "true") return;
    const content = element.innerHTML;
    element.dataset.glassHost = "";
    element.dataset.glassMounted = "true";
    const root = createRoot(element);
    root.render(createElement(Fragment, null,
      createElement(GlassLayer, {
        surface: "hybrid",
        floating: true,
        tint: 0.58,
        blur: 16,
        swell: false,
        flash: 0.25,
        optics: { pointerLight: false },
      }),
      createElement("span", { className: "glass-button-content", dangerouslySetInnerHTML: { __html: content } }),
    ));
    glassButtonRoots.push(root);
  });
}
