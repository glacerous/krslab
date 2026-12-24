"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAppStore, AppStore } from "@/lib/store";
import { createShortWorkspaceShareUrl } from "@/lib/share";

const NEW_ORIGIN = "https://krslab.web.id";
const LEGACY_HOST = "krslab.vercel.app";
const DISMISS_KEY = "krslab-domain-banner-dismissed";

export function AppLayout({ children }: { children: React.ReactNode }) {
    const language = useAppStore((state: AppStore) => state.language);
    const datasources = useAppStore((state: AppStore) => state.datasources);
    const plans = useAppStore((state: AppStore) => state.plans);
    const activePlanId = useAppStore((state: AppStore) => state.activePlanId);
    const activeDatasourceId = useAppStore((state: AppStore) => state.activeDatasourceId);
    const [showMoveBanner, setShowMoveBanner] = useState(false);
    const [moving, setMoving] = useState(false);

    useEffect(() => {
        document.documentElement.lang = language;
    }, [language]);

    useEffect(() => {
        if (window.location.hostname === LEGACY_HOST && !sessionStorage.getItem(DISMISS_KEY)) {
            setShowMoveBanner(true);
        }
    }, []);

    const hasSavedData = datasources.length > 0 || plans.length > 0;

    const handleMoveWorkspace = async () => {
        if (!hasSavedData) {
            window.location.href = NEW_ORIGIN;
            return;
        }
        setMoving(true);
        try {
            const { url, tooLarge } = await createShortWorkspaceShareUrl(
                NEW_ORIGIN,
                datasources,
                plans,
                activePlanId,
                activeDatasourceId
            );
            if (tooLarge) {
                toast.error(
                    language === "id"
                        ? "Data terlalu besar untuk dipindahkan otomatis. Gunakan fitur Bagikan Workspace."
                        : "Workspace is too large to move automatically. Use Share Workspace instead."
                );
                return;
            }
            window.location.href = url;
        } catch {
            toast.error(
                language === "id"
                    ? "Gagal memindahkan data. Coba lagi."
                    : "Failed to move workspace. Please try again."
            );
        } finally {
            setMoving(false);
        }
    };

    const handleDismiss = () => {
        sessionStorage.setItem(DISMISS_KEY, "1");
        setShowMoveBanner(false);
    };

    return (
        <div className="flex flex-col h-screen overflow-hidden bg-background text-foreground">
            <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[9999] focus:px-3.5 focus:py-2 focus:bg-[#141413] focus:text-[#f4f4f6] dark:focus:bg-[#f4f4f6] dark:focus:text-[#141413] focus:rounded-md focus:shadow-lg focus:text-xs focus:font-semibold focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#141413] dark:focus:ring-[#f4f4f6] transition-transform"
            >
                Skip to main content
            </a>
            {showMoveBanner && (
                <div
                    role="status"
                    className="flex flex-wrap items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-[#141413] dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-100"
                >
                    <span>
                        {language === "id"
                            ? "KRSlab pindah ke krslab.web.id."
                            : "KRSlab moved to krslab.web.id."}
                    </span>
                    <button
                        type="button"
                        onClick={handleMoveWorkspace}
                        disabled={moving}
                        className="rounded-md bg-[#141413] px-2.5 py-0.5 font-medium text-[#f4f4f6] transition-opacity hover:opacity-90 disabled:opacity-60 dark:bg-amber-100 dark:text-[#141413]"
                    >
                        {moving
                            ? (language === "id" ? "Memindahkan..." : "Moving...")
                            : hasSavedData
                                ? (language === "id" ? "Pindahkan data & buka" : "Move data & open")
                                : (language === "id" ? "Buka krslab.web.id" : "Open krslab.web.id")}
                    </button>
                    <button
                        type="button"
                        onClick={handleDismiss}
                        aria-label={language === "id" ? "Tutup pemberitahuan" : "Dismiss notice"}
                        className="px-1 text-[#6e6e77] hover:text-[#141413] dark:text-amber-200/70 dark:hover:text-amber-100"
                    >
                        ×
                    </button>
                </div>
            )}
            <main id="main-content" tabIndex={-1} className="flex-1 overflow-hidden relative flex flex-col outline-none">
                {children}
            </main>
        </div>
    );
}
