"use client";

import { createContext, createElement, useContext, useEffect, useLayoutEffect, type ReactNode } from "react";

import { api } from "../default-client.js";
import type { InitOptions } from "../types.js";

const Context = createContext(api);
const useBeforeEffects = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function IdunioProvider(props: { options: InitOptions; children?: ReactNode }) {
  useBeforeEffects(() => {
    api.init(props.options);
  }, []);
  return createElement(Context.Provider, { value: api }, props.children);
}

export function useIdunio() {
  return useContext(Context);
}

export function usePageViews(routeKey: string): void {
  useEffect(() => {
    api.page();
  }, [routeKey]);
}
