import { Course, Section, Rule, ScheduleVariant } from "../rules/types";
import { evaluateAllRules } from "../rules/evaluate";

interface GeneratorOptions {
    target: number;
    maxAttempts: number;
    seed?: number;
}

export interface GeneratorResult {
    variants: ScheduleVariant[];
    failureSummary?: {
        ruleId: string;
        hits: number;
    }[];
    blockerSubjects?: {
        subjectId: string;
        hits?: number;
        reason?: string;
    }[];
    stats?: {
        totalRecursions: number;
        restarts: number;
        totalAttempts: number;
        maxAttempts: number;
        seed: number;
        timeMs: number;
        budgetExhausted: boolean;
    };
}

export function generateRandomValidSchedules(
    courses: Course[],
    rules: Rule[],
    opts: GeneratorOptions,
    engine: {
        sectionsConflict: (a: Section, b: Section) => boolean;
        initialPicks?: Record<string, Section>;
    }
): GeneratorResult {
    const { target, maxAttempts, seed = Date.now() } = opts;

    // Simple seeded RNG (LCG, normalized to unsigned 32-bit int)
    let currentSeed = Number.isFinite(seed) ? (seed >>> 0) : (Date.now() >>> 0);
    function random(): number {
        currentSeed = (Math.imul(currentSeed, 1664525) + 1013904223) >>> 0;
        return currentSeed / 4294967296;
    }

    function shuffle<T>(array: T[]): T[] {
        const arr = [...array];
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }

    // Deduplicate courses by subjectId and exclude frozen courses
    const frozenPicks = engine.initialPicks ?? {};
    const frozenIds = new Set(Object.keys(frozenPicks));
    const uniqueCoursesMap = new Map<string, Course>();
    for (const c of courses) {
        if (!frozenIds.has(c.subjectId) && !uniqueCoursesMap.has(c.subjectId)) {
            uniqueCoursesMap.set(c.subjectId, c);
        }
    }

    // Sort courses by fewest sections first (hardest to satisfy) with stable random tie-breaker
    const sortedCourses = Array.from(uniqueCoursesMap.values())
        .map((course) => ({ course, tie: random() }))
        .sort((a, b) => a.course.classes.length - b.course.classes.length || a.tie - b.tie)
        .map((entry) => entry.course);

    const validVariants: ScheduleVariant[] = [];
    const seenKeys = new Set<string>();
    let totalAttempts = 0;
    const failureCounts = new Map<string, number>();
    const deadEndCounts = new Map<string, number>();

    // Precompute monotonic rules once outside DFS
    const prunableRules = rules.filter(r =>
        r.enabled && ["noDay", "timeWindow", "maxDaysPerWeek", "compactDays"].includes(r.type)
    );

    // Heuristic 2: Feasibility check (frozen vs frozen, then each mutable subject vs frozen)
    const blockerSubjects: { subjectId: string; hits?: number; reason?: string }[] = [];
    const frozenEntries = Object.entries(frozenPicks);
    let frozenConflict = false;
    for (let i = 0; i < frozenEntries.length; i++) {
        for (let j = i + 1; j < frozenEntries.length; j++) {
            if (engine.sectionsConflict(frozenEntries[i][1], frozenEntries[j][1])) {
                frozenConflict = true;
                blockerSubjects.push({ subjectId: frozenEntries[i][0], reason: "Conflicts with another locked class" });
                blockerSubjects.push({ subjectId: frozenEntries[j][0], reason: "Conflicts with another locked class" });
            }
        }
    }

    if (frozenEntries.length > 0 && !frozenConflict) {
        for (const course of sortedCourses) {
            if (course.classes.length === 0) {
                blockerSubjects.push({ subjectId: course.subjectId, reason: "Course has no classes" });
                continue;
            }
            let feasibleCount = 0;
            for (const section of course.classes) {
                let sectionConflict = false;
                for (const [, frozenSection] of frozenEntries) {
                    if (engine.sectionsConflict(section, frozenSection)) {
                        sectionConflict = true;
                        break;
                    }
                }
                if (!sectionConflict) feasibleCount++;
            }
            if (feasibleCount === 0) {
                blockerSubjects.push({ subjectId: course.subjectId, reason: "No compatible classes with frozen selection" });
            }
        }
    }

    const startTime = Date.now();
    let totalRecursions = 0;
    let restartCount = 0;

    // Early exit on conflicting frozen locks or empty mutable course list
    if (frozenConflict) {
        return {
            variants: [],
            blockerSubjects: blockerSubjects.slice(0, 3),
            stats: {
                totalRecursions: 0,
                restarts: 0,
                totalAttempts: 0,
                maxAttempts,
                seed,
                timeMs: Date.now() - startTime,
                budgetExhausted: false
            }
        };
    }

    if (sortedCourses.length === 0) {
        const evalRes = evaluateAllRules(rules, { picks: { ...frozenPicks } });
        return {
            variants: evalRes.ok ? [{ picks: { ...frozenPicks } }] : [],
            failureSummary: evalRes.ok ? undefined : evalRes.fails.slice(0, 3).map((ruleId) => ({ ruleId, hits: 1 })),
            stats: {
                totalRecursions: 1,
                restarts: 1,
                totalAttempts: 1,
                maxAttempts,
                seed,
                timeMs: Date.now() - startTime,
                budgetExhausted: false
            }
        };
    }

    function getVariantKey(picks: Record<string, Section>): string {
        return Object.entries(picks)
            .sort(([idA], [idB]) => idA.localeCompare(idB))
            .map(([courseId, section]) => `${courseId}:${section.classId}`)
            .join("|");
    }

    // Perform multiple restarts with both leaf-attempt and recursion-node budgets
    const RESTARTS = 25;
    const maxNodes = Math.max(500, maxAttempts * 50);
    let currentRestartAttempts = 0;
    const attemptsPerRestart = Math.ceil(maxAttempts / RESTARTS);

    function budgetHit(): boolean {
        return validVariants.length >= target || totalAttempts >= maxAttempts || totalRecursions >= maxNodes;
    }

    function backtrack(courseIdx: number, currentPicks: Record<string, Section>) {
        totalRecursions++;
        if (budgetHit() || currentRestartAttempts >= attemptsPerRestart) return;

        if (courseIdx === sortedCourses.length) {
            totalAttempts++;
            currentRestartAttempts++;
            const fullPicks = { ...currentPicks, ...frozenPicks };
            const variant: ScheduleVariant = { picks: fullPicks };

            const evalRes = evaluateAllRules(rules, variant);
            if (evalRes.ok) {
                const key = getVariantKey(fullPicks);
                if (!seenKeys.has(key)) {
                    seenKeys.add(key);
                    validVariants.push(variant);
                }
            } else {
                // Track rule failures
                for (const ruleId of evalRes.fails) {
                    failureCounts.set(ruleId, (failureCounts.get(ruleId) || 0) + 1);
                }
            }
            return;
        }

        const course = sortedCourses[courseIdx];
        const shuffledSections = shuffle(course.classes);

        let fitSections = 0;
        let attemptedInThisCourse = 0;

        for (const section of shuffledSections) {
            if (budgetHit() || currentRestartAttempts >= attemptsPerRestart) break;
            attemptedInThisCourse++;

            // Early conflict prune
            let hasConflict = false;
            // Check against current mutable picks
            for (const pickedSection of Object.values(currentPicks)) {
                if (engine.sectionsConflict(section, pickedSection)) {
                    hasConflict = true;
                    break;
                }
            }
            // Check against initial/frozen picks
            if (!hasConflict && frozenEntries.length > 0) {
                for (const [, frozenSection] of frozenEntries) {
                    if (engine.sectionsConflict(section, frozenSection)) {
                        hasConflict = true;
                        break;
                    }
                }
            }

            if (!hasConflict) {
                fitSections++;
                currentPicks[course.subjectId] = section;

                let rulesOk = true;
                if (prunableRules.length > 0) {
                    const fullPicks = { ...currentPicks, ...frozenPicks };
                    const evalRes = evaluateAllRules(prunableRules, { picks: fullPicks });
                    if (!evalRes.ok) {
                        rulesOk = false;
                        for (const ruleId of evalRes.fails) {
                            failureCounts.set(ruleId, (failureCounts.get(ruleId) || 0) + 1);
                        }
                    }
                }

                if (rulesOk) {
                    backtrack(courseIdx + 1, currentPicks);
                }

                delete currentPicks[course.subjectId];
            }
        }

        if (fitSections === 0 && attemptedInThisCourse > 0) {
            deadEndCounts.set(course.subjectId, (deadEndCounts.get(course.subjectId) || 0) + 1);
        }
    }

    for (let r = 0; r < RESTARTS; r++) {
        if (budgetHit()) break;
        restartCount++;

        currentRestartAttempts = 0;
        backtrack(0, {});

        // Advance RNG so next restart explores different region
        currentSeed = (Math.imul(currentSeed, 1664525) + 1013904223) >>> 0;
    }

    const result: GeneratorResult = {
        variants: validVariants,
        stats: {
            totalRecursions,
            restarts: restartCount,
            totalAttempts,
            maxAttempts,
            seed,
            timeMs: Date.now() - startTime,
            budgetExhausted: totalAttempts >= maxAttempts || totalRecursions >= maxNodes
        }
    };

    if (validVariants.length === 0) {
        // Collect failure info
        if (failureCounts.size > 0) {
            result.failureSummary = Array.from(failureCounts.entries())
                .map(([ruleId, hits]) => ({ ruleId, hits }))
                .sort((a, b) => b.hits - a.hits)
                .slice(0, 3);
        }

        // Combine heuristic blockers and dead-end tracking
        const results: { subjectId: string; hits?: number; reason?: string }[] = [...blockerSubjects];

        // Add dead-end leaders
        const deadEnds = Array.from(deadEndCounts.entries())
            .map(([subjectId, hits]) => ({ subjectId, hits }))
            .sort((a, b) => b.hits - a.hits);

        for (const de of deadEnds) {
            if (results.length >= 3) break;
            if (!results.some(r => r.subjectId === de.subjectId)) {
                results.push(de);
            }
        }

        if (results.length > 0) {
            result.blockerSubjects = results;
        }
    }

    return result;
}
