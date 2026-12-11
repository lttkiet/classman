"use client";

import { createContext, useContext, useMemo } from "react";

type WorkspaceFormatValue = {
  timezone: string;
  currency: string;
};

const WorkspaceFormatContext = createContext<WorkspaceFormatValue>({
  timezone: "Asia/Ho_Chi_Minh",
  currency: "VND",
});

export function WorkspaceFormatProvider({
  timezone,
  currency,
  children,
}: WorkspaceFormatValue & { children: React.ReactNode }) {
  const value = useMemo(() => ({ timezone, currency }), [timezone, currency]);
  return <WorkspaceFormatContext.Provider value={value}>{children}</WorkspaceFormatContext.Provider>;
}

export function useWorkspaceFormat() {
  return useContext(WorkspaceFormatContext);
}
