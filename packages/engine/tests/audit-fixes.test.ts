import { describe, it, expect } from "vitest";
import { generateRandomValidSchedules } from "../src/generator/randomize";
import { evaluateAllRules } from "../src/rules/evaluate";
import type { Course, Section, Rule } from "../src/rules/types";

const sectionsConflict = (a: Section, b: Section): boolean => {
    for (const ma of a.meetings) {
        for (const mb of b.meetings) {
            if (ma.day !== mb.day) continue;
            const toMin = (t: string) => {
                const [h, m] = t.split(":").map(Number);
                return h * 60 + (m || 0);
            };
            const s1 = toMin(ma.start);
            let e1 = toMin(ma.end);
            const s2 = toMin(mb.start);
            let e2 = toMin(mb.end);
            if (e1 < s1 || (e1 === 0 && s1 > 0)) e1 += 1440;
            if (e2 < s2 || (e2 === 0 && s2 > 0)) e2 += 1440;
            if (Math.max(s1, s2) < Math.min(e1, e2)) return true;
        }
    }
    return false;
};

describe("solver and rule evaluator audit fixes", () => {
    const courseA: Course = {
        subjectId: "A",
        name: "Algo",
        sks: 3,
        classes: [
            { classId: "A1", className: "A", meetings: [{ day: "Senin", start: "08:00", end: "10:00" }] },
            { classId: "A2", className: "B", meetings: [{ day: "Selasa", start: "08:00", end: "10:00" }] },
        ],
    };

    const courseB: Course = {
        subjectId: "B",
        name: "DB",
        sks: 3,
        classes: [
            { classId: "B1", className: "A", meetings: [{ day: "Senin", start: "08:00", end: "10:00" }] },
        ],
    };

    it("handles negative and NaN seeds without crashing", () => {
        const resNeg = generateRandomValidSchedules([courseA], [], { target: 2, maxAttempts: 20, seed: -1000 }, { sectionsConflict });
        const resNaN = generateRandomValidSchedules([courseA], [], { target: 2, maxAttempts: 20, seed: Number.NaN }, { sectionsConflict });
        expect(resNeg.variants.length).toBeGreaterThan(0);
        expect(resNaN.variants.length).toBeGreaterThan(0);
    });

    it("deduplicates duplicate courses in input", () => {
        const res = generateRandomValidSchedules([courseA, courseA], [], { target: 5, maxAttempts: 50, seed: 42 }, { sectionsConflict });
        expect(res.variants.length).toBeGreaterThan(0);
        expect(Object.keys(res.variants[0].picks)).toEqual(["A"]);
    });

    it("detects frozen-vs-frozen conflicts up front", () => {
        const res = generateRandomValidSchedules(
            [courseA, courseB],
            [],
            { target: 2, maxAttempts: 20, seed: 1 },
            { sectionsConflict, initialPicks: { A: courseA.classes[0], B: courseB.classes[0] } }
        );
        expect(res.variants).toHaveLength(0);
        expect(res.blockerSubjects?.length).toBeGreaterThan(0);
    });

    it("terminates immediately on empty mutable course list", () => {
        const res = generateRandomValidSchedules([], [], { target: 5, maxAttempts: 10000, seed: 1 }, { sectionsConflict });
        expect(res.variants).toHaveLength(1);
        expect(res.stats?.totalAttempts).toBe(1);
    });

    it("tracks running maxEnd for overlapping blocks in noGaps/maxGap", () => {
        const overlapping = {
            picks: {
                A: { classId: "A1", className: "A", meetings: [{ day: "Senin", start: "08:00", end: "12:00" }] },
                B: { classId: "B1", className: "B", meetings: [{ day: "Senin", start: "09:00", end: "10:00" }] },
                C: { classId: "C1", className: "C", meetings: [{ day: "Senin", start: "11:00", end: "13:00" }] },
            },
        };
        const rules: Rule[] = [
            { id: "ng", type: "noGaps", enabled: true },
            { id: "mg", type: "maxGap", enabled: true, maxGapMin: 30 },
        ];
        expect(evaluateAllRules(rules, overlapping).ok).toBe(true);
    });

    it("handles unknown day key in rules without throwing", () => {
        const rules: Rule[] = [
            { id: "nd", type: "noDay", enabled: true, days: ["Monday" as never] },
            { id: "ng", type: "noGaps", enabled: true, days: ["Monday" as never] },
        ];
        expect(evaluateAllRules(rules, { picks: {} }).ok).toBe(true);
    });

    it("treats midnight 00:00 end as 1440 in timeWindow rule", () => {
        const late = {
            picks: {
                A: { classId: "A1", className: "A", meetings: [{ day: "Senin", start: "22:00", end: "00:00" }] },
            },
        };
        const rule: Rule = { id: "tw", type: "timeWindow", enabled: true, scope: "allDays", latestEndMin: 1080 };
        expect(evaluateAllRules([rule], late).ok).toBe(false);
    });
});
