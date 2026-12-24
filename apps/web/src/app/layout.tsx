import type { Metadata } from "next";
import { Inter, Gaegu, Space_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/ThemeProvider";
// @ts-ignore
import { Analytics } from "@vercel/analytics/react";
import Script from "next/script";
import { SITE_URL, SITE_NAME } from "@/lib/site";

const inter = Inter({
    subsets: ["latin"],
    weight: ["400", "500", "600"],
    variable: "--font-sans",
});

const gaegu = Gaegu({
    subsets: ["latin"],
    weight: ["400", "700"],
    variable: "--font-doodle",
});

const spaceMono = Space_Mono({
    subsets: ["latin"],
    weight: ["400", "700"],
    variable: "--font-mono",
});

export const metadata: Metadata = {
    title: {
        default: "KRSlab - Susun Jadwal Kuliah & KRS Anti-Bentrok Gratis",
        template: "%s | KRSlab"
    },
    description: "Aplikasi susun jadwal kuliah (KRS, IRS, FRS) anti-bentrok gratis untuk mahasiswa Indonesia. Tempel tabel dari SiakadCloud, SIMASTER UGM, SIAK-NG UI, SIX ITB, SIAM UB, MyITS, iGracias, eCampuz, BIMA, atau Excel untuk acak kombinasi tanpa bentrok dalam 1 klik.",
    applicationName: SITE_NAME,
    keywords: [
        "KRSlab", "susun jadwal kuliah", "simulasi krs", "aplikasi krs", "jadwal kuliah anti bentrok",
        "war krs", "KRS", "IRS", "FRS", "Kartu Rencana Studi", "krs planner indonesia",
        "susun jadwal otomatis", "class conflict resolver", "academic schedule planner",
        "SiakadCloud", "SIAKAD", "SIMASTER UGM", "SIAK-NG UI", "SIX ITB", "SIAM UB",
        "MyITS", "iGracias Telkom", "eCampuz", "BIMA UPNYK", "BINUS", "jadwal kuliah mahasiswa"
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
            { url: "/icon.svg", type: "image/svg+xml" },
            { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
            { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
        apple: "/apple-touch-icon.png",
    },
    openGraph: {
        type: "website",
        locale: "id_ID",
        alternateLocale: ["en_US"],
        url: SITE_URL,
        title: "KRSlab - Susun Jadwal Kuliah & KRS Anti-Bentrok Gratis",
        description: "Susun jadwal kuliah (KRS, IRS, FRS) tanpa bentrok dalam hitungan detik. Mendukung SiakadCloud, SIMASTER, SIAK-NG, SIX, SIAM, MyITS, iGracias, eCampuz, BIMA, dan Excel.",
        siteName: SITE_NAME,
        images: [
            {
                url: "/share-og.png",
                width: 1200,
                height: 630,
                alt: "KRSlab - Susun Jadwal Kuliah & KRS Anti-Bentrok",
            }
        ]
    },
    twitter: {
        card: "summary_large_image",
        title: "KRSlab - Susun Jadwal Kuliah & KRS Anti-Bentrok Gratis",
        description: "Susun jadwal kuliah (KRS, IRS, FRS) tanpa bentrok dalam hitungan detik. Gratis & tanpa akun.",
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
            "alternateName": ["KRS Lab", "KRSlab Planner"],
            "url": SITE_URL,
            "inLanguage": ["id", "en"],
        },
        {
            "@type": "SoftwareApplication",
            "name": SITE_NAME,
            "url": SITE_URL,
            "applicationCategory": "EducationalApplication",
            "operatingSystem": "Web",
            "inLanguage": ["id", "en"],
            "isAccessibleForFree": true,
            "offers": {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "IDR",
            },
            "description": "Perencana jadwal kuliah dan simulasi KRS/IRS/FRS anti-bentrok gratis untuk mahasiswa Indonesia. Mendukung impor tabel SiakadCloud, SIMASTER, SIAK-NG, SIX, SIAM, MyITS, iGracias, eCampuz, BIMA, dan Excel.",
            "featureList": [
                "Deteksi bentrok jadwal kuliah otomatis",
                "Auto-schedule & acak kombinasi bebas bentrok",
                "Filter hari libur, jam kuliah, maks hari kampus, dan jeda kelas",
                "Impor tabel dari berbagai portal SIAKAD kampus & Excel/CSV",
                "Bagikan link jadwal & daftar matkul seprodi",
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
