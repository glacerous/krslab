import { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "KRSlab — Atur jadwal kuliah biar gak bentrok",
        short_name: "KRSlab",
        description: "Tempel tabel dari portal kampus, geser kelas langsung di grid, cari yang gak bentrok. Gratis, tanpa akun.",
        start_url: "/",
        display: "standalone",
        lang: "id",
        categories: ["education", "productivity", "utilities"],
        background_color: "#f9f9f8",
        theme_color: "#141413",
        icons: [
            {
                src: "/icon.svg?v=2",
                sizes: "any",
                type: "image/svg+xml",
            },
            {
                src: "/icon-48.png?v=2",
                sizes: "48x48",
                type: "image/png",
            },
            {
                src: "/icon-96.png?v=2",
                sizes: "96x96",
                type: "image/png",
            },
            {
                src: "/icon-192.png?v=2",
                sizes: "192x192",
                type: "image/png",
            },
            {
                src: "/icon-512.png?v=2",
                sizes: "512x512",
                type: "image/png",
            },
        ],
    };
}
