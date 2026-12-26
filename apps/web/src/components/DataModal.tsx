"use client";

import { useState, useEffect, useMemo } from "react";
import { useAppStore, Subject } from "@/lib/store";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { parseBimaMasterWithDebug } from "@krs/engine";
import { toast } from "sonner";
import { X, Trash2, Check, Copy, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";

interface DataModalProps {
    isOpen: boolean;
    onClose: () => void;
    editSourceId?: string | null;
}

export function DataModal({ isOpen, onClose, editSourceId }: DataModalProps) {
    const {
        datasources,
        deleteDatasource,
        updateDatasource,
        importDatasourceAndCreatePlan,
        language
    } = useAppStore();

    const isId = language === "id";

    const isEditMode = Boolean(editSourceId);
    const editSource = useMemo(() => datasources.find(d => d.id === editSourceId), [datasources, editSourceId]);
    const editSourceTotalClasses = editSource
        ? editSource.subjects.reduce((sum, s) => sum + s.classes.length, 0)
        : 0;

    const [rawText, setRawText] = useState("");
    const [sourceName, setSourceName] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Sync form state when modal opens or editSource changes
    useEffect(() => {
        if (isOpen) {
            if (editSource) {
                setSourceName(editSource.name);
            } else {
                setSourceName("");
            }
            setRawText("");
            setIsSubmitting(false);
        }
    }, [isOpen, editSource]);

    // Close on Escape key
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        if (isOpen) {
            window.addEventListener("keydown", handleKeyDown);
        }
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, onClose]);

    // Live parsing feedback
    const parseResult = useMemo(() => {
        const trimmed = rawText.trim();
        if (!trimmed) return null;
        try {
            const res = parseBimaMasterWithDebug(trimmed);
            const subjects = res.subjects || [];
            const classCount = subjects.reduce((sum: number, s: Subject) => sum + s.classes.length, 0);
            if (subjects.length === 0) {
                return {
                    ok: false,
                    error: isId
                        ? "Tidak ada baris jadwal yang dikenali. Pastikan tabel berisi matkul dan jadwal."
                        : "No course rows recognized. Ensure table columns or text contain courses and schedules.",
                    subjects: [],
                    classCount: 0
                };
            }
            return { ok: true, subjects, classCount, error: null };
        } catch (err: any) {
            return {
                ok: false,
                error: err?.message || (isId ? "Gagal memproses format tabel" : "Failed to parse table format"),
                subjects: [],
                classCount: 0
            };
        }
    }, [rawText, isId]);

    const handlePaste = async () => {
        try {
            const text = await navigator.clipboard.readText();
            if (text) {
                setRawText(text);
                toast.success(isId ? "Berhasil ditempel dari clipboard!" : "Pasted from clipboard!");
            }
        } catch {
            toast.error(isId ? "Akses clipboard dibatasi. Silakan tempel dengan Ctrl+V." : "Clipboard access restricted. Please paste directly with Ctrl+V.");
        }
    };

    const handleCopyExistingData = async () => {
        if (!editSource) return;
        try {
            const lines = editSource.subjects.flatMap(s =>
                s.classes.flatMap(c =>
                    c.meetings.map(m =>
                        `${s.code}\t${s.name}\t${s.sks}\t${c.className}\t${m.day} ${m.start}-${m.end}\t${m.room}\t${c.lecturers.join(", ")}`
                    )
                )
            );
            await navigator.clipboard.writeText(lines.join("\n"));
            toast.success(isId ? "Data jadwal berhasil disalin ke clipboard!" : "Copied course schedule data to clipboard!");
        } catch {
            toast.error(isId ? "Gagal menyalin ke clipboard" : "Could not copy to clipboard");
        }
    };

    const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
    const handleDeleteSource = () => {
        if (!editSource) return;
        setIsDeleteConfirmOpen(true);
    };

    const confirmDeleteSource = () => {
        if (!editSource) return;
        {
            deleteDatasource(editSource.id);
            toast.success(isId ? "Sumber jadwal dihapus" : "Source deleted");
            setIsDeleteConfirmOpen(false);
            onClose();
        }
    };

    const handleSubmit = () => {
        if (isEditMode) {
            if (!editSource) return;
            setIsSubmitting(true);
            try {
                if (rawText.trim()) {
                    if (!parseResult?.ok || parseResult.subjects.length === 0) {
                        toast.error("Could not parse schedule data", {
                            description: parseResult?.error || "Check the pasted table format."
                        });
                        setIsSubmitting(false);
                        return;
                    }
                    updateDatasource(editSource.id, {
                        name: sourceName.trim() || editSource.name,
                        subjects: parseResult.subjects
                    });
                    toast.success("Schedule source updated!", {
                        description: `Updated with ${parseResult.subjects.length} courses.`
                    });
                } else {
                    // Just updating name
                    updateDatasource(editSource.id, {
                        name: sourceName.trim() || editSource.name
                    });
                    toast.success("Source renamed!");
                }
                setIsSubmitting(false);
                onClose();
            } catch (err: any) {
                setIsSubmitting(false);
                toast.error("Failed to update source", { description: err?.message });
            }
            return;
        }

        // Create Mode
        const text = rawText.trim();
        if (!text) {
            toast.error(isId ? "Tempel data tabel jadwalmu terlebih dahulu" : "Paste your schedule table data first");
            return;
        }

        if (!parseResult?.ok || parseResult.subjects.length === 0) {
            toast.error(isId ? "Format jadwal tidak dapat dibaca" : "Could not parse schedule data", {
                description: parseResult?.error || (isId
                    ? "Pastikan kamu salin tabel jadwal dari BIMA (UPNVY) atau spreadsheet. Portal kampus lain (SIAKAD, SIMASTER, SIAK-NG, dll.) masih eksperimental."
                    : "Make sure you copied a schedule table from BIMA (UPNVY) or a spreadsheet. Other campus portals (SIAKAD, SIMASTER, SIAK-NG, etc.) are still experimental.")
            });
            return;
        }

        setIsSubmitting(true);
        try {
            const { planId } = importDatasourceAndCreatePlan(
                sourceName.trim(),
                parseResult.subjects
            );
            track("source_imported", {
                courses: parseResult.subjects.length,
                sample: sourceName.toLowerCase().includes("sample")
            });

            if (sourceName.toLowerCase().includes("sample")) {
                const sampleSubIds = parseResult.subjects.slice(0, 5).map((s: Subject) => s.subjectId);
                useAppStore.getState().updatePlan(planId, {
                    selectedSubjectIds: sampleSubIds
                });
            }

            toast.success(isId ? "Jadwal Berhasil Diimpor!" : "Schedule Imported!", {
                description: isId
                    ? `Berhasil memuat ${parseResult.subjects.length} mata kuliah.`
                    : `Successfully loaded ${parseResult.subjects.length} courses.`
            });

            setRawText("");
            setSourceName("");
            setIsSubmitting(false);
            onClose();
        } catch (err: any) {
            setIsSubmitting(false);
            toast.error(isId ? "Gagal memproses data" : "Failed to parse data", {
                description: err?.message || (isId ? "Silakan periksa format tabel yang ditempel." : "Please check the pasted format.")
            });
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <ConfirmDialog
                isOpen={isDeleteConfirmOpen}
                eyebrow={isId ? "hapus sumber" : "delete source"}
                title={
                    isId
                        ? `Hapus jadwal "${editSource?.name ?? ""}"?`
                        : `Delete schedule "${editSource?.name ?? ""}"?`
                }
                description={
                    isId
                        ? "Sumber jadwal ini beserta seluruh plan terkait akan dihapus permanen."
                        : "This will permanently remove the schedule source and its associated plans."
                }
                confirmLabel={isId ? "Hapus" : "Delete"}
                cancelLabel={isId ? "Batal" : "Cancel"}
                onConfirm={confirmDeleteSource}
                onCancel={() => setIsDeleteConfirmOpen(false)}
            />
            {/* Backdrop */}
            <div className="absolute inset-0 bg-neutral-900/30 backdrop-blur-sm" onClick={onClose} />

            {/* Modal Card */}
            <div
                id="tour-data-modal"
                className="relative w-full max-w-2xl bg-white dark:bg-[#1c1c1f] border border-[#e6e6e3] dark:border-[#2e2e34] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] z-10 animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-6 pt-5 pb-2 flex items-start justify-between gap-4">
                    <div>
                        <span className="font-doodle text-[15px] font-bold text-[#5b82a6] dark:text-[#7dd3fc] block leading-none mb-1">
                            {isEditMode
                                ? (isId ? "kelola sumber jadwal" : "manage schedule source")
                                : (isId ? "impor tabel jadwal" : "import schedule table")}
                        </span>
                        <h2 className="text-[17px] font-semibold text-[#141413] dark:text-[#f4f4f6] tracking-tight">
                                {isEditMode
                                    ? (isId ? "Edit sumber jadwal" : "Edit schedule source")
                                    : (isId ? "Impor jadwal kuliah" : "Import course schedule")}
                            </h2>
                            <p className="text-[12.5px] text-[#6e6e77] dark:text-[#a1a1aa]">
                                {isEditMode
                                    ? (isId
                                        ? "Ganti nama sumber ini atau tempel teks jadwal terbaru dari portal kampus atau spreadsheet."
                                        : "Rename this source or paste updated schedule text from your campus portal or spreadsheet.")
                                    : (isId
                                        ? "Salin & tempel tabel dari BIMA (UPNVY) atau Excel/CSV. Portal lain (SIAKAD, SiakadCloud, SIMASTER, SIAK-NG, SIX, SIAM) masih eksperimental."
                                        : "Copy & paste from BIMA (UPNVY) or Excel/CSV. Other portals (SIAKAD, SiakadCloud, SIMASTER, SIAK-NG, SIX, SIAM) are experimental.")}
                            </p>
                    </div>

                    <button
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-[#6e6e77] dark:text-[#a1a1aa] hover:text-[#141413] dark:hover:text-[#f4f4f6] hover:bg-neutral-100 dark:hover:bg-white/[0.08] transition-colors shrink-0"
                        title="Close modal"
                        aria-label="Close modal"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="px-6 py-3 overflow-y-auto space-y-4 flex-1 custom-scrollbar">
                    {/* 1. Source Name Input */}
                    <div className="space-y-1.5">
                        <label className="text-[12.5px] font-medium text-[#141413] dark:text-[#f4f4f6]">
                            {isId ? "Nama sumber jadwal" : "Source name"}
                        </label>
                        <input
                            type="text"
                            value={sourceName}
                            onChange={(e) => setSourceName(e.target.value)}
                            placeholder={
                                isEditMode
                                    ? (isId ? "Nama sumber jadwal" : "Source name")
                                    : (isId
                                        ? "contoh: Semester 4 Informatika (opsional, otomatis jika dikosongkan)"
                                        : "e.g. Semester 4 Informatika (optional, auto-named if left blank)")
                            }
                            className="w-full px-3 py-2 rounded-xl bg-[#fafaf9] dark:bg-[#141416] border border-[#e2e2de] dark:border-[#2e2e34] focus:border-[#141413] dark:focus:border-[#f4f4f6] focus:bg-white dark:focus:bg-[#18181b] outline-none text-[13px] text-[#141413] dark:text-[#f4f4f6] placeholder:text-[#a1a1aa] dark:placeholder:text-[#71717a] transition-colors"
                        />
                    </div>

                    {/* 2. Compact 3-Step Doodle Hint (No Nested Grey Boxes!) */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 py-1 select-none">
                        <div className="flex items-center gap-2">
                            <span className="font-doodle text-[18px] font-bold text-[#5b82a6] dark:text-[#7dd3fc] leading-none shrink-0">
                                01
                            </span>
                            <span className="text-[12px] text-[#6e6e77] dark:text-[#a1a1aa] leading-tight">
                                {isId ? (
                                    <>Buka portal kampus (<strong className="text-[#141413] dark:text-[#f4f4f6] font-medium">Jadwal Kuliah / Dosen / KRS</strong>) atau spreadsheet</>
                                ) : (
                                    <>Open campus portal (<strong className="text-[#141413] dark:text-[#f4f4f6] font-medium">Jadwal Kuliah / Dosen / KRS</strong>) or spreadsheet</>
                                )}
                            </span>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="font-doodle text-[18px] font-bold text-[#5b82a6] dark:text-[#7dd3fc] leading-none shrink-0">
                                02
                            </span>
                            <span className="text-[12px] text-[#6e6e77] dark:text-[#a1a1aa] leading-tight">
                                {isId ? (
                                    <>Sorot semua baris tabel (<kbd className="font-mono text-[10px] bg-[#f3f3f0] dark:bg-[#27272a] border border-[#e2e2de] dark:border-[#3f3f46] text-[#141413] dark:text-[#f4f4f6] px-1 py-0.5 rounded">Ctrl+C</kbd>)</>
                                ) : (
                                    <>Highlight all table rows (<kbd className="font-mono text-[10px] bg-[#f3f3f0] dark:bg-[#27272a] border border-[#e2e2de] dark:border-[#3f3f46] text-[#141413] dark:text-[#f4f4f6] px-1 py-0.5 rounded">Ctrl+C</kbd>)</>
                                )}
                            </span>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="font-doodle text-[18px] font-bold text-[#5b82a6] dark:text-[#7dd3fc] leading-none shrink-0">
                                03
                            </span>
                            <span className="text-[12px] text-[#6e6e77] dark:text-[#a1a1aa] leading-tight">
                                {isId
                                    ? "Tempel di bawah ini lalu klik Impor jadwal"
                                    : "Paste below and click Import schedule"}
                            </span>
                        </div>
                    </div>

                    {/* Paste-freshness warning */}
                    <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 text-amber-900 dark:text-amber-200 text-[12px] px-3 py-2 rounded-xl flex items-start gap-2 leading-snug">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <span>
                            {isId
                                ? "Pastikan jadwal di portal kampus (BIMA / SIMASTER / SIAKAD) udah paling update sebelum disalin — KRSlab cuma ngambil data dari hasil paste, gak sinkron otomatis."
                                : "Make sure the schedule on your campus portal (BIMA / SIMASTER / SIAKAD) is up to date before copying — KRSlab only reads what you paste and doesn't auto-sync."}
                        </span>
                    </div>

                    {/* 3. Raw Table Textarea + Live Feedback */}
                    <div id="tour-bima-paste-area" className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="font-doodle text-[17px] font-bold text-[#5b82a6] dark:text-[#7dd3fc] select-none">
                                {isId ? "data tabel jadwal" : "schedule table data"}
                            </span>

                            <div className="flex items-center gap-2">
                                {isEditMode && editSource && (
                                    <button
                                        type="button"
                                        onClick={handleCopyExistingData}
                                        className="text-[12px] font-medium text-[#6e6e77] dark:text-[#a1a1aa] hover:text-[#141413] dark:hover:text-[#f4f4f6] flex items-center gap-1 transition-colors"
                                        title={isId ? "Salin jadwal yang ada ke clipboard" : "Copy existing courses to clipboard"}
                                    >
                                        <Copy className="w-3.5 h-3.5" />
                                        <span>{isId ? "Salin data" : "Copy data"}</span>
                                    </button>
                                )}

                                {rawText && (
                                    <button
                                        type="button"
                                        onClick={() => setRawText("")}
                                        className="text-[12px] font-medium text-[#a1a1aa] hover:text-[#141413] dark:hover:text-[#f4f4f6] transition-colors"
                                    >
                                        {isId ? "Hapus teks" : "Clear"}
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={handlePaste}
                                    className="text-[12px] font-medium text-[#5b82a6] dark:text-[#7dd3fc] hover:underline"
                                >
                                    <span>{isId ? "Tempel dari clipboard" : "Paste from clipboard"}</span>
                                </button>
                            </div>
                        </div>

                        {/* Summary pill in Edit Mode when rawText is empty */}
                        {isEditMode && editSource && !rawText.trim() && (
                            <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-[#141416] border border-[#e6e6e3] dark:border-[#2e2e34] text-[12px] text-[#6e6e77] dark:text-[#a1a1aa] flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#5b82a6] dark:bg-[#7dd3fc] shrink-0" />
                                <span>
                                    {isId ? (
                                        <>Saat ini berisi <strong className="text-[#141413] dark:text-[#f4f4f6]">{editSource.subjects.length} matkul</strong> ({editSourceTotalClasses} kelas), tempel teks jadwal baru hanya jika ingin menggantinya.</>
                                    ) : (
                                        <>Currently holds <strong className="text-[#141413] dark:text-[#f4f4f6]">{editSource.subjects.length} courses</strong> ({editSourceTotalClasses} classes), paste new schedule text below only if you want to replace the courses.</>
                                    )}
                                </span>
                            </div>
                        )}

                        <textarea
                            value={rawText}
                            onChange={(e) => setRawText(e.target.value)}
                            placeholder={
                                isId
                                    ? "Tempel teks tabel jadwal di sini (Ctrl + V)...\nContoh: Kode | Mata Kuliah | SKS | Kelas | Hari Jam | Ruang\nTeruji di BIMA (UPNVY) & Excel/CSV/TSV · portal lain (SIAKAD, SIMASTER, SIAK-NG, SIX, SIAM) eksperimental"
                                    : "Paste copied schedule table text here (Ctrl + V)...\ne.g. Code | Course Name | Credits | Class | Day Time | Room\nTested on BIMA (UPNVY) & Excel/CSV/TSV · other portals (SIAKAD, SIMASTER, SIAK-NG, SIX, SIAM) experimental"
                            }
                            rows={rawText ? 5 : 4}
                            className="w-full p-3 rounded-xl bg-[#fafaf9] dark:bg-[#141416] border border-[#e2e2de] dark:border-[#2e2e34] focus:border-[#141413] dark:focus:border-[#f4f4f6] focus:bg-white dark:focus:bg-[#18181b] outline-none font-mono text-[11.5px] text-[#141413] dark:text-[#f4f4f6] placeholder:text-[#a1a1aa] dark:placeholder:text-[#71717a] transition-colors leading-relaxed"
                        />

                        {/* Live Parser Feedback */}
                        {parseResult && (
                            <div
                                className={cn(
                                    "px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-2 animate-in fade-in duration-150",
                                    parseResult.ok
                                        ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60"
                                        : "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60"
                                )}
                            >
                                {parseResult.ok ? (
                                    <>
                                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                        <span>✓ {isId ? `Terdeteksi ${parseResult.subjects.length} matkul (${parseResult.classCount} kelas)` : `Detected ${parseResult.subjects.length} courses (${parseResult.classCount} classes)`}</span>
                                    </>
                                ) : (
                                    <div className="flex items-center justify-between gap-2 w-full">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                            <span>{parseResult.error}</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const sample = rawText.trim().split("\n").slice(0, 25).join("\n");
                                                const title = encodeURIComponent(`[Parser] Format jadwal kampus belum terbaca`);
                                                const body = encodeURIComponent(
                                                    `Nama kampus / portal (mis. SiakadCloud, SIAM, SIMASTER):\n\n(Hapus nama, NIM, atau data pribadi sebelum mengirim issue publik ini.)\n\nContoh potongan tabel (25 baris pertama):\n\`\`\`\n${sample}\n\`\`\``
                                                );
                                                window.open(
                                                    `https://github.com/glacerous/krslab/issues/new?title=${title}&body=${body}`,
                                                    "_blank",
                                                    "noopener,noreferrer"
                                                );
                                            }}
                                            className="shrink-0 px-2 py-0.5 rounded bg-amber-200/70 dark:bg-amber-500/20 hover:bg-amber-200 dark:hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 text-[11px] font-semibold transition-colors cursor-pointer"
                                        >
                                            {isId ? "Laporkan format" : "Report format"}
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {/* Footer */}
                <div className="px-6 pt-2 pb-5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                        {isEditMode ? (
                            <button
                                type="button"
                                onClick={handleDeleteSource}
                                className="text-[12.5px] font-medium text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:underline flex items-center gap-1 transition-colors"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{isId ? "Hapus sumber" : "Delete source"}</span>
                            </button>
                        ) : null}
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="btn-tactile-light px-3.5 py-1.5 rounded-lg text-[13px] font-medium text-[#6e6e77] dark:text-[#a1a1aa] hover:text-[#141413] dark:hover:text-[#f4f4f6] transition-colors"
                        >
                            {isId ? "Batal" : "Cancel"}
                        </button>

                        <button
                            type="button"
                            onClick={handleSubmit}
                            disabled={isSubmitting || (!isEditMode && (!rawText.trim() || !parseResult?.ok))}
                            className={cn(
                                "btn-tactile-dark px-4 py-1.5 rounded-lg text-[13px] font-medium text-white transition-all flex items-center gap-1.5 select-none",
                                (isSubmitting || (!isEditMode && (!rawText.trim() || !parseResult?.ok))) &&
                                    "opacity-50 cursor-not-allowed"
                            )}
                        >
                            <span>
                                {isSubmitting
                                    ? (isId ? "Menyimpan..." : "Saving...")
                                    : isEditMode
                                        ? (isId ? "Simpan perubahan" : "Save changes")
                                        : (isId ? "Impor jadwal" : "Import schedule")}
                            </span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
