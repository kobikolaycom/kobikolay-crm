"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { categoryParameter, REPORT_CATEGORY_PARAM } from "@/lib/report-params";

const ReportCategoryContext = createContext<string | null>(null);

export function ReportCategoryProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  const search = useSearchParams();
  const onReport = path === "/dashboard" || path === "/activities";
  const raw = categoryParameter(search.get(REPORT_CATEGORY_PARAM));
  // Report pages validate the ID against current permissions and redirect invalid URLs.
  // Persistent layouts cannot prevent a newly created or granted category from being shared.
  const fromUrl = raw;
  const [lastSelected, setLastSelected] = useState<string | null>(null);
  useEffect(() => {
    if (onReport) setLastSelected(fromUrl);
  }, [onReport, fromUrl]);

  // On report screens the URL is authoritative, including an intentionally empty selection.
  // A navigation through another CRM screen retains the last valid shared selection.
  return <ReportCategoryContext.Provider value={onReport ? fromUrl : lastSelected}>{children}</ReportCategoryContext.Provider>;
}

export function useReportCategory() { return useContext(ReportCategoryContext); }
