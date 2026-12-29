import { cache } from "react";
import type { Metadata } from "next";
import { ViewClient } from "@/app/view/ViewClient";
import { getShareRecord } from "@/lib/redis";
import {
    isValidEncryptedShareEnvelope,
    isValidSharePayload,
    type EncryptedShareEnvelope,
    type SharePayload
} from "@/lib/share";

type LoadedShareRecord =
    | { kind: "encrypted"; envelope: EncryptedShareEnvelope }
    | { kind: "plain"; payload: SharePayload };

const loadShareRecord = cache(async (id: string): Promise<LoadedShareRecord | null> => {
    if (!id || !/^[A-Za-z0-9_-]{4,32}$/.test(id)) return null;
    const raw = await getShareRecord(id);
    if (!raw) return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (isValidEncryptedShareEnvelope(parsed)) {
            return { kind: "encrypted", envelope: parsed };
        }
        if (isValidSharePayload(parsed)) {
            return { kind: "plain", payload: parsed };
        }
        return null;
    } catch {
        return null;
    }
});

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
    const record = await loadShareRecord(params.id);

    if (!record || record.kind === "encrypted") {
        return {
            title: "Jadwal KRS",
            description: "Lihat jadwal kuliah mingguan atau salin ke ruang kerjamu di KRSlab.",
            robots: { index: false, follow: true },
            openGraph: {
                title: "Jadwal KRS | KRSlab",
                description: "Lihat jadwal kuliah mingguan atau salin ke ruang kerjamu di KRSlab.",
                type: "website",
                siteName: "KRSlab",
                images: [{ url: "/share-og.png", width: 1200, height: 630, alt: "KRSlab" }]
            },
            twitter: {
                card: "summary_large_image",
                title: "Jadwal KRS | KRSlab",
                description: "Lihat jadwal kuliah mingguan atau salin ke ruang kerjamu di KRSlab.",
                images: ["/share-og.png"]
            }
        };
    }

    const payload = record.payload;

    if (payload.t === "catalog") {
        const totalClasses = payload.subjects.reduce((sum, s) => sum + (s.classes?.length || 0), 0);
        const pageTitle = `Daftar Matkul ${payload.name} (${payload.subjects.length} Matkul)`;
        const ogTitle = `${pageTitle} | KRSlab`;
        const description = `${payload.subjects.length} mata kuliah · ${totalClasses} kelas. Tinggal pilih kelas & susun jadwal KRS tanpa perlu impor tabel lagi.`;
        return {
            title: pageTitle,
            description,
            robots: { index: false, follow: true },
            openGraph: {
                title: ogTitle,
                description,
                type: "website",
                siteName: "KRSlab",
                images: [{ url: "/share-og.png", width: 1200, height: 630, alt: ogTitle }]
            },
            twitter: {
                card: "summary_large_image",
                title: ogTitle,
                description,
                images: ["/share-og.png"]
            }
        };
    }

    if (payload.t === "workspace") {
        const pageTitle = `Transfer Ruang Kerja (${payload.plans.length} Plan)`;
        const ogTitle = `${pageTitle} | KRSlab`;
        const description = `Buka untuk menyalin ruang kerja KRS (${payload.datasources.length} sumber data, ${payload.plans.length} rencana jadwal) ke perangkat ini.`;
        return {
            title: pageTitle,
            description,
            robots: { index: false, follow: true },
            openGraph: {
                title: ogTitle,
                description,
                type: "website",
                siteName: "KRSlab",
                images: [{ url: "/share-og.png", width: 1200, height: 630, alt: ogTitle }]
            },
            twitter: {
                card: "summary_large_image",
                title: ogTitle,
                description,
                images: ["/share-og.png"]
            }
        };
    }

    const totalSks = payload.subjects.reduce((sum, s) => sum + (s.sks || 0), 0);
    const pageTitle = `${payload.name} (${totalSks} SKS)`;
    const ogTitle = `${pageTitle} | KRSlab`;
    const description = `${payload.subjects.length} mata kuliah · Lihat jadwal lengkap atau salin ke ruang kerjamu di KRSlab.`;

    return {
        title: pageTitle,
        description,
        robots: { index: false, follow: true },
        openGraph: {
            title: ogTitle,
            description,
            type: "website",
            siteName: "KRSlab",
            images: [{ url: "/share-og.png", width: 1200, height: 630, alt: ogTitle }]
        },
        twitter: {
            card: "summary_large_image",
            title: ogTitle,
            description,
            images: ["/share-og.png"]
        }
    };
}

export default async function ShortSharePage({ params }: { params: { id: string } }) {
    const record = await loadShareRecord(params.id);
    if (record?.kind === "encrypted") {
        return <ViewClient encryptedEnvelope={record.envelope} />;
    }
    return <ViewClient initialPayload={record?.kind === "plain" ? record.payload : null} />;
}
