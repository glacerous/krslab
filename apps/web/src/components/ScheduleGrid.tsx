"use client";

import { useState, useEffect, useMemo, useRef, useCallback, memo } from "react";
import { createPortal } from "react-dom";
import {
    AlertTriangle,
    Lock,
    Trash2,
    Unlock
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Meeting, Subject, useAppStore } from "@/lib/store";
import { toast } from "sonner";
import { getSubjectColor } from "@/lib/colors";
import { checkClassConflict } from "@krs/engine";
import { formatDay, Language } from "@/lib/i18n";

const DAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const DEFAULT_START_HOUR = 7;
const DEFAULT_END_HOUR = 20;
const TOP_OFFSET = 12;

type TimeSlot = { h: number; m: number; isMajor: boolean };

function parseTimeToMinutes(timeStr: string): number | null {
    const [h, m] = timeStr.split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
}

const DayHeaders = memo(function DayHeaders({ compact, language, days }: { compact: boolean; language: Language; days: string[] }) {
    return (
        <div className="flex bg-[#fafaf9] dark:bg-[#141418] shrink-0 z-20 border-b border-[#e6e6e3] dark:border-[#1e1e24] sticky top-0">
            <div
                className={cn(
                    "w-14 border-r border-[#e6e6e3] dark:border-[#1e1e24] flex items-center justify-center p-2 bg-neutral-50/60 dark:bg-[#141418] sticky left-0 z-[60]",
                    compact && "w-12"
                )}
            >
                <span className="font-doodle font-bold text-[17px] text-[#6e6e77] dark:text-[#a1a1aa] leading-none">
                    time
                </span>
            </div>
            {days.map((day) => (
                <div
                    key={day}
                    className={cn(
                        "flex-1 py-2 px-3 text-center transition-colors border-r last:border-r-0 border-[#e6e6e3] dark:border-[#1e1e24] bg-[#fafaf9] dark:bg-[#141418]",
                        compact && "py-1 px-2"
                    )}
                >
                    <span className="font-doodle font-bold text-[20px] text-[#141413] dark:text-[#f4f4f6] tracking-normal leading-tight">
                        {compact ? formatDay(day, language, true) : formatDay(day, language)}
                    </span>
                </div>
            ))}
        </div>
    );
});

const GridBackground = memo(function GridBackground({ rowHeight, slots }: { rowHeight: number; slots: TimeSlot[] }) {
    return (
        <div
            className="absolute inset-0 flex flex-col pointer-events-none"
            style={{ top: `${TOP_OFFSET}px` }}
        >
            {slots.map((slot) => (
                <div
                    key={`${slot.h}-${slot.m}`}
                    style={{ height: `${rowHeight / 2}px` }}
                    className={cn(
                        "w-full relative",
                        slot.isMajor
                            ? "border-b border-[#e6e6e3]/90 dark:border-[#1e1e24]"
                            : "border-b border-[#e6e6e3]/40 dark:border-[#1e1e24]/60"
                    )}
                />
            ))}
        </div>
    );
});

const TimeColumn = memo(function TimeColumn({ compact, rowHeight, slots }: { compact: boolean; rowHeight: number; slots: TimeSlot[] }) {
    return (
        <div
            className={cn(
                "w-14 border-r border-[#e6e6e3] dark:border-[#1e1e24] shrink-0 h-full transition-colors sticky left-0 z-[55] bg-white/95 dark:bg-[#141418]/95 backdrop-blur-md",
                compact && "w-12"
            )}
            style={{ paddingTop: `${TOP_OFFSET}px` }}
        >
            {slots.map((slot) => (
                <div
                    key={`${slot.h}-${slot.m}`}
                    style={{ height: `${rowHeight / 2}px` }}
                    className="pr-2.5 relative flex items-start justify-end"
                >
                    {slot.isMajor && (
                        <span className="font-mono text-[11px] font-medium text-[#6e6e77] dark:text-[#a1a1aa] tabular-nums -mt-2">
                            {slot.h.toString().padStart(2, "0")}:00
                        </span>
                    )}
                </div>
            ))}
        </div>
    );
});

const DayColumns = memo(function DayColumns({ days }: { days: string[] }) {
    return (
        <div className="flex-1 flex pointer-events-none">
            {days.map((day) => (
                <div
                    key={day}
                    className="flex-1 border-r last:border-r-0 border-[#e6e6e3]/50 dark:border-[#1e1e24] bg-transparent"
                />
            ))}
        </div>
    );
});

interface ScheduleGridProps {
    selectedClasses: any[];
    conflicts: Record<string, boolean>;
    frozenSubjectIds?: string[];
    onToggleFreeze?: (subjectId: string) => void;
    onBlockClick?: (subjectId: string) => void;
    onSelectClass?: (subjectId: string, classId: string) => void;
    allSubjects?: Subject[];
    hoveredSubjectId?: string | null;
    hoveredClassId?: string | null;
    compact?: boolean;
    focusedSubjectId?: string | null;
    onFocusSubject?: (subjectId: string | null) => void;
    activeDatasourceName?: string;
    activePlanName?: string;
    onOpenCustomCourse?: () => void;
    onOpenImportData?: () => void;
    onBrowseCatalog?: () => void;
    onRemoveSubject?: (subjectId: string) => void;
    onDragRemoveHoverChange?: (hovering: boolean) => void;
    onDragRemoveDrop?: () => void;
    readOnly?: boolean;
}

interface PointerDragState {
    subjectId: string;
    classId: string;
    meetingIdx: number;
    pointerId: number;
    subjectName: string;
    className: string;
    timeText: string;
    room?: string;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
    originWidth: number;
    originHeight: number;
    currentDx: number;
    currentDy: number;
    clientX: number;
    clientY: number;
    isMoved: boolean;
    isDragging: boolean;
    wasFocusedOnDown: boolean;
    targetElem: HTMLElement | null;
}

interface FloatingDragCard {
    subjectName: string;
    className: string;
    timeText: string;
    room?: string;
    left: number;
    top: number;
    width: number;
    height: number;
    initialDx: number;
    initialDy: number;
    removing: boolean;
}

export const ScheduleGrid = memo(function ScheduleGrid({
    selectedClasses,
    conflicts,
    frozenSubjectIds = [],
    onToggleFreeze,
    onBlockClick,
    onSelectClass,
    allSubjects = [],
    hoveredSubjectId = null,
    hoveredClassId = null,
    compact = false,
    focusedSubjectId: propFocusedSubjectId,
    onFocusSubject,
    activeDatasourceName,
    activePlanName,
    onOpenCustomCourse,
    onOpenImportData,
    onBrowseCatalog,
    onRemoveSubject,
    onDragRemoveHoverChange,
    onDragRemoveDrop,
    readOnly = false
}: ScheduleGridProps) {
    const language = useAppStore((state: any) => state.language);
    const [rowHeight, setRowHeight] = useState(compact ? 56 : 74);
    const [internalFocusedSubjectId, setInternalFocusedSubjectId] = useState<string | null>(null);
    const focusedSubjectId = propFocusedSubjectId !== undefined ? propFocusedSubjectId : internalFocusedSubjectId;
    const focusedSubjectIdRef = useRef<string | null>(focusedSubjectId);
    focusedSubjectIdRef.current = focusedSubjectId;
    const setFocusedSubjectId = useCallback((idOrUpdater: string | null | ((prev: string | null) => string | null)) => {
        const nextId = typeof idOrUpdater === "function" ? idOrUpdater(focusedSubjectIdRef.current) : idOrUpdater;
        focusedSubjectIdRef.current = nextId;
        setInternalFocusedSubjectId(nextId);
        onFocusSubject?.(nextId);
    }, [onFocusSubject]);
    const [isDragging, setIsDragging] = useState(false);
    const [hoveredGhostClassId, setHoveredGhostClassId] = useState<string | null>(null);
    const [hoveredGhostHasConflict, setHoveredGhostHasConflict] = useState(false);
    const [isOverRemoveZone, setIsOverRemoveZone] = useState(false);
    const [floatingCard, setFloatingCard] = useState<FloatingDragCard | null>(null);
    const [isSpringingBack, setIsSpringingBack] = useState(false);
    const [justDroppedSubjectId, setJustDroppedSubjectId] = useState<string | null>(null);
    const [droppedOptimisticPicks, setDroppedOptimisticPicks] = useState<Record<string, string>>({});
    const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

    const rafIdRef = useRef<number | null>(null);
    const hoveredGhostRef = useRef<string | null>(null);
    const isRemoveZoneRef = useRef(false);
    const floatingCardRef = useRef<HTMLDivElement | null>(null);
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);
    const springTimeoutRef = useRef<number | null>(null);
    const removeCardTimeoutRef = useRef<number | null>(null);
    const removeOverlayTimeoutRef = useRef<number | null>(null);
    const justDroppedTimeoutRef = useRef<number | null>(null);
    const dragListenersCleanupRef = useRef<(() => void) | null>(null);
    const suppressNextGridClickRef = useRef(false);
    const isDraggingRef = useRef(false);
    isDraggingRef.current = isDragging;
    const frozenSubjectIdsRef = useRef(frozenSubjectIds);
    frozenSubjectIdsRef.current = frozenSubjectIds;
    const onSelectClassRef = useRef(onSelectClass);
    onSelectClassRef.current = onSelectClass;
    const onRemoveSubjectRef = useRef(onRemoveSubject);
    onRemoveSubjectRef.current = onRemoveSubject;
    const onDragRemoveDropRef = useRef(onDragRemoveDrop);
    onDragRemoveDropRef.current = onDragRemoveDrop;
    const onBlockClickRef = useRef(onBlockClick);
    onBlockClickRef.current = onBlockClick;
    const onDragRemoveHoverChangeRef = useRef(onDragRemoveHoverChange);
    onDragRemoveHoverChangeRef.current = onDragRemoveHoverChange;
    const prevSignatureRef = useRef<string | null>(null);

    const updateRemoveHover = useCallback((next: boolean) => {
        if (isRemoveZoneRef.current === next) return;
        isRemoveZoneRef.current = next;
        setIsOverRemoveZone(next);
        onDragRemoveHoverChangeRef.current?.(next);
    }, []);

    const clearDragTimeouts = useCallback(() => {
        if (springTimeoutRef.current !== null) {
            window.clearTimeout(springTimeoutRef.current);
            springTimeoutRef.current = null;
        }
        if (removeCardTimeoutRef.current !== null) {
            window.clearTimeout(removeCardTimeoutRef.current);
            removeCardTimeoutRef.current = null;
        }
        if (removeOverlayTimeoutRef.current !== null) {
            window.clearTimeout(removeOverlayTimeoutRef.current);
            removeOverlayTimeoutRef.current = null;
        }
        if (justDroppedTimeoutRef.current !== null) {
            window.clearTimeout(justDroppedTimeoutRef.current);
            justDroppedTimeoutRef.current = null;
        }
    }, []);

    const cancelActiveDrag = useCallback((clearFocus = false) => {
        if (dragListenersCleanupRef.current) {
            dragListenersCleanupRef.current();
            dragListenersCleanupRef.current = null;
        }
        if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = null;
        }
        clearDragTimeouts();

        const state = pointerDragRef.current;
        const wasDraggingVisual = Boolean(state?.isDragging || isDraggingRef.current);
        if (state) {
            try {
                state.targetElem?.releasePointerCapture(state.pointerId);
            } catch {}
            if (state.targetElem) {
                state.targetElem.style.transform = "";
                state.targetElem.style.transition = "";
            }
            pointerDragRef.current = null;
        }

        hoveredGhostRef.current = null;
        suppressNextGridClickRef.current = false;
        setFloatingCard(null);
        setIsSpringingBack(false);
        setIsDragging(false);
        setHoveredGhostClassId(null);
        setHoveredGhostHasConflict(false);
        updateRemoveHover(false);
        setActiveDraggingCard(null);
        if (clearFocus && wasDraggingVisual) {
            setFocusedSubjectId(null);
        }
    }, [clearDragTimeouts, updateRemoveHover, setFocusedSubjectId]);

    useEffect(() => {
        return () => {
            if (dragListenersCleanupRef.current) {
                dragListenersCleanupRef.current();
                dragListenersCleanupRef.current = null;
            }
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
            clearDragTimeouts();
            if (pointerDragRef.current) {
                try {
                    pointerDragRef.current.targetElem?.releasePointerCapture(pointerDragRef.current.pointerId);
                } catch {}
                pointerDragRef.current = null;
            }
            if (isRemoveZoneRef.current) {
                isRemoveZoneRef.current = false;
                onDragRemoveHoverChangeRef.current?.(false);
            }
        };
    }, [clearDragTimeouts]);

    // Always cancel stuck drag on Alt+Tab, window blur, tab switch, pagehide, or context menu
    useEffect(() => {
        const handleWindowCancel = () => {
            if (pointerDragRef.current || isDraggingRef.current || isRemoveZoneRef.current || springTimeoutRef.current !== null || removeCardTimeoutRef.current !== null || removeOverlayTimeoutRef.current !== null) {
                cancelActiveDrag(true);
            }
        };
        const handleVisibilityChange = () => {
            if (document.hidden) handleWindowCancel();
        };

        window.addEventListener("blur", handleWindowCancel);
        window.addEventListener("pagehide", handleWindowCancel);
        document.addEventListener("visibilitychange", handleVisibilityChange);
        window.addEventListener("contextmenu", handleWindowCancel);
        return () => {
            window.removeEventListener("blur", handleWindowCancel);
            window.removeEventListener("pagehide", handleWindowCancel);
            document.removeEventListener("visibilitychange", handleVisibilityChange);
            window.removeEventListener("contextmenu", handleWindowCancel);
        };
    }, [cancelActiveDrag]);

    useEffect(() => {
        if (typeof window === "undefined" || !window.matchMedia) return;
        const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        setPrefersReducedMotion(mediaQuery.matches);
        const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
        mediaQuery.addEventListener?.("change", handler);
        return () => mediaQuery.removeEventListener?.("change", handler);
    }, []);

    // Clean up optimistic picks once parent selectedClasses catches up
    useEffect(() => {
        setDroppedOptimisticPicks((prev) => {
            const next = { ...prev };
            let changed = false;
            for (const [subId, classId] of Object.entries(next)) {
                const current = selectedClasses.find((c) => c?.subjectId === subId);
                if (current && current.classId === classId) {
                    delete next[subId];
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [selectedClasses]);
    const [activeDraggingCard, setActiveDraggingCard] = useState<{
        subjectId: string;
        classId: string;
        meetingIdx: number;
    } | null>(null);

    const [pulse, setPulse] = useState(0);
    const gridRef = useRef<HTMLDivElement>(null);
    const pointerDragRef = useRef<PointerDragState | null>(null);

    const { gridStartMinutes, slots } = useMemo(() => {
        let minStart = DEFAULT_START_HOUR * 60;
        let maxEnd = DEFAULT_END_HOUR * 60;

        const scanMeetings = (meetings?: Meeting[]) => {
            if (!meetings) return;
            for (const m of meetings) {
                const s = parseTimeToMinutes(m.start);
                const e = parseTimeToMinutes(m.end);
                if (s !== null && s < minStart) minStart = s;
                if (e !== null && e > maxEnd) maxEnd = e;
            }
        };

        for (const sub of allSubjects) {
            for (const cls of sub.classes) {
                scanMeetings(cls.meetings);
            }
        }
        for (const cls of selectedClasses) {
            scanMeetings(cls?.meetings);
        }

        const startH = Math.max(0, Math.min(DEFAULT_START_HOUR, Math.floor(minStart / 60)));
        const endH = Math.min(24, Math.max(DEFAULT_END_HOUR, Math.ceil(maxEnd / 60)));
        const computedSlots: TimeSlot[] = Array.from(
            { length: (endH - startH) * 2 },
            (_, i) => ({
                h: Math.floor(i / 2) + startH,
                m: (i % 2) * 30,
                isMajor: i % 2 === 0
            })
        );

        return {
            gridStartMinutes: startH * 60,
            slots: computedSlots
        };
    }, [allSubjects, selectedClasses]);

    const totalHeight = TOP_OFFSET + (slots.length / 2) * rowHeight + 28;

    // Trigger grid pulse and clear optimistic picks only when selectedClasses actually change (e.g. Shuffle)
    const signature = selectedClasses.map((c) => c?.classId || "").join(",");
    useEffect(() => {
        if (prevSignatureRef.current === signature) return;
        prevSignatureRef.current = signature;
        setPulse((p) => p + 1);
        setDroppedOptimisticPicks({});
        setJustDroppedSubjectId(null);
        if (pointerDragRef.current) {
            cancelActiveDrag();
        }
    }, [signature, cancelActiveDrag]);

    // Precompute conflict names lookup once per selectedClasses change (O(N^2) once, not inside card render loops)
    const conflictNamesByClassId = useMemo(() => {
        const map: Record<string, string> = {};
        for (let i = 0; i < selectedClasses.length; i++) {
            const c1 = selectedClasses[i];
            if (!c1) continue;
            const names: string[] = [];
            for (let j = 0; j < selectedClasses.length; j++) {
                if (i === j) continue;
                const c2 = selectedClasses[j];
                if (c2 && checkClassConflict(c1 as any, c2 as any)) {
                    const name = c2.subjectName || c2.subjectCode;
                    if (name && !names.includes(name)) {
                        names.push(name);
                    }
                }
            }
            if (names.length > 0) {
                map[c1.classId] = names.join(", ");
            }
        }
        return map;
    }, [selectedClasses]);

    // Close focus or cancel drag on Escape key
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                if (pointerDragRef.current) {
                    cancelActiveDrag();
                }
                setFocusedSubjectId(null);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [setFocusedSubjectId, cancelActiveDrag]);

    const getPosition = useCallback((meeting: Meeting) => {
        const dayIndex = DAYS.indexOf(meeting.day);
        if (dayIndex === -1) return null;

        const startInMinutes = parseTimeToMinutes(meeting.start);
        const endInMinutes = parseTimeToMinutes(meeting.end);
        if (startInMinutes === null || endInMinutes === null || endInMinutes <= startInMinutes) return null;

        const top = TOP_OFFSET + ((startInMinutes - gridStartMinutes) / 60) * rowHeight;
        const height = ((endInMinutes - startInMinutes) / 60) * rowHeight;

        return { dayIndex, top, height };
    }, [rowHeight, gridStartMinutes]);

    // Effective focused subject: either explicitly clicked/dragged on grid, or hovered in sidebar
    const activeGhostSubjectId = focusedSubjectId || hoveredSubjectId;

    const activeGhostSubject = useMemo(() => {
        if (!activeGhostSubjectId) return null;
        return allSubjects.find((s) => s.subjectId === activeGhostSubjectId) || null;
    }, [activeGhostSubjectId, allSubjects]);

    // Auto-hide Saturday when no selected class or hovered/dragged ghost uses it
    const visibleDays = useMemo(() => {
        const hasSaturdaySelected = selectedClasses.some((cls) =>
            (cls?.meetings || []).some((m: Meeting) => m.day === "Sabtu")
        );
        const hasSaturdayGhost = Boolean(
            activeGhostSubject?.classes?.some((c) =>
                (c.meetings || []).some((m) => m.day === "Sabtu")
            )
        );
        return hasSaturdaySelected || hasSaturdayGhost ? DAYS : DAYS.slice(0, 5);
    }, [selectedClasses, activeGhostSubject]);

    // Currently assigned classId for ghost subject (includes optimistic drop)
    const currentActiveClassId = useMemo(() => {
        if (!activeGhostSubjectId) return null;
        return droppedOptimisticPicks[activeGhostSubjectId]
            || selectedClasses.find((c) => c.subjectId === activeGhostSubjectId)?.classId
            || null;
    }, [activeGhostSubjectId, selectedClasses, droppedOptimisticPicks]);

    // Available alternative sections for ghost subject
    const ghostSections = useMemo(() => {
        if (!activeGhostSubject) return [];
        return activeGhostSubject.classes.filter(
            (c) => c.classId !== currentActiveClassId
        );
    }, [activeGhostSubject, currentActiveClassId]);

    // Calculate conflicts for ghost sections against other currently selected classes
    const ghostConflictMap = useMemo(() => {
        const map: Record<string, { hasConflict: boolean; clashingName: string | null }> = {};
        if (!activeGhostSubjectId) return map;

        const otherSelectedClasses = selectedClasses.filter(
            (c) => c.subjectId !== activeGhostSubjectId
        );

        ghostSections.forEach((sec) => {
            let hasConflict = false;
            let clashingName: string | null = null;

            for (const other of otherSelectedClasses) {
                if (checkClassConflict(sec as any, other as any)) {
                    hasConflict = true;
                    clashingName = other.subjectName || other.subjectCode;
                    break;
                }
            }

            map[sec.classId] = { hasConflict, clashingName };
        });

        return map;
    }, [ghostSections, selectedClasses, activeGhostSubjectId]);

    // Layout computation: Decouple coordinate calculation from render order
    interface ComputedSlotLayout {
        cls: any;
        meeting: Meeting;
        mIdx: number;
        day: string;
        dayIdx: number;
        pos: { dayIndex: number; top: number; height: number };
        durationMin: number;
        subColIndex: number;
        clusterSize: number;
        hasDayConflict: boolean;
        isOverlapping: boolean;
        zIndex: number;
        top: number;
        height: number;
        left: string;
        width: string;
        dayLeft: string;
        dayWidth: string;
        isCompact: boolean;
        isMedium: boolean;
        isFull: boolean;
    }

    // Step A: Calculate all slot coordinates and store in a lookup Map keyed by `${subjectId}-${meetingIdx}`
    const computedSlotMap = useMemo(() => {
        const map = new Map<string, ComputedSlotLayout>();
        const slotsByDay: Record<string, {
            key: string;
            cls: any;
            meeting: Meeting;
            mIdx: number;
            day: string;
            dayIdx: number;
            startMin: number;
            endMin: number;
            durationMin: number;
            pos: { dayIndex: number; top: number; height: number };
        }[]> = {};

        visibleDays.forEach((d) => {
            slotsByDay[d] = [];
        });

        selectedClasses.forEach((propCls) => {
            if (!propCls) return;
            const subject = allSubjects.find((s) => s.subjectId === propCls.subjectId);
            const optimisticClassId = droppedOptimisticPicks[propCls.subjectId];
            const optimisticClass = optimisticClassId && subject
                ? subject.classes.find((c) => c.classId === optimisticClassId)
                : null;
            const cls = optimisticClass
                ? {
                      ...propCls,
                      classId: optimisticClass.classId,
                      className: optimisticClass.className,
                      meetings: optimisticClass.meetings,
                      lecturers: optimisticClass.lecturers
                  }
                : propCls;

            (cls.meetings || []).forEach((m: Meeting, mIdx: number) => {
                const dayIdx = visibleDays.indexOf(m.day);
                if (dayIdx === -1) return;
                const pos = getPosition(m);
                if (!pos) return;

                const startMin = parseTimeToMinutes(m.start);
                const endMin = parseTimeToMinutes(m.end);
                if (startMin === null || endMin === null || endMin <= startMin) return;
                const durationMin = endMin - startMin;

                const key = `${cls.subjectId}-${mIdx}`;
                slotsByDay[m.day].push({
                    key,
                    cls,
                    meeting: m,
                    mIdx,
                    day: m.day,
                    dayIdx,
                    startMin,
                    endMin,
                    durationMin,
                    pos
                });
            });
        });

        // Detect overlapping clusters per day and compute sub-column layout
        visibleDays.forEach((day) => {
            const daySlots = slotsByDay[day] || [];
            if (daySlots.length === 0) return;

            daySlots.sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

            const clusters: typeof daySlots[] = [];
            let currentCluster: typeof daySlots = [];
            let clusterEnd = -1;

            for (const slot of daySlots) {
                if (currentCluster.length === 0) {
                    currentCluster.push(slot);
                    clusterEnd = slot.endMin;
                } else if (slot.startMin < clusterEnd) {
                    currentCluster.push(slot);
                    clusterEnd = Math.max(clusterEnd, slot.endMin);
                } else {
                    clusters.push(currentCluster);
                    currentCluster = [slot];
                    clusterEnd = slot.endMin;
                }
            }
            if (currentCluster.length > 0) {
                clusters.push(currentCluster);
            }

            for (const cluster of clusters) {
                const columnEndTimes: number[] = [];
                const subColAssignments: number[] = [];

                for (const slot of cluster) {
                    let assignedCol = -1;
                    for (let c = 0; c < columnEndTimes.length; c++) {
                        if (columnEndTimes[c] <= slot.startMin) {
                            assignedCol = c;
                            columnEndTimes[c] = slot.endMin;
                            break;
                        }
                    }
                    if (assignedCol === -1) {
                        assignedCol = columnEndTimes.length;
                        columnEndTimes.push(slot.endMin);
                    }
                    subColAssignments.push(assignedCol);
                }

                const clusterSize = Math.max(1, columnEndTimes.length);
                const hasDayConflict = cluster.length > 1;
                const isOverlapping = cluster.length > 1 && clusterSize > 1;

                cluster.forEach((slot, idx) => {
                    const subColIndex = subColAssignments[idx];
                    const dayLeftPercent = (slot.dayIdx * 100) / visibleDays.length;
                    const dayWidthPercent = 100 / visibleDays.length;

                    // Standard full day dimensions
                    const dayLeft = `calc(${dayLeftPercent}% + 4px)`;
                    const dayWidth = `calc(${dayWidthPercent}% - 8px)`;

                    let left = dayLeft;
                    let width = dayWidth;
                    const zIndex = isOverlapping ? 15 + subColIndex : 10;

                    if (isOverlapping) {
                        // Cascading Overlap:
                        // Each overlapping card gets 76% of the column width (colWidth * 0.76)
                        // Stagger horizontal offset across the remaining 24%
                        const cardWidthPercent = dayWidthPercent * 0.76;
                        const remainingWidthPercent = dayWidthPercent * 0.24;
                        const offsetPercent = clusterSize > 1
                            ? (subColIndex / (clusterSize - 1)) * remainingWidthPercent
                            : 0;
                        const subLeftPercent = dayLeftPercent + offsetPercent;

                        left = `calc(${subLeftPercent}% + 2px)`;
                        width = `calc(${cardWidthPercent}% - 4px)`;
                    }

                    const durationMin = slot.durationMin;
                    const isCompact = durationMin <= 75;
                    const isMedium = durationMin > 75 && durationMin <= 110;
                    const isFull = durationMin > 110;

                    map.set(slot.key, {
                        cls: slot.cls,
                        meeting: slot.meeting,
                        mIdx: slot.mIdx,
                        day: slot.day,
                        dayIdx: slot.dayIdx,
                        pos: slot.pos,
                        durationMin,
                        subColIndex,
                        clusterSize,
                        hasDayConflict,
                        isOverlapping,
                        zIndex,
                        top: slot.pos.top + 2,
                        height: slot.pos.height - 4,
                        left,
                        width,
                        dayLeft,
                        dayWidth,
                        isCompact,
                        isMedium,
                        isFull
                    });
                });
            }
        });

        return map;
    }, [selectedClasses, allSubjects, droppedOptimisticPicks, getPosition, visibleDays]);

    // Step B: Build an immutable, strictly deterministic array sorted by subjectId
    // The DOM tree order NEVER changes when days or times change!
    const stableCourseEntries = useMemo(() => {
        const list: {
            cls: any;
            subjectId: string;
            meetings: { m: Meeting; mIdx: number; key: string }[];
        }[] = [];

        const sortedClasses = [...selectedClasses].filter(Boolean).sort((a, b) =>
            (a.subjectId || "").localeCompare(b.subjectId || "")
        );

        sortedClasses.forEach((propCls) => {
            const subject = allSubjects.find((s) => s.subjectId === propCls.subjectId);
            const optimisticClassId = droppedOptimisticPicks[propCls.subjectId];
            const optimisticClass = optimisticClassId && subject
                ? subject.classes.find((c) => c.classId === optimisticClassId)
                : null;
            const cls = optimisticClass
                ? {
                      ...propCls,
                      classId: optimisticClass.classId,
                      className: optimisticClass.className,
                      meetings: optimisticClass.meetings,
                      lecturers: optimisticClass.lecturers
                  }
                : propCls;

            const meetings = (cls.meetings || []).map((m: Meeting, mIdx: number) => ({
                m,
                mIdx,
                key: `${cls.subjectId}-${mIdx}`
            }));

            list.push({
                cls,
                subjectId: cls.subjectId,
                meetings
            });
        });

        return list;
    }, [selectedClasses, allSubjects, droppedOptimisticPicks]);

    const hitTestDragTargets = useCallback((
        clientX: number,
        clientY: number,
        cardRect: { left: number; top: number; right: number; bottom: number; width: number; height: number } | null
    ) => {
        // 1. Check full bounds of visible left course panel so dragging into header bar never deletes a course
        const leftPanel = onRemoveSubjectRef.current
            ? document.getElementById("tour-course-panel")
            : null;
        const leftRect = leftPanel?.getBoundingClientRect() ?? null;
        const overRemove = Boolean(
            leftRect &&
            leftRect.width > 0 &&
            clientX >= leftRect.left &&
            clientX <= leftRect.right &&
            clientY >= leftRect.top &&
            clientY <= leftRect.bottom
        );
        if (overRemove) {
            return { overRemove: true, ghostClassId: null as string | null, ghostHasConflict: false };
        }

        // 2. Live-query visible ghost nodes clipped to scroll viewport (no stale cache race)
        const clipRect = scrollContainerRef.current?.getBoundingClientRect() ?? null;
        const ghostNodes = gridRef.current?.querySelectorAll<HTMLElement>("[data-ghost-class-id]") ?? [];

        let bestOverlapClassId: string | null = null;
        let bestOverlapConflict = false;
        let bestOverlapRatio = 0;

        for (let i = 0; i < ghostNodes.length; i++) {
            const el = ghostNodes[i]!;
            const classId = el.getAttribute("data-ghost-class-id");
            if (!classId) continue;
            const raw = el.getBoundingClientRect();
            const left = clipRect ? Math.max(raw.left, clipRect.left) : raw.left;
            const right = clipRect ? Math.min(raw.right, clipRect.right) : raw.right;
            const top = clipRect ? Math.max(raw.top, clipRect.top) : raw.top;
            const bottom = clipRect ? Math.min(raw.bottom, clipRect.bottom) : raw.bottom;
            if (right <= left || bottom <= top) continue;

            const hasConflict = el.getAttribute("data-ghost-conflict") === "true";

            if (clientX >= left && clientX <= right && clientY >= top && clientY <= bottom) {
                return { overRemove: false, ghostClassId: classId, ghostHasConflict: hasConflict };
            }

            if (cardRect) {
                const ix = Math.max(0, Math.min(cardRect.right, right) - Math.max(cardRect.left, left));
                const iy = Math.max(0, Math.min(cardRect.bottom, bottom) - Math.max(cardRect.top, top));
                const intersection = ix * iy;
                if (intersection > 0) {
                    const cardArea = Math.max(1, cardRect.width * cardRect.height);
                    const ghostArea = Math.max(1, (right - left) * (bottom - top));
                    const ratio = intersection / Math.min(cardArea, ghostArea);
                    if (ratio >= 0.3 && ratio > bestOverlapRatio) {
                        bestOverlapRatio = ratio;
                        bestOverlapClassId = classId;
                        bestOverlapConflict = hasConflict;
                    }
                }
            }
        }

        return {
            overRemove: false,
            ghostClassId: bestOverlapClassId,
            ghostHasConflict: bestOverlapConflict,
        };
    }, []);

    const attemptSelectClass = useCallback((subjectId: string, classId: string) => {
        if (frozenSubjectIdsRef.current.includes(subjectId)) {
            toast.error(language === "id" ? "Kelas terkunci" : "Course is locked", {
                description: language === "id" ? "Buka kunci dulu untuk mengganti kelas." : "Unlock it first to switch class section."
            });
            return false;
        }
        onSelectClassRef.current?.(subjectId, classId);
        return true;
    }, [language]);

    // Re-evaluate snap hit-test once ghosts mount or column count shifts (e.g. Saturday auto-show)
    useEffect(() => {
        const curState = pointerDragRef.current;
        if (!curState || !curState.isMoved) return;
        const cardRect = {
            left: curState.originLeft + curState.currentDx,
            top: curState.originTop + curState.currentDy,
            right: curState.originLeft + curState.currentDx + curState.originWidth,
            bottom: curState.originTop + curState.currentDy + curState.originHeight,
            width: curState.originWidth,
            height: curState.originHeight,
        };
        const hit = hitTestDragTargets(curState.clientX, curState.clientY, cardRect);
        updateRemoveHover(hit.overRemove);
        if (hit.ghostClassId !== hoveredGhostRef.current) {
            hoveredGhostRef.current = hit.ghostClassId;
            setHoveredGhostClassId(hit.ghostClassId);
            setHoveredGhostHasConflict(hit.ghostHasConflict);
        }
    }, [isDragging, activeGhostSubjectId, visibleDays.length, hitTestDragTargets, updateRemoveHover]);

    // Pointer drag handlers for moving cards between class slots (window-scoped once started)
    const handlePointerDown = (
        e: React.PointerEvent<HTMLDivElement>,
        cls: any,
        meetingIdx: number,
        cardHeight?: number
    ) => {
        if (e.button !== 0) return;

        // Clean up any previous drag or leftover animation before starting a new drag
        if (pointerDragRef.current || springTimeoutRef.current !== null || removeCardTimeoutRef.current !== null || removeOverlayTimeoutRef.current !== null) {
            cancelActiveDrag();
        }

        const isFrozen = frozenSubjectIdsRef.current.includes(cls.subjectId);
        const target = e.currentTarget;
        const wasFocusedOnDown = focusedSubjectIdRef.current === cls.subjectId;
        const originRect = target.getBoundingClientRect();
        const normalizedHeight = cardHeight && cardHeight > 0 ? cardHeight : originRect.height;

        try {
            target.setPointerCapture(e.pointerId);
        } catch {}

        const m = cls.meetings?.[meetingIdx];
        pointerDragRef.current = {
            subjectId: cls.subjectId,
            classId: cls.classId,
            meetingIdx,
            pointerId: e.pointerId,
            subjectName: cls.subjectName || "",
            className: cls.className || "",
            timeText: m ? `${m.start}-${m.end}` : "",
            room: m?.room,
            startX: e.clientX,
            startY: e.clientY,
            originLeft: originRect.left,
            originTop: originRect.top,
            originWidth: originRect.width,
            originHeight: normalizedHeight,
            currentDx: 0,
            currentDy: 0,
            clientX: e.clientX,
            clientY: e.clientY,
            isMoved: false,
            isDragging: false,
            wasFocusedOnDown,
            targetElem: target
        };

        if (!isFrozen) {
            setActiveDraggingCard({
                subjectId: cls.subjectId,
                classId: cls.classId,
                meetingIdx
            });
        }

        const applyHitTest = (curState: PointerDragState) => {
            const cardRect = {
                left: curState.originLeft + curState.currentDx,
                top: curState.originTop + curState.currentDy,
                right: curState.originLeft + curState.currentDx + curState.originWidth,
                bottom: curState.originTop + curState.currentDy + curState.originHeight,
                width: curState.originWidth,
                height: curState.originHeight,
            };
            const hit = hitTestDragTargets(curState.clientX, curState.clientY, cardRect);
            updateRemoveHover(hit.overRemove);
            if (hit.ghostClassId !== hoveredGhostRef.current) {
                hoveredGhostRef.current = hit.ghostClassId;
                setHoveredGhostClassId(hit.ghostClassId);
                setHoveredGhostHasConflict(hit.ghostHasConflict);
            }
            return hit;
        };

        const onWindowPointerMove = (moveEvent: PointerEvent) => {
            const state = pointerDragRef.current;
            if (!state || moveEvent.pointerId !== state.pointerId) return;

            // Cancel immediately if mouse button was released outside window and cursor re-entered
            if (moveEvent.pointerType === "mouse" && (moveEvent.buttons & 1) === 0) {
                cancelActiveDrag(true);
                return;
            }

            const dx = moveEvent.clientX - state.startX;
            const dy = moveEvent.clientY - state.startY;

            if (!state.isMoved && Math.hypot(dx, dy) > 4) {
                if (frozenSubjectIdsRef.current.includes(state.subjectId)) return;

                state.isMoved = true;
                state.isDragging = true;
                isDraggingRef.current = true;
                setIsDragging(true);
                setFocusedSubjectId(state.subjectId);

                setFloatingCard({
                    subjectName: state.subjectName,
                    className: state.className,
                    timeText: state.timeText,
                    room: state.room,
                    left: state.originLeft,
                    top: state.originTop,
                    width: state.originWidth,
                    height: state.originHeight,
                    initialDx: dx,
                    initialDy: dy,
                    removing: false,
                });
            }

            if (state.isMoved) {
                state.currentDx = dx;
                state.currentDy = dy;
                state.clientX = moveEvent.clientX;
                state.clientY = moveEvent.clientY;

                if (rafIdRef.current === null) {
                    rafIdRef.current = requestAnimationFrame(() => {
                        rafIdRef.current = null;
                        const curState = pointerDragRef.current;
                        if (!curState || !curState.isMoved) return;

                        if (floatingCardRef.current) {
                            floatingCardRef.current.style.transform = `translate3d(${curState.currentDx}px, ${curState.currentDy}px, 0) scale(1.02)`;
                            floatingCardRef.current.style.transition = "none";
                        }

                        applyHitTest(curState);
                    });
                }
            }
        };

        const cleanupListeners = () => {
            window.removeEventListener("pointermove", onWindowPointerMove);
            window.removeEventListener("pointerup", onWindowPointerUp);
            window.removeEventListener("pointercancel", onWindowPointerCancel);
            target.removeEventListener("lostpointercapture", onLostCapture);
        };

        const onLostCapture = () => {
            if (pointerDragRef.current && pointerDragRef.current.pointerId === e.pointerId) {
                cancelActiveDrag(true);
            }
        };

        const onWindowPointerCancel = (cancelEvent: PointerEvent) => {
            const state = pointerDragRef.current;
            if (!state || cancelEvent.pointerId !== state.pointerId) return;
            cancelActiveDrag(true);
        };

        const onWindowPointerUp = (upEvent: PointerEvent) => {
            const state = pointerDragRef.current;
            if (!state || upEvent.pointerId !== state.pointerId) return;

            cleanupListeners();
            dragListenersCleanupRef.current = null;

            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }

            try {
                state.targetElem?.releasePointerCapture(upEvent.pointerId);
            } catch {}

            if (state.isMoved) {
                suppressNextGridClickRef.current = true;
                window.setTimeout(() => {
                    suppressNextGridClickRef.current = false;
                }, 0);

                // Always run a final live hit-test at the exact release coordinates so fast flicks never miss snap
                state.currentDx = upEvent.clientX - state.startX;
                state.currentDy = upEvent.clientY - state.startY;
                state.clientX = upEvent.clientX;
                state.clientY = upEvent.clientY;
                const finalHit = applyHitTest(state);

                const targetClassId = finalHit.ghostClassId;
                if (finalHit.overRemove && onRemoveSubjectRef.current) {
                    const droppedSubId = state.subjectId;
                    const dropDx = state.currentDx;
                    const dropDy = state.currentDy;
                    const leftPanelRect = document.getElementById("tour-course-panel")?.getBoundingClientRect();
                    const cardRect = floatingCardRef.current?.getBoundingClientRect();

                    const binDx = leftPanelRect && cardRect
                        ? dropDx + (leftPanelRect.left + leftPanelRect.width / 2 - (cardRect.left + cardRect.width / 2))
                        : dropDx - 40;
                    const binDy = leftPanelRect && cardRect
                        ? dropDy + (leftPanelRect.top + leftPanelRect.height / 2 - (cardRect.top + cardRect.height / 2))
                        : dropDy;

                    setFloatingCard((prev) =>
                        prev ? { ...prev, initialDx: dropDx, initialDy: dropDy, removing: true } : null
                    );

                    requestAnimationFrame(() => {
                        if (floatingCardRef.current) {
                            floatingCardRef.current.style.transition =
                                "transform 240ms cubic-bezier(0.32, 0, 0.2, 1), opacity 180ms ease-in 60ms";
                            floatingCardRef.current.style.transform =
                                `translate3d(${binDx}px, ${binDy}px, 0) scale(0.16)`;
                            floatingCardRef.current.style.opacity = "0";
                        }
                    });

                    onRemoveSubjectRef.current(droppedSubId);
                    onDragRemoveDropRef.current?.();
                    setFocusedSubjectId(null);
                    setIsDragging(false);
                    hoveredGhostRef.current = null;
                    setHoveredGhostClassId(null);
                    setHoveredGhostHasConflict(false);
                    setActiveDraggingCard(null);
                    pointerDragRef.current = null;

                    removeCardTimeoutRef.current = window.setTimeout(() => {
                        removeCardTimeoutRef.current = null;
                        setFloatingCard((prev) => (prev?.removing ? null : prev));
                    }, 240);

                    removeOverlayTimeoutRef.current = window.setTimeout(() => {
                        removeOverlayTimeoutRef.current = null;
                        updateRemoveHover(false);
                    }, 360);
                } else if (targetClassId) {
                    const droppedSubId = state.subjectId;

                    setFloatingCard(null);
                    setJustDroppedSubjectId(droppedSubId);
                    if (onSelectClassRef.current && targetClassId !== state.classId) {
                        setDroppedOptimisticPicks((prev) => ({ ...prev, [droppedSubId]: targetClassId }));
                    }
                    onSelectClassRef.current?.(droppedSubId, targetClassId);
                    setFocusedSubjectId(null);
                    if (state.targetElem instanceof HTMLElement) state.targetElem.blur();
                    setIsDragging(false);
                    hoveredGhostRef.current = null;
                    setHoveredGhostClassId(null);
                    setHoveredGhostHasConflict(false);
                    updateRemoveHover(false);
                    setActiveDraggingCard(null);
                    pointerDragRef.current = null;

                    justDroppedTimeoutRef.current = window.setTimeout(() => {
                        justDroppedTimeoutRef.current = null;
                        setJustDroppedSubjectId((prev) => (prev === droppedSubId ? null : prev));
                    }, 300);
                } else {
                    updateRemoveHover(false);
                    setHoveredGhostHasConflict(false);
                    setIsSpringingBack(true);
                    if (floatingCardRef.current) {
                        floatingCardRef.current.style.transition = "transform 200ms ease-out";
                        floatingCardRef.current.style.transform = "translate3d(0, 0, 0) scale(1)";
                    }
                    springTimeoutRef.current = window.setTimeout(() => {
                        springTimeoutRef.current = null;
                        setFloatingCard(null);
                        setIsSpringingBack(false);
                        setIsDragging(false);
                        hoveredGhostRef.current = null;
                        setHoveredGhostClassId(null);
                        setHoveredGhostHasConflict(false);
                        setActiveDraggingCard(null);
                        pointerDragRef.current = null;
                    }, 200);
                }
            } else {
                if (state.targetElem) {
                    state.targetElem.style.transform = "";
                    state.targetElem.style.transition = "";
                }
                setFocusedSubjectId(state.wasFocusedOnDown ? null : state.subjectId);
                if (state.wasFocusedOnDown && state.targetElem instanceof HTMLElement) {
                    state.targetElem.blur();
                }
                onBlockClickRef.current?.(state.subjectId);
                setIsDragging(false);
                setActiveDraggingCard(null);
                pointerDragRef.current = null;
            }
        };

        dragListenersCleanupRef.current = cleanupListeners;
        window.addEventListener("pointermove", onWindowPointerMove);
        window.addEventListener("pointerup", onWindowPointerUp);
        window.addEventListener("pointercancel", onWindowPointerCancel);
        target.addEventListener("lostpointercapture", onLostCapture);
    };

    return (
        <div
            id="tour-schedule-board"
            ref={gridRef}
            onClick={() => {
                if (!isDragging && !suppressNextGridClickRef.current) {
                    setFocusedSubjectId(null);
                }
            }}
            className={cn(
                "flex-1 bg-dot-matrix flex flex-col h-full relative selection:bg-none select-none overflow-hidden bg-[#f9f9f8] dark:bg-[#0c0c0e]",
                compact ? "rounded-xl" : "rounded-none"
            )}
        >
            {/* Horizontal Scroll Wrapper */}
            <div className="flex-1 flex flex-col overflow-x-auto no-scrollbar">
                <div
                    className={cn(
                        "flex-1 flex flex-col min-w-full h-full",
                        compact ? "min-w-[600px]" : "min-w-[680px] lg:min-w-[860px]"
                    )}
                >
                    {/* Header Days */}
                    <DayHeaders compact={compact} language={language} days={visibleDays} />

                    {/* Grid Area with Architectural Dot Matrix */}
                    <div ref={scrollContainerRef} className="flex-1 relative overflow-y-auto no-scrollbar bg-transparent">
                        <div
                            className="relative flex"
                            style={{ height: `${totalHeight}px` }}
                        >
                            {/* Grid Background Horizontal Lines */}
                            <GridBackground rowHeight={rowHeight} slots={slots} />

                            {/* Time Column - Space Mono Hourly Labels */}
                            <TimeColumn compact={compact} rowHeight={rowHeight} slots={slots} />

                            {/* Day Column Verticals */}
                            <DayColumns days={visibleDays} />

                            {/* Overlays Container (Ghost Drop Zones + Active Nodes) */}
                            <div
                                className="absolute inset-0 pointer-events-none"
                                style={{ left: compact ? "48px" : "56px" }}
                            >
                    {/* Ghost Drop Zones (per day columns) */}
                                <div className="relative h-full flex pointer-events-none">
                                    {visibleDays.map((day) => (
                                        <div key={day} className="flex-1 relative">
                                            {/* ========================================================= */}
                                            {/* GHOST NODES (Alternative drop targets)                    */}
                                            {/* ========================================================= */}
                                            {activeGhostSubject &&
                                                ghostSections.map((sec) => {
                                                    const conflictInfo = ghostConflictMap[sec.classId] || {
                                                        hasConflict: false,
                                                        clashingName: null
                                                    };
                                                    const isDirectHovered = hoveredClassId === sec.classId;
                                                    const isMagneticHovered = hoveredGhostClassId === sec.classId || isDirectHovered;

                                                    return (sec.meetings || [])
                                                        .filter((m) => m.day === day)
                                                        .map((m, mIdx) => {
                                                            const pos = getPosition(m);
                                                            if (!pos) return null;

                                                            const startMin = parseTimeToMinutes(m.start);
                                                            const endMin = parseTimeToMinutes(m.end);
                                                            const ghostDurationMin = (startMin !== null && endMin !== null) ? endMin - startMin : 90;
                                                            const isGhostCompact = ghostDurationMin <= 75;

                                                            return (
                                                                <div
                                                                    key={`ghost-${sec.classId}-${mIdx}`}
                                                                    data-tour="ghost-dropzone"
                                                                    data-ghost-class-id={sec.classId}
                                                                    data-ghost-conflict={conflictInfo.hasConflict ? "true" : "false"}
                                                                    role="button"
                                                                    tabIndex={0}
                                                                    aria-label={`Switch ${activeGhostSubject.name} to section ${sec.className}, ${m.day} ${m.start}-${m.end}${conflictInfo.hasConflict ? `, clashes with ${conflictInfo.clashingName || "other class"}` : ""}`}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        if (attemptSelectClass(activeGhostSubject.subjectId, sec.classId)) {
                                                                            setFocusedSubjectId(null);
                                                                            if (document.activeElement instanceof HTMLElement && gridRef.current?.contains(document.activeElement)) {
                                                                                document.activeElement.blur();
                                                                            }
                                                                        }
                                                                    }}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === "Enter" || e.key === " ") {
                                                                            e.preventDefault();
                                                                            e.stopPropagation();
                                                                            if (attemptSelectClass(activeGhostSubject.subjectId, sec.classId)) {
                                                                                setFocusedSubjectId(null);
                                                                            }
                                                                        }
                                                                    }}
                                                                    className={cn(
                                                                        "absolute left-[4px] right-[4px] rounded-xl border-[1.5px] border-dashed transition-all duration-150 overflow-hidden flex flex-col justify-between pointer-events-auto cursor-pointer z-40 select-none animate-in fade-in",
                                                                        isGhostCompact ? "px-2 py-1.5" : "p-2.5",
                                                                        conflictInfo.hasConflict
                                                                            ? "border-rose-400 dark:border-rose-500/80 bg-[#fef2f2] dark:bg-[#2b171b] text-rose-800 dark:text-rose-200 shadow-sm"
                                                                            : !currentActiveClassId
                                                                                ? "border-[#5b82a6]/80 dark:border-sky-400/70 bg-[#f0f6fc] dark:bg-[#132130] hover:bg-[#e4effa] dark:hover:bg-[#192d42] text-[#141413] dark:text-[#f4f4f6] shadow-sm"
                                                                                : "border-amber-500 dark:border-amber-400/80 bg-[#fffbeb] dark:bg-[#241e12] hover:bg-[#fef3c7] dark:hover:bg-[#2f2716] text-[#141413] dark:text-[#f4f4f6] shadow-sm",
                                                                        isMagneticHovered && (
                                                                            conflictInfo.hasConflict
                                                                                ? "scale-[1.02] ring-2 ring-rose-500 dark:ring-rose-400 shadow-lg z-50"
                                                                                : !currentActiveClassId
                                                                                    ? "scale-[1.02] ring-2 ring-sky-500 dark:ring-sky-400 shadow-lg z-50"
                                                                                    : "scale-[1.02] ring-2 ring-amber-500 dark:ring-amber-400 shadow-lg z-50"
                                                                        )
                                                                    )}
                                                                    style={{
                                                                        top: `${pos.top + 2}px`,
                                                                        height: `${pos.height - 4}px`
                                                                    }}
                                                                    title={
                                                                        conflictInfo.hasConflict
                                                                            ? `Clashes with ${conflictInfo.clashingName || "other class"}`
                                                                            : `Switch to Kelas ${sec.className}`
                                                                    }
                                                                >
                                                                    {isGhostCompact ? (
                                                                        <div className="flex flex-col h-full justify-between">
                                                                            <div className="flex items-center justify-between gap-1 text-[11px] leading-tight">
                                                                                <span className="font-semibold text-[#141413] dark:text-[#f4f4f6] truncate">Kelas {sec.className}</span>
                                                                                <span className="font-mono text-[9.5px] text-[#6e6e77] dark:text-[#cbd5e1] tabular-nums shrink-0">{formatDay(m.day, language, true)} {m.start}-{m.end}</span>
                                                                            </div>
                                                                            <div className="truncate">
                                                                                {conflictInfo.hasConflict ? (
                                                                                    <span className="text-[10px] font-medium text-rose-600 dark:text-rose-400 flex items-center gap-1">
                                                                                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" /> Clashes
                                                                                    </span>
                                                                                ) : (
                                                                                    <span className="font-doodle font-bold text-[13px] text-[#5b82a6] dark:text-[#7dd3fc] select-none">
                                                                                        ← drop here
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </div>
                                                                    ) : (
                                                                        <>
                                                                            <div>
                                                                                <div className="font-semibold text-[12px] text-[#141413] dark:text-[#f4f4f6] leading-tight">
                                                                                    Kelas {sec.className}
                                                                                </div>
                                                                                <div className="text-[11px] text-[#6e6e77] dark:text-[#cbd5e1] mt-0.5 font-medium">
                                                                                    <span className="font-mono">{formatDay(m.day, language, true)}, {m.start}-{m.end}</span>
                                                                                    {m.room && <span className="text-[#4a4a52] dark:text-[#cbd5e1]"> · {m.room}</span>}
                                                                                </div>
                                                                            </div>

                                                                            <div className="mt-auto pt-1">
                                                                                {conflictInfo.hasConflict ? (
                                                                                    <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400 flex items-center gap-1">
                                                                                        <AlertTriangle className="w-3 h-3" /> clashes with {conflictInfo.clashingName || "class"}
                                                                                    </span>
                                                                                ) : (
                                                                                    <span className="font-doodle font-bold text-[15px] text-[#5b82a6] dark:text-[#7dd3fc] select-none">
                                                                                        ← click or drop here
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </>
                                                                    )}
                                                                </div>
                                                            );
                                                        });
                                                })}
                                        </div>
                                    ))}
                                </div>

                                {/* ACTIVE COURSE NODES (Deterministic, immutable DOM order by subjectId) */}
                                <div className="absolute inset-0 pointer-events-none">
                                    {/* IMPORTANT: DO NOT sort rendered nodes by day/time or change key—DOM reordering cancels CSS transitions in Chromium! */}
                                    {stableCourseEntries.map((entry, entryIdx) => {
                                        const { cls, subjectId, meetings } = entry;
                                        const isFrozen = frozenSubjectIds.includes(subjectId);
                                        const isFocused = focusedSubjectId === subjectId;
                                        const isThisCardJustDropped = justDroppedSubjectId === subjectId;

                                        return meetings.map(({ m, mIdx, key }) => {
                                            const layout = computedSlotMap.get(key);
                                            if (!layout) return null;

                                            const isConflicting = conflicts[cls.classId] || layout.hasDayConflict;
                                            const isThisCardDragging =
                                                activeDraggingCard?.subjectId === subjectId &&
                                                activeDraggingCard?.classId === cls.classId &&
                                                activeDraggingCard?.meetingIdx === mIdx &&
                                                isDragging;

                                            const conflictingNames = isConflicting ? conflictNamesByClassId[cls.classId] || "" : "";
                                            const cardAriaLabel = `${cls.subjectName}, ${cls.className}, ${m.day} ${m.start}-${m.end}${
                                                isConflicting
                                                    ? conflictingNames
                                                        ? `, conflicts with ${conflictingNames}`
                                                        : ", has schedule conflict"
                                                    : ""
                                            }`;

                                            return (
                                                <div
                                                    key={key}
                                                    id={entryIdx === 0 && mIdx === 0 ? "tour-first-node" : undefined}
                                                    data-subject-id={subjectId}
                                                    data-class-id={cls.classId}
                                                    role="button"
                                                    tabIndex={0}
                                                    aria-label={cardAriaLabel}
                                                    aria-expanded={isFocused}
                                                    onKeyDown={(e) => {
                                                        if (e.key === "Enter" || e.key === " ") {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            setFocusedSubjectId((prev) => (prev === subjectId ? null : subjectId));
                                                            onBlockClick?.(subjectId);
                                                        } else if (e.key === "Escape") {
                                                            e.preventDefault();
                                                            setFocusedSubjectId(null);
                                                        } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                                                            const sub = allSubjects.find((s) => s.subjectId === subjectId);
                                                            if (sub && sub.classes.length > 1) {
                                                                e.preventDefault();
                                                                const currIdx = sub.classes.findIndex((c) => c.classId === cls.classId);
                                                                const nextIdx = (currIdx + 1) % sub.classes.length;
                                                                attemptSelectClass(subjectId, sub.classes[nextIdx].classId);
                                                            }
                                                        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                                                            const sub = allSubjects.find((s) => s.subjectId === subjectId);
                                                            if (sub && sub.classes.length > 1) {
                                                                e.preventDefault();
                                                                const currIdx = sub.classes.findIndex((c) => c.classId === cls.classId);
                                                                const prevIdx = (currIdx - 1 + sub.classes.length) % sub.classes.length;
                                                                attemptSelectClass(subjectId, sub.classes[prevIdx].classId);
                                                            }
                                                        }
                                                    }}
                                                    onClick={(e) => e.stopPropagation()}
                                                    onPointerDown={readOnly ? undefined : (e) => handlePointerDown(e, cls, mIdx, layout.height)}
                                                    className={cn(
                                                        // Clean solid white card, flowing naturally from top
                                                        "group absolute rounded-xl flex flex-col justify-start pointer-events-auto select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-[#141413] dark:focus-visible:ring-[#f4f4f6] focus-visible:ring-offset-1",
                                                        !readOnly && (isFocused ? "touch-none" : "lg:touch-none"),
                                                        "bg-white dark:bg-[#202027] dark:hover:bg-[#26262f] border border-[#dcdcd6] dark:border-[#343440] border-b-[2px] border-b-[#c6c6be] dark:border-b-[#464656] shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:shadow-[0_4px_14px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.07)] hover:border-[#b8b8b0] dark:hover:border-[#464656]",
                                                        layout.isCompact ? "px-2.5 py-1.5" : layout.isMedium ? "p-2" : "p-3",
                                                        isFocused && "border-[#141413] dark:border-[#f4f4f6] ring-1 ring-[#141413] dark:ring-[#f4f4f6] shadow-md -translate-y-[1px] z-30",
                                                        readOnly
                                                            ? "cursor-default hover:shadow-md"
                                                            : isThisCardDragging
                                                                ? isOverRemoveZone
                                                                    ? "!z-50 shadow-2xl ring-2 ring-rose-500 border-rose-400 opacity-75 cursor-grabbing"
                                                                    : "!z-50 shadow-2xl ring-2 ring-[#141413] dark:ring-[#f4f4f6] cursor-grabbing"
                                                                : "cursor-grab active:cursor-grabbing hover:shadow-md",
                                                        isConflicting && "border-rose-400 border-b-[2px] border-b-rose-400 bg-rose-50/70 dark:bg-rose-950/40",
                                                        // Cascading overlap expansion on hover
                                                        layout.isOverlapping && !isDragging && "krs-cascading-node hover:!z-50 hover:shadow-xl hover:border-[#141413]/40 dark:hover:border-[#f4f4f6]/40",
                                                        // Hover-to-expand for short duration nodes
                                                        !isDragging && layout.durationMin <= 90 && "hover:!h-auto hover:!z-50 hover:shadow-xl hover:overflow-visible hover:border-[#141413]/40 dark:hover:border-[#f4f4f6]/40"
                                                    )}
                                                    style={{
                                                        top: `${layout.top}px`,
                                                        height: `${layout.height}px`,
                                                        minHeight: `${layout.height}px`,
                                                        ...(layout.isOverlapping && !isThisCardDragging
                                                            ? {
                                                                  left: "var(--node-left)",
                                                                  width: "var(--node-width)",
                                                                  zIndex: layout.zIndex,
                                                                  ["--node-left" as any]: layout.left,
                                                                  ["--node-width" as any]: layout.width,
                                                                  ["--node-day-left" as any]: layout.dayLeft,
                                                                  ["--node-day-width" as any]: layout.dayWidth,
                                                                  ["--node-z" as any]: layout.zIndex,
                                                              }
                                                            : {
                                                                  left: layout.left,
                                                                  width: layout.width,
                                                                  zIndex: isFocused ? 30 : layout.zIndex,
                                                              }),
                                                        opacity: isThisCardDragging ? 0 : 1, // Floating portal renders above everything while dragging
                                                        willChange: isThisCardJustDropped ? "left, top, height, width" : undefined,
                                                        transition: prefersReducedMotion || (isDragging && !isThisCardDragging)
                                                            ? "none"
                                                            : isThisCardDragging || isThisCardJustDropped
                                                            ? (isSpringingBack ? "transform 200ms ease-out" : "none")
                                                            : "left 300ms cubic-bezier(0.22, 1, 0.36, 1), top 340ms cubic-bezier(0.22, 1, 0.36, 1), height 340ms cubic-bezier(0.22, 1, 0.36, 1), width 300ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 200ms ease",
                                                        ...(isThisCardDragging
                                                            ? {
                                                                  zIndex: 50,
                                                                  transition: isSpringingBack
                                                                      ? "transform 200ms ease-out"
                                                                      : "none"
                                                              }
                                                            : {})
                                                    }}
                                                >
                                                    {/* 1. Compact Mode (durationMin <= 75, e.g. 1 SKS) */}
                                                    {layout.isCompact ? (
                                                        <div className="flex flex-col h-full justify-between">
                                                            {/* Row 1: Course Name on left + [Badge] + Lock on right */}
                                                            <div className="flex items-center justify-between gap-1.5 min-w-0">
                                                                <h4 className="text-[12px] font-semibold text-[#141413] dark:text-[#f4f4f6] truncate group-hover:whitespace-normal group-hover:line-clamp-none leading-tight min-w-0 flex-1">
                                                                    {cls.subjectName}
                                                                </h4>
                                                                <div className="flex items-center gap-1 shrink-0">
                                                                    <span className="px-1 py-0.5 rounded bg-[#f3f3f0] dark:bg-[#2e2e38] border border-[#e2e2de] dark:border-[#454554] text-[9.5px] font-semibold text-[#141413] dark:text-[#f4f4f6] shrink-0 leading-none">
                                                                        {cls.className}
                                                                    </span>
                                                                    {onToggleFreeze && (
                                                                        <button
                                                                            type="button"
                                                                            aria-label={isFrozen ? `Unlock ${cls.subjectName}` : `Lock ${cls.subjectName}`}
                                                                            onPointerDown={(e) => e.stopPropagation()}
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                onToggleFreeze(cls.subjectId);
                                                                            }}
                                                                            className={cn(
                                                                                "w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 transition-colors",
                                                                                isFrozen
                                                                                    ? "text-[#141413] dark:text-[#f4f4f6] bg-neutral-100 dark:bg-white/[0.08]"
                                                                                    : "text-[#a1a1aa] dark:text-[#71717a] hover:text-[#141413] dark:hover:text-[#f4f4f6] hover:bg-neutral-100 dark:hover:bg-white/[0.08] opacity-0 group-hover:opacity-100"
                                                                            )}
                                                                            title={isFrozen ? "Click to unlock" : "Click to lock"}
                                                                        >
                                                                            {isFrozen ? (
                                                                                <Lock className="w-2.5 h-2.5 text-[#141413] dark:text-[#f4f4f6]" />
                                                                            ) : (
                                                                                <Unlock className="w-2.5 h-2.5" />
                                                                            )}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            {/* Row 2: Time + Room */}
                                                            <div className={cn(
                                                                "text-[#6e6e77] dark:text-[#a1a1aa] truncate mt-0.5 flex items-center gap-1 font-mono leading-tight",
                                                                layout.isOverlapping ? "text-[9.5px] tracking-tighter" : "text-[10px]"
                                                            )}>
                                                                <span>{m.start}-{m.end}</span>
                                                                {m.room && <span className="font-sans font-medium text-[#4a4a52] dark:text-[#d4d4d8]">· {m.room}</span>}
                                                            </div>

                                                            {/* Hidden expandable details on hover (reveals full room & lecturer) */}
                                                            {cls.lecturers?.[0] && (
                                                                <div className="hidden group-hover:block text-[10px] text-[#71717a] dark:text-[#9ca3af] truncate mt-1 pt-1 border-t border-[#e6e6e3] dark:border-[#2e2e34] font-sans">
                                                                    {cls.lecturers[0]}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : layout.isMedium ? (
                                                        /* 2. Medium Mode (75 < durationMin <= 110, e.g. 2 SKS) */
                                                        <div className="flex flex-col h-full justify-start">
                                                            {/* Row 1: Section + Time + Lock */}
                                                            <div className="flex items-center justify-between gap-1.5 shrink-0 min-w-0">
                                                                <div className="flex items-center gap-1.5 min-w-0">
                                                                    <span className="px-1.5 py-0.5 rounded bg-[#f3f3f0] dark:bg-[#2e2e38] border border-[#e2e2de] dark:border-[#454554] text-[10.5px] font-semibold text-[#141413] dark:text-[#f4f4f6] shrink-0 leading-none">
                                                                        {cls.className}
                                                                    </span>
                                                                    <span className={cn(
                                                                        "font-mono text-[#6e6e77] dark:text-[#a1a1aa] whitespace-nowrap tabular-nums",
                                                                        layout.isOverlapping ? "text-[9.5px] tracking-tighter" : "text-[10.5px]"
                                                                    )}>
                                                                        {m.start}-{m.end}
                                                                    </span>
                                                                </div>
                                                                {onToggleFreeze && (
                                                                    <button
                                                                        type="button"
                                                                        aria-label={isFrozen ? `Unlock ${cls.subjectName}` : `Lock ${cls.subjectName}`}
                                                                        onPointerDown={(e) => e.stopPropagation()}
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            onToggleFreeze(cls.subjectId);
                                                                        }}
                                                                        className={cn(
                                                                            "w-4 h-4 rounded flex items-center justify-center shrink-0 transition-colors",
                                                                            isFrozen
                                                                                ? "text-[#141413] dark:text-[#f4f4f6] bg-neutral-100 dark:bg-white/[0.08]"
                                                                                : "text-[#a1a1aa] dark:text-[#71717a] hover:text-[#141413] dark:hover:text-[#f4f4f6] hover:bg-neutral-100 dark:hover:bg-white/[0.08] opacity-0 group-hover:opacity-100"
                                                                        )}
                                                                        title={isFrozen ? "Click to unlock" : "Click to lock"}
                                                                    >
                                                                        {isFrozen ? (
                                                                            <Lock className="w-3 h-3 text-[#141413] dark:text-[#f4f4f6]" />
                                                                        ) : (
                                                                            <Unlock className="w-3 h-3" />
                                                                        )}
                                                                    </button>
                                                                )}
                                                            </div>

                                                            {/* Row 2: Course Name (wrapped onto 2 lines, never single-line truncate) */}
                                                            <h4 className={cn(
                                                                "font-semibold text-[#141413] dark:text-[#f4f4f6] mt-1 leading-tight",
                                                                layout.isOverlapping
                                                                    ? "text-[12px] line-clamp-2"
                                                                    : "text-[12.5px] line-clamp-2 group-hover:line-clamp-none"
                                                            )}>
                                                                {cls.subjectName}
                                                            </h4>

                                                            {/* Row 3: Room */}
                                                            {m.room && (
                                                                <div className="text-[10.5px] font-medium text-[#4a4a52] dark:text-[#d4d4d8] truncate mt-0.5 leading-tight">
                                                                    {m.room}
                                                                </div>
                                                            )}

                                                            {/* Row 4: Lecturer */}
                                                            {cls.lecturers?.[0] && (
                                                                <div className="text-[10px] text-[#71717a] dark:text-[#9ca3af] font-normal truncate mt-0.5 leading-tight">
                                                                    {cls.lecturers[0]}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        /* 3. Full Mode (> 110 min, e.g. 3+ SKS) */
                                                        <div className="flex flex-col h-full justify-start">
                                                            {/* Row 1: Section & Time + Lock Icon */}
                                                            <div className="flex items-center justify-between gap-1.5 shrink-0 min-w-0">
                                                                <div className="flex items-center gap-1.5 min-w-0">
                                                                    <span className="px-1.5 py-0.5 rounded bg-[#f3f3f0] dark:bg-[#2e2e38] border border-[#e2e2de] dark:border-[#454554] text-[10.5px] font-semibold text-[#141413] dark:text-[#f4f4f6] shrink-0 leading-none">
                                                                        {cls.className}
                                                                    </span>
                                                                    <span className={cn(
                                                                        "font-mono text-[#6e6e77] dark:text-[#a1a1aa] whitespace-nowrap tabular-nums",
                                                                        layout.isOverlapping ? "text-[9.5px] tracking-tighter" : "text-[10.5px]"
                                                                    )}>
                                                                        {m.start}-{m.end}
                                                                    </span>
                                                                </div>

                                                                {onToggleFreeze && (
                                                                    <button
                                                                        type="button"
                                                                        aria-label={isFrozen ? `Unlock ${cls.subjectName}` : `Lock ${cls.subjectName}`}
                                                                        onPointerDown={(e) => e.stopPropagation()}
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            onToggleFreeze(cls.subjectId);
                                                                        }}
                                                                        className={cn(
                                                                            "w-4 h-4 rounded flex items-center justify-center shrink-0 transition-colors",
                                                                            isFrozen
                                                                                ? "text-[#141413] dark:text-[#f4f4f6] bg-neutral-100 dark:bg-white/[0.08]"
                                                                                : "text-[#a1a1aa] dark:text-[#71717a] hover:text-[#141413] dark:hover:text-[#f4f4f6] hover:bg-neutral-100 dark:hover:bg-white/[0.08] opacity-0 group-hover:opacity-100"
                                                                        )}
                                                                        title={isFrozen ? "Click to unlock class in solver" : "Click to lock this class"}
                                                                    >
                                                                        {isFrozen ? (
                                                                            <Lock className="w-3 h-3 text-[#141413] dark:text-[#f4f4f6]" />
                                                                        ) : (
                                                                            <Unlock className="w-3 h-3" />
                                                                        )}
                                                                    </button>
                                                                )}
                                                            </div>

                                                            {/* Row 2: Course Name */}
                                                            <h4 className={cn(
                                                                "font-semibold text-[#141413] dark:text-[#f4f4f6] leading-tight line-clamp-2 mt-1.5",
                                                                layout.isOverlapping ? "text-[12px]" : "text-[13.5px] leading-snug"
                                                            )}>
                                                                {cls.subjectName}
                                                            </h4>

                                                            {/* Row 3: Room */}
                                                            {m.room && (
                                                                <div className="text-[11px] font-medium text-[#4a4a52] dark:text-[#d4d4d8] leading-tight truncate mt-1">
                                                                    {m.room}
                                                                </div>
                                                            )}

                                                            {/* Row 4: Lecturer */}
                                                            {cls.lecturers?.[0] && (
                                                                <div className="text-[10.5px] text-[#71717a] dark:text-[#9ca3af] leading-tight truncate mt-0.5">
                                                                    {cls.lecturers[0]}
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        });
                                    })}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Pure Unboxed Doodle Watermark when 0 selected courses on grid */}
            {selectedClasses.length === 0 && (
                <div
                    className={cn(
                        "pointer-events-none select-none absolute inset-0 flex flex-col items-center justify-center z-10 transition-opacity duration-200",
                        compact ? "left-12 top-8" : "left-14 top-10",
                        hoveredSubjectId ? "opacity-10" : "opacity-100"
                    )}
                >
                    {/* Line 1 (Kaomoji) */}
                    <div className="font-doodle text-4xl sm:text-5xl text-[#5b82a6]/65 dark:text-[#7dd3fc]/65 tracking-wider mb-1.5 -rotate-2">
                        ( ; ´ - ` ;)
                    </div>

                    {/* Line 2 (Headline in Gaegu) */}
                    <h3 className="font-doodle text-2xl sm:text-3xl font-bold text-[#5b82a6] dark:text-[#7dd3fc] text-center px-4">
                        {allSubjects.length > 0
                            ? (language === "id" ? "0 SKS... minggu ini masih kosong melompong" : "0 SKS... this week is wide open")
                            : (language === "id" ? "0 SKS... lembar jadwal ini masih kosong" : "0 SKS... this sheet is completely blank")}
                    </h3>

                    {/* Line 3 (Subline in Gaegu) */}
                    <p className="font-doodle text-lg sm:text-xl text-zinc-400 dark:text-zinc-500 mt-0.5 text-center">
                        {language === "id"
                            ? `belum ada kelas di ${activePlanName || "Plan 1"}`
                            : `nothing scheduled in ${activePlanName || "Plan 1"} yet`}
                    </p>
                </div>
            )}
            {floatingCard && typeof document !== "undefined" && createPortal(
                <div
                    ref={floatingCardRef}
                    style={{
                        position: "fixed",
                        left: `${floatingCard.left}px`,
                        top: `${floatingCard.top}px`,
                        width: `${floatingCard.width}px`,
                        height: `${floatingCard.height}px`,
                        zIndex: 9999,
                        pointerEvents: "none",
                        transform: `translate3d(${floatingCard.initialDx}px, ${floatingCard.initialDy}px, 0) scale(1.02)`,
                        willChange: "transform",
                        contain: "layout paint",
                    }}
                    className={cn(
                        "rounded-xl p-2.5 flex flex-col justify-start select-none overflow-hidden shadow-lg",
                        isOverRemoveZone || floatingCard.removing
                            ? "bg-rose-50 dark:bg-rose-950/95 border border-rose-400 dark:border-rose-500 ring-2 ring-rose-500"
                            : hoveredGhostClassId
                                ? hoveredGhostHasConflict
                                    ? "bg-white dark:bg-[#202027] border border-rose-400 dark:border-rose-500 ring-2 ring-rose-500"
                                    : "bg-white dark:bg-[#202027] border border-amber-500 dark:border-amber-400 ring-2 ring-amber-500"
                                : "bg-white dark:bg-[#202027] border border-[#dcdcd6] dark:border-[#343440] ring-2 ring-[#141413] dark:ring-[#f4f4f6]"
                    )}
                >
                    <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-[#f3f3f0] dark:bg-[#2e2e38] border border-[#e2e2de] dark:border-[#454554] text-[10.5px] font-semibold text-[#141413] dark:text-[#f4f4f6] shrink-0 leading-none">
                            {floatingCard.className}
                        </span>
                        {(isOverRemoveZone || floatingCard.removing) ? (
                            <Trash2 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        ) : (
                            <span className="font-mono text-[10.5px] text-[#6e6e77] dark:text-[#a1a1aa] truncate tabular-nums">
                                {floatingCard.timeText}
                            </span>
                        )}
                    </div>
                    <h4 className="font-semibold text-[12.5px] text-[#141413] dark:text-[#f4f4f6] mt-1 leading-tight line-clamp-2">
                        {floatingCard.subjectName}
                    </h4>
                    {floatingCard.room && (
                        <span className="text-[11px] text-[#6e6e77] dark:text-[#a1a1aa] truncate mt-0.5">
                            {floatingCard.room}
                        </span>
                    )}
                </div>,
                document.body
            )}
        </div>
    );
});
