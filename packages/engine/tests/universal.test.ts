import { describe, it, expect } from "vitest";
import { parseBimaMasterWithDebug } from "../src/index";

describe("Universal Format Parser", () => {
    it("parses CSV with English day names and dot times", () => {
        const csvTable = `Code,Course,Section,Credits,Day,Time,Room,Lecturer
CS101,Computer Programming,A,3,Monday,07.30 - 10.00,Lab 1,Dr. Alice
CS102,Data Structures,B,4,Tuesday,10.00 s/d 12.30 WIB,Room 302,Prof. Bob
CS103,Computer Networks,C,3,Wednesday,13.00 to 15.30,Room 201,Charlie M.Kom`;

        const res = parseBimaMasterWithDebug(csvTable);
        expect(res.subjects.length).toBe(3);
        expect(res.subjects[0].classes[0].meetings[0].day).toBe("Senin");
        expect(res.subjects[0].classes[0].meetings[0].start).toBe("07:30");
        expect(res.subjects[0].classes[0].meetings[0].end).toBe("10:00");
    });

    it("parses TSV with separate Day & Time columns", () => {
        const separateDayTime = `Kode\tMata Kuliah\tSKS\tKelas\tHari\tJam\tRuangan\tDosen
IF201\tBasis Data Lanjut\t3\tIF-A\tSenin\t08:00 - 10:30\tLab Komputer 3\tIr. Joko
IF202\tKecerdasan Buatan\t3\tIF-B\tRabu\t10:30 - 13:00\tR.301\tDr. Sri`;

        const res = parseBimaMasterWithDebug(separateDayTime);
        expect(res.subjects.length).toBe(2);
        expect(res.subjects[0].classes[0].meetings[0].day).toBe("Senin");
        expect(res.subjects[0].classes[0].meetings[0].start).toBe("08:00");
    });

    it("parses SIAKAD semicolon format with dot times", () => {
        const siakadFormat = `124210001;Algoritma Pemrograman;IF-A;3;Senin 07.30-10.00;Lab 1;Budi S.T.
124210002;Sistem Operasi;IF-B;3;Kamis 08.00 s/d 10.30 WIB;Lab 2;Eko M.Kom`;

        const res = parseBimaMasterWithDebug(siakadFormat);
        expect(res.subjects.length).toBe(2);
        expect(res.subjects[0].classes[0].meetings[0].start).toBe("07:30");
        expect(res.subjects[0].classes[0].meetings[0].end).toBe("10:00");
    });

    it("parses Markdown tables", () => {
        const markdownTable = `| Kode | Mata Kuliah | SKS | Kelas | Jadwal | Ruang |
|---|---|---|---|---|---|
| TIF101 | Pemrograman Web | 3 | RA | Jumat 07:30-10:00 | D-101 |
| TIF102 | Grafika Komputer | 3 | RB | Sabtu 09:00-11:30 | D-102 |`;

        const res = parseBimaMasterWithDebug(markdownTable);
        expect(res.subjects.length).toBe(2);
        expect(res.subjects[0].classes[0].meetings[0].day).toBe("Jumat");
    });

    it("parses UGM Simaster multi-line TSV copy-paste with embedded class, room, multi-lecturers, and TBA rows", () => {
        const ugmSimaster = [
            "No\tKode\tMata Kuliah\tSKS\tKe\tPengajar\tJadwal Kuliah",
            "1\tSVPL261305\tMetode dan Model Pengembangan Perangkat Lunak",
            "Kelas: PL3AA\t2\t1\tDivi Galih Prasetyo Putri, S.Kom., M.Kom., Ph.D.\tKamis, 09:15-10:55 Ruang R. KULIAH CU 208",
            "6\tSVPL261306\tPraktikum Desain Perangkat Lunak",
            "Kelas: PL3A2\t2\t1\tDivi Galih Prasetyo Putri, S.Kom., M.Kom., Ph.D.\tSenin, 12:15-15:55 Ruang HU.107 Laboratorium RPL 2",
            "9\tSVPL261309\tProyek Aplikasi Dasar",
            "Kelas: PL3A2\t4\t1\tDinar Nugroho Pratomo, S.Kom., M.IM., M.Cs.",
            "Ahmad Iwan Fadli, S.Kom., M.Eng.\tJumat, 15:00-16:40 Ruang R. KULIAH CU 205",
            "11\tUNKU260012\tHumaniora Digital",
            "Kelas: TRPL\t2\t1\t\t",
        ].join("\n");

        const res = parseBimaMasterWithDebug(ugmSimaster);
        expect(res.subjects.length).toBe(4);

        const s1 = res.subjects.find((s) => s.code === "SVPL261305")!;
        expect(s1.name).toBe("Metode dan Model Pengembangan Perangkat Lunak");
        expect(s1.sks).toBe(2);
        expect(s1.classes[0].className).toBe("PL3AA");
        expect(s1.classes[0].meetings[0]).toEqual({
            day: "Kamis",
            start: "09:15",
            end: "10:55",
            room: "R. KULIAH CU 208",
        });

        const s6 = res.subjects.find((s) => s.code === "SVPL261306")!;
        expect(s6.classes[0].meetings[0].room).toBe("HU.107 Laboratorium RPL 2");

        const s9 = res.subjects.find((s) => s.code === "SVPL261309")!;
        expect(s9.sks).toBe(4);
        expect(s9.classes[0].lecturers).toEqual([
            "Dinar Nugroho Pratomo, S.Kom., M.IM., M.Cs.",
            "Ahmad Iwan Fadli, S.Kom., M.Eng.",
        ]);

        const s11 = res.subjects.find((s) => s.code === "UNKU260012")!;
        expect(s11.name).toBe("Humaniora Digital");
        expect(s11.classes[0].className).toBe("TRPL");
        expect(s11.classes[0].meetings).toEqual([]);
    });

    it("parses multi-meeting cells, shared days, en-dash times, and embedded codes", () => {
        const table = [
            "Mata Kuliah\tSKS\tJadwal",
            "[IF2110] Algoritma dan Struktur Data (Kelas A)\t4\tSenin 08:00 – 10:00 (R.101); Rabu 10:00-12:00 (Lab 2)",
            "IF2111 - Sistem Basis Data\t3\tSelasa & Kamis 13.00-14.40 @ G.201",
        ].join("\n");

        const res = parseBimaMasterWithDebug(table);
        expect(res.subjects.length).toBe(2);

        const if2110 = res.subjects[0];
        expect(if2110.code).toBe("IF2110");
        expect(if2110.name).toBe("Algoritma dan Struktur Data");
        expect(if2110.classes[0].className).toBe("A");
        expect(if2110.classes[0].meetings).toEqual([
            { day: "Senin", start: "08:00", end: "10:00", room: "R.101" },
            { day: "Rabu", start: "10:00", end: "12:00", room: "Lab 2" },
        ]);

        const if2111 = res.subjects[1];
        expect(if2111.code).toBe("IF2111");
        expect(if2111.classes[0].meetings).toEqual([
            { day: "Selasa", start: "13:00", end: "14:40", room: "G.201" },
            { day: "Kamis", start: "13:00", end: "14:40", room: "G.201" },
        ]);
    });

    it("parses headerless tables with leading No column and war-KRS multi-class rows", () => {
        const headerless = [
            "1\tCS301\tMachine Learning\t3\tA\tSenin 07:30-10:00\tR.201",
            "2\tCS301\tMachine Learning\t3\tB\tSelasa 07:30-10:00\tR.202",
        ].join("\n");

        const res = parseBimaMasterWithDebug(headerless);
        expect(res.subjects.length).toBe(1);
        expect(res.subjects[0].sks).toBe(3);
        expect(res.subjects[0].classes.map((c) => c.className)).toEqual(["A", "B"]);
    });

    it("parses raw HTML table markup", () => {
        const html = `<table>
          <tr><th>Kode</th><th>Mata Kuliah</th><th>SKS</th><th>Kelas</th><th>Jadwal Kuliah</th></tr>
          <tr><td>MK101</td><td>Kalkulus<br>Kelas: A</td><td>3</td><td>A</td><td>Senin, 08:00-10:30 Ruang R. 101</td></tr>
        </table>`;

        const res = parseBimaMasterWithDebug(html);
        expect(res.subjects.length).toBe(1);
        expect(res.subjects[0].name).toBe("Kalkulus");
        expect(res.subjects[0].classes[0].meetings[0]).toEqual({
            day: "Senin",
            start: "08:00",
            end: "10:30",
            room: "R. 101",
        });
    });

    it("parses SIAK NG UI (combined code+name, multi-line Hari/Jam/Ruang) and UB/UNDIP/ITS (Jam session + Waktu)", () => {
        const siakNgUi = [
            "No\tMata Kuliah / Nama MK\tSKS\tKelas\tRuang\tHari\tJam",
            "1\tCSGE602040 Pemrograman Lanjut\t4\t01\tLab Komputer A",
            "R. 2301\tSenin",
            "Rabu\t08.00 - 10.00",
            "10.00 - 12.00",
        ].join("\n");

        const resUi = parseBimaMasterWithDebug(siakNgUi);
        expect(resUi.subjects.length).toBe(1);
        expect(resUi.subjects[0].code).toBe("CSGE602040");
        expect(resUi.subjects[0].name).toBe("Pemrograman Lanjut");
        expect(resUi.subjects[0].classes[0].className).toBe("01");
        expect(resUi.subjects[0].classes[0].meetings).toEqual([
            { day: "Senin", start: "08:00", end: "10:00", room: "Lab Komputer A" },
            { day: "Rabu", start: "10:00", end: "12:00", room: "R. 2301" },
        ]);

        const ubUndipIts = [
            "No\tHari\tWaktu\tJam\tKode MK\tNama Mata Kuliah\tSKS\tRuang / Gedung\tKelas / Paralel\tDosen",
            "1\tSenin\t07.00 - 08.40\t1-2\tIF184101\tStruktur Data\t3\tLab Kom 1\tA\tTim Dosen",
        ].join("\n");

        const resUb = parseBimaMasterWithDebug(ubUndipIts);
        expect(resUb.subjects.length).toBe(1);
        expect(resUb.subjects[0].code).toBe("IF184101");
        expect(resUb.subjects[0].classes[0].meetings[0]).toEqual({
            day: "Senin",
            start: "07:00",
            end: "08:40",
            room: "Lab Kom 1",
        });
    });

    it("parses Sevima SiakadCloud (Smt + SKS + combined Hari, Waktu & Ruang)", () => {
        const siakadCloud = [
            "No\tKode\tNama Mata Kuliah\tKelas\tSmt\tSKS\tHari, Waktu & Ruang\tDosen Pengajar\tKuota",
            "1\tTI101\tAlgoritma & Pemrograman\tA\t1\t3\tSenin, 08:00 s.d. 10:30 @ R.301\tDr. Andi, M.Kom\t35/40",
            "2\tTI102\tBasis Data\tB\t3\t3\tRabu, 13:00 s.d. 15:30 @ Lab 2\tBudi Santoso, M.T\t40/40",
        ].join("\n");

        const res = parseBimaMasterWithDebug(siakadCloud);
        expect(res.subjects.length).toBe(2);
        expect(res.subjects[0].sks).toBe(3);
        expect(res.subjects[0].classes[0].meetings[0]).toEqual({
            day: "Senin",
            start: "08:00",
            end: "10:30",
            room: "R.301",
        });
        expect(res.subjects[0].classes[0].lecturers).toEqual(["Dr. Andi, M.Kom"]);
    });

    it("parses iGracias Telkom & eCampuz (separate Jam Mulai / Jam Selesai columns + :00 seconds)", () => {
        const igracias = [
            "Kode MK\tNama Mata Kuliah\tKelas\tSKS\tHari\tJam Mulai\tJam Selesai\tRuangan\tDosen",
            "CII2B4\tStruktur Data\tIF-46-01\t4\tSenin\t06:30:00\t08:30:00\tKU3.01.02\tAND",
            "CII2B4\tStruktur Data\tIF-46-02\t4\tSelasa\t08:30:00\t10:30:00\tKU3.01.05\tBUD",
        ].join("\n");

        const resIg = parseBimaMasterWithDebug(igracias);
        expect(resIg.subjects.length).toBe(1);
        expect(resIg.subjects[0].sks).toBe(4);
        expect(resIg.subjects[0].classes.length).toBe(2);
        expect(resIg.subjects[0].classes[0].meetings[0]).toEqual({
            day: "Senin",
            start: "06:30",
            end: "08:30",
            room: "KU3.01.02",
        });

        const ecampuz = [
            "No\tKode\tMata Kuliah\tKls\tSKS\tHari\tJam Mulai\tJam Selesai\tRuang",
            "1\tMKK101\tKalkulus I\tA\t3\tKamis\t07:30\t10:00\tG.201",
        ].join("\n");

        const resEc = parseBimaMasterWithDebug(ecampuz);
        expect(resEc.subjects.length).toBe(1);
        expect(resEc.subjects[0].classes[0].meetings[0]).toEqual({
            day: "Kamis",
            start: "07:30",
            end: "10:00",
            room: "G.201",
        });
    });

    it("parses SIAK-NG UI grouped format and BINUS (Course Title + SCU)", () => {
        const siakGrouped = [
            "CSCM602023 - Pemrograman Berbasis Platform (4 SKS)",
            "No\tNama Kelas\tBahasa\tKapasitas\tWaktu\tRuang\tPengajar",
            "1\tPBP - A\tIndonesia\t60\tSenin, 08.00-09.40\t2301\tDr. Eko",
            "2\tPBP - B\tIndonesia\t60\tSelasa, 10.00-11.40\t2302\tDr. Sari",
        ].join("\n");

        const resUi = parseBimaMasterWithDebug(siakGrouped);
        expect(resUi.subjects.length).toBe(1);
        expect(resUi.subjects[0].code).toBe("CSCM602023");
        expect(resUi.subjects[0].name).toBe("Pemrograman Berbasis Platform");
        expect(resUi.subjects[0].sks).toBe(4);
        expect(resUi.subjects[0].classes.map((c) => c.className)).toEqual(["PBP - A", "PBP - B"]);

        const binus = [
            "Course Code\tCourse Title\tClass\tSCU\tDay\tTime\tRoom",
            "COMP6047\tAlgorithm and Programming\tLA01\t4\tMon\t07:20 - 09:00\t521",
        ].join("\n");

        const resBinus = parseBimaMasterWithDebug(binus);
        expect(resBinus.subjects.length).toBe(1);
        expect(resBinus.subjects[0].name).toBe("Algorithm and Programming");
        expect(resBinus.subjects[0].sks).toBe(4);
        expect(resBinus.subjects[0].classes[0].meetings[0].day).toBe("Senin");
    });
});
