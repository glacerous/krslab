import { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "KRSlab - Susun Jadwal Kuliah & KRS Anti-Bentrok",
        short_name: "KRSlab",
        description: "Susun jadwal kuliah (KRS, IRS, FRS) anti-bentrok otomatis untuk mahasiswa Indonesia. Gratis tanpa akun.",
        start_url: "/",
        display: "standalone",
        lang: "id",
        categories: ["education", "productivity", "utilities"],
        background_color: "#f9f9f8",
        theme_color: "#141413",
        icons: [
            {
                src: "/icon.svg",
                sizes: "any",
                type: "image/svg+xml",
            },
            {
                src: "/icon-192.png",
                sizes: "192x192",
                type: "image/png",
            },
            {
                src: "/icon-512.png",
                sizes: "512x512",
                type: "image/png",
            },
        ],
    };
}
