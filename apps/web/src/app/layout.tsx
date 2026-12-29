import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import "./globals.css";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/ThemeProvider";
// @ts-ignore
import { Analytics } from "@vercel/analytics/react";
import Script from "next/script";
import { SITE_URL, SITE_NAME } from "@/lib/site";

const inter = localFont({
    src: "./fonts/inter-latin.woff2",
    weight: "400 600",
    style: "normal",
    variable: "--font-sans",
    display: "swap",
});

const gaegu = localFont({
    src: [
        { path: "./fonts/gaegu-latin-400.woff2", weight: "400", style: "normal" },
        { path: "./fonts/gaegu-latin-700.woff2", weight: "700", style: "normal" },
    ],
    variable: "--font-doodle",
    display: "swap",
});

const spaceMono = localFont({
    src: [
        { path: "./fonts/space-mono-latin-400.woff2", weight: "400", style: "normal" },
        { path: "./fonts/space-mono-latin-700.woff2", weight: "700", style: "normal" },
    ],
    variable: "--font-mono",
    display: "swap",
});

export const metadata: Metadata = {
    title: {
        default: "KRSlab — Atur jadwal kuliah biar gak bentrok",
        template: "%s | KRSlab"
    },
    description: "Tempel tabel dari portal kampus, geser kelas langsung di grid, cari yang gak bentrok. Gratis, tanpa akun.",
    applicationName: SITE_NAME,
    keywords: [
        "KRSlab", "susun jadwal kuliah", "simulasi krs", "war krs", "KRS", "IRS", "FRS",
        "jadwal kuliah gak bentrok", "SIAKAD", "SiakadCloud", "SIMASTER", "SIAK-NG", "SIX", "SIAM", "BIMA"
    ],
    authors: [{ name: "Azzaky Raihan", url: "https://github.com/glacerous" }],
    creator: "Azzaky Raihan",
    publisher: SITE_NAME,
    category: "education",
    metadataBase: new URL(SITE_URL),
    alternates: {
        canonical: "/",
        languages: {
            "id-ID": "/",
            "en-US": "/",
        },
    },
    icons: {
        icon: [
            { url: "/favicon.ico?v=2", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
            { url: "/icon.svg?v=2", type: "image/svg+xml" },
            { url: "/icon-48.png?v=2", sizes: "48x48", type: "image/png" },
            { url: "/icon-96.png?v=2", sizes: "96x96", type: "image/png" },
            { url: "/icon-192.png?v=2", sizes: "192x192", type: "image/png" },
            { url: "/icon-512.png?v=2", sizes: "512x512", type: "image/png" },
        ],
        shortcut: "/favicon.ico?v=2",
        apple: "/apple-touch-icon.png?v=2",
    },
    openGraph: {
        type: "website",
        locale: "id_ID",
        alternateLocale: ["en_US"],
        url: `${SITE_URL}/`,
        title: "KRSlab — Atur jadwal kuliah biar gak bentrok",
        description: "Tempel tabel dari portal kampus, geser kelas langsung di grid, cari yang gak bentrok. Gratis, tanpa akun.",
        siteName: SITE_NAME,
        images: [
            {
                url: "/share-og.png",
                width: 1200,
                height: 630,
                alt: "KRSlab",
            }
        ]
    },
    twitter: {
        card: "summary_large_image",
        title: "KRSlab — Atur jadwal kuliah biar gak bentrok",
        description: "Tempel tabel dari portal kampus, geser kelas langsung di grid, cari yang gak bentrok. Gratis, tanpa akun.",
        images: ["/share-og.png"],
        creator: "@thefuturehold",
    },
    robots: {
        index: true,
        follow: true,
        googleBot: {
            index: true,
            follow: true,
            'max-video-preview': -1,
            'max-image-preview': 'large',
            'max-snippet': -1,
        },
    },
};

const JSON_LD = {
    "@context": "https://schema.org",
    "@graph": [
        {
            "@type": "WebSite",
            "name": SITE_NAME,
            "alternateName": ["KRS Lab"],
            "url": `${SITE_URL}/`,
            "inLanguage": ["id", "en"],
        },
        {
            "@type": "SoftwareApplication",
            "name": SITE_NAME,
            "url": `${SITE_URL}/`,
            "applicationCategory": "EducationalApplication",
            "operatingSystem": "Web",
            "inLanguage": ["id", "en"],
            "isAccessibleForFree": true,
            "offers": {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "IDR",
            },
            "description": "Tempel tabel dari portal kampus, geser kelas langsung di grid, cari yang gak bentrok. Gratis, tanpa akun.",
            "featureList": [
                "Deteksi bentrok otomatis",
                "Acak kombinasi jadwal yang gak bentrok",
                "Filter hari libur, jam kuliah, dan jeda kelas",
                "Impor tabel dari BIMA (UPNVY), Excel/CSV, dan portal kampus lain (eksperimental)",
                "Bagikan link jadwal & daftar matkul",
                "Ekspor PNG, kalender (.ics), dan daftar kode KRS",
            ],
        },
    ],
};

import { AppLayout } from "@/components/AppLayout";

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="id" suppressHydrationWarning className={`${inter.variable} ${gaegu.variable} ${spaceMono.variable}`}>
            <body className="font-sans bg-[#f9f9f8] text-[#141413] antialiased selection:bg-amber-100 selection:text-[#141413]">
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
                />
                <ThemeProvider
                    attribute="class"
                    defaultTheme="light"
                    enableSystem={false}
                    disableTransitionOnChange
                >
                    <AppLayout>
                        {children}
                    </AppLayout>
                    <Toaster position="bottom-right" mobileOffset={{ bottom: 84 }} richColors closeButton visibleToasts={2} />
                </ThemeProvider>
                <Analytics />
                {process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID && (
                    <Script
                        defer
                        src="https://cloud.umami.is/script.js"
                        data-website-id={process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID}
                    />
                )}
            </body>
        </html>
    );
}
