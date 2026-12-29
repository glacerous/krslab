import type { Metadata } from "next";
import { ViewClient } from "./ViewClient";

type ViewPageProps = {
    searchParams?: {
        n?: string;
        sks?: string;
        c?: string;
        mode?: string;
        p?: string;
        ds?: string;
    };
};

export function generateMetadata({ searchParams }: ViewPageProps): Metadata {
    const sanitizeParam = (v: string | undefined, max = 60) => (v ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
    const mode = searchParams?.mode;
    const planName = sanitizeParam(searchParams?.n);
    const sks = /^\d{1,3}$/.test(searchParams?.sks?.trim() ?? "") ? searchParams!.sks!.trim() : "";
    const courseCount = /^\d{1,3}$/.test(searchParams?.c?.trim() ?? "") ? searchParams!.c!.trim() : "";
    const planCount = /^\d{1,3}$/.test(searchParams?.p?.trim() ?? "") ? searchParams!.p!.trim() : "";
    const dsCount = /^\d{1,3}$/.test(searchParams?.ds?.trim() ?? "") ? searchParams!.ds!.trim() : "";

    if (mode === "workspace") {
        const pageTitle = planCount
            ? `Transfer Ruang Kerja (${planCount} Plan)`
            : "Transfer Ruang Kerja";
        const ogTitle = `${pageTitle} | KRSlab`;
        const description = dsCount && planCount
            ? `Buka untuk menyalin ruang kerja KRS (${dsCount} sumber data, ${planCount} rencana jadwal) ke perangkat ini.`
            : "Buka tautan ini untuk menyalin ruang kerja KRS ke perangkat kamu.";
        return {
            title: pageTitle,
            description,
            robots: { index: false, follow: true },
            openGraph: {
                title: ogTitle,
                description,
                type: "website",
                siteName: "KRSlab"
            },
            twitter: {
                card: "summary_large_image",
                title: ogTitle,
                description
            }
        };
    }

    const pageTitle = planName
        ? (sks ? `${planName} (${sks} SKS)` : planName)
        : "Jadwal KRS";
    const ogTitle = `${pageTitle} | KRSlab`;

    const description = courseCount
        ? `${courseCount} mata kuliah · Lihat jadwal lengkap atau salin ke ruang kerjamu di KRSlab.`
        : "Lihat jadwal kuliah mingguan atau salin ke ruang kerjamu di KRSlab.";

    return {
        title: pageTitle,
        description,
        robots: { index: false, follow: true },
        openGraph: {
            title: ogTitle,
            description,
            type: "website",
            siteName: "KRSlab"
        },
        twitter: {
            card: "summary_large_image",
            title: ogTitle,
            description
        }
    };
}

export default function ViewPage() {
    return <ViewClient />;
}
